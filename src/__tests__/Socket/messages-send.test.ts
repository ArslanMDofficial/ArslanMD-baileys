import { proto } from '../../../WAProto/index.js'
import {
	buildArticleCardContent,
	buildButtonsMessageContent,
	buildCarouselCardContent,
	buildCarouselMessageContent,
	buildInteractiveNodes,
	buildListMessageContent
} from '../../Socket/messages-send'
import { normalizeMessageContent } from '../../Utils/messages'
import type { BinaryNode } from '../../WABinary'

describe('arslanmd-baileys socket helpers — content builders', () => {
	describe('buildButtonsMessageContent', () => {
		it('builds a legacy buttonsMessage with a location header when no media is given', () => {
			const content = buildButtonsMessageContent({
				text: 'Pick one option below',
				title: 'Header',
				subtitle: 'Sub header',
				thumbnail: Buffer.from('thumb'),
				footer: 'Arslan-MD',
				buttons: [
					{ id: 'quick_1', text: 'Quick Reply' },
					{ id: 'quick_2', text: 'Second' }
				]
			})
			expect(content.buttonsMessage.contentText).toBe('Pick one option below')
			expect(content.buttonsMessage.headerType).toBe(proto.Message.ButtonsMessage.HeaderType.LOCATION)
			expect(content.buttonsMessage.locationMessage?.degreesLatitude).toBe(0)
			expect(content.buttonsMessage.locationMessage?.degreesLongitude).toBe(0)
			expect(content.buttonsMessage.locationMessage?.name).toBe('Header')
			expect(content.buttonsMessage.locationMessage?.address).toBe('Sub header')
			expect(content.buttonsMessage.locationMessage?.jpegThumbnail).toEqual(Buffer.from('thumb'))
			expect(content.buttonsMessage.buttons?.length).toBe(2)
			expect(content.buttonsMessage.buttons?.[0]?.buttonId).toBe('quick_1')
			expect(content.buttonsMessage.buttons?.[0]?.buttonText?.displayText).toBe('Quick Reply')
		})

		it('passes a media upload through and sets no location header', () => {
			const image = Buffer.from('fake image')
			const content = buildButtonsMessageContent({
				text: 'With image',
				image,
				buttons: [{ id: 'a', text: 'A' }]
			})
			expect(content.buttonsMessage.image).toBe(image)
			expect(content.buttonsMessage.locationMessage).toBeUndefined()
			expect(content.buttonsMessage.headerType).toBeUndefined()
		})

		it('throws when no buttons are given', () => {
			expect(() => buildButtonsMessageContent({ text: 'x', buttons: [] })).toThrow()
		})
	})

	describe('buildListMessageContent', () => {
		it('builds a single_select interactiveMessage with sections and rows', () => {
			const content = buildListMessageContent({
				text: 'Choose one item',
				title: 'Menu',
				buttonText: 'Tap to select',
				footer: 'Arslan-MD',
				sections: [
					{
						title: 'Main',
						rows: [
							{ header: 'H1', id: 'it_1', title: 'First', description: 'First choice' },
							{ id: 'it_2', title: 'Second' }
						]
					}
				]
			})
			const im = content.interactiveMessage
			expect(im.body?.text).toBe('Choose one item')
			expect(im.header?.title).toBe('Menu')
			const button = im.nativeFlowMessage?.buttons?.[0]
			expect(button?.name).toBe('single_select')
			const params = JSON.parse(button?.buttonParamsJson || '{}')
			expect(params.title).toBe('Tap to select')
			expect(params.sections[0].title).toBe('Main')
			expect(params.sections[0].rows[0]).toEqual({
				header: 'H1',
				title: 'First',
				description: 'First choice',
				id: 'it_1'
			})
			expect(params.sections[0].rows[1].id).toBe('it_2')
			// there is no legacy listMessage send path anymore
			expect((content as unknown as Record<string, unknown>).listMessage).toBeUndefined()
		})

		it('throws when no sections are given', () => {
			expect(() => buildListMessageContent({ text: 'x', buttonText: 'Select', sections: [] })).toThrow()
		})
	})

	describe('buildCarouselCardContent / buildCarouselMessageContent', () => {
		it('builds a card with body, footer and native_flow buttons', () => {
			const card = buildCarouselCardContent({
				title: 'Card 1',
				body: 'First card body',
				footer: 'Arslan-MD',
				buttons: [
					{
						name: 'cta_url',
						buttonParamsJson: JSON.stringify({ display_text: 'Open', url: 'https://example.com' })
					}
				]
			})
			expect(card.body?.text).toBe('First card body')
			expect(card.header?.title).toBe('Card 1')
			expect(card.nativeFlowMessage?.buttons?.[0]?.name).toBe('cta_url')
		})

		it('wraps cards into a carouselMessage', () => {
			const cards = [buildCarouselCardContent({ body: 'Card 1' }), buildCarouselCardContent({ body: 'Card 2' })]
			const content = buildCarouselMessageContent(cards)
			expect(content.carouselMessage.cards.length).toBe(2)
			expect(content.carouselMessage.messageVersion).toBe(1)
		})
	})

	describe('buildArticleCardContent', () => {
		it('builds a text message with an externalAdReply link preview', () => {
			const content = buildArticleCardContent({
				title: 'Alive',
				body: 'Bot is alive and ready.',
				sourceUrl: 'https://example.com'
			})
			expect(content.text).toBe('Bot is alive and ready.')
			const ad = content.contextInfo.externalAdReply
			expect(ad?.title).toBe('ᴀʀꜱʟᴀɴ-ᴍᴅ')
			expect(ad?.sourceUrl).toBe('https://example.com')
			expect(ad?.mediaType).toBe(1)
			expect(ad?.renderLargerThumbnail).toBe(true)
		})

		it('omits sourceUrl when the caller does not provide one', () => {
			const content = buildArticleCardContent({ body: 'hello' })
			expect(content.contextInfo.externalAdReply?.sourceUrl).toBeUndefined()
		})

		it('uses the caller bot name as the preview title when given', () => {
			const content = buildArticleCardContent({
				body: 'hello',
				botName: 'My Custom Bot'
			})
			expect(content.contextInfo.externalAdReply?.title).toBe('My Custom Bot')
		})

		it('truncates a long body into a one-line preview', () => {
			const content = buildArticleCardContent({ body: `word `.repeat(60) })
			const preview = content.contextInfo.externalAdReply?.body || ''
			expect(preview.length).toBeLessThanOrEqual(120)
			expect(preview).not.toContain('\n')
		})
	})

	describe('buildInteractiveNodes', () => {
		it('nests the native_flow node inside biz for groups, with no bot node', () => {
			const nodes = buildInteractiveNodes('120363000000000000@g.us')
			expect(nodes.length).toBe(1)
			const biz = nodes[0]!
			expect(biz.tag).toBe('biz')
			const interactive = (biz.content as BinaryNode[])[0]
			expect(interactive?.tag).toBe('interactive')
			expect(interactive?.attrs.type).toBe('native_flow')
			expect(interactive?.attrs.v).toBe('1')
			const nativeFlow = ((interactive?.content as BinaryNode[]) || [])[0]
			expect(nativeFlow?.tag).toBe('native_flow')
			expect(nativeFlow?.attrs.v).toBe('9')
			expect(nativeFlow?.attrs.name).toBe('mixed')
		})

		it('sends only the biz node for private chats, with no bot node', () => {
			const nodes = buildInteractiveNodes('923001234567@s.whatsapp.net')
			expect(nodes.length).toBe(1)
			expect(nodes[0]?.tag).toBe('biz')
			const interactive = (nodes[0]!.content as BinaryNode[])[0]
			expect(interactive?.tag).toBe('interactive')
			expect(interactive?.attrs.type).toBe('native_flow')
			expect(interactive?.attrs.v).toBe('1')
			const nativeFlow = ((interactive?.content as BinaryNode[]) || [])[0]
			expect(nativeFlow?.tag).toBe('native_flow')
			expect(nativeFlow?.attrs.v).toBe('9')
			expect(nativeFlow?.attrs.name).toBe('mixed')
		})
	})

	describe('receiving button / list taps', () => {
		it('keeps a buttonsResponseMessage intact through normalizeMessageContent', () => {
			const content = normalizeMessageContent({
				buttonsResponseMessage: {
					selectedButtonId: 'quick_1',
					selectedDisplayText: 'Quick Reply',
					type: proto.Message.ButtonsResponseMessage.Type.DISPLAY_TEXT
				}
			})
			expect(content?.buttonsResponseMessage?.selectedButtonId).toBe('quick_1')
			expect(content?.buttonsResponseMessage?.selectedDisplayText).toBe('Quick Reply')
		})

		it('keeps an interactiveResponseMessage paramsJson intact through normalizeMessageContent', () => {
			const paramsJson = JSON.stringify({ id: 'it_1', title: 'First' })
			const content = normalizeMessageContent({
				interactiveResponseMessage: {
					nativeFlowResponseMessage: { name: 'single_select', paramsJson, version: 3 }
				}
			})
			expect(content?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson).toBe(paramsJson)
			expect(JSON.parse(content?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson || '{}').id).toBe(
				'it_1'
			)
		})
	})
})
