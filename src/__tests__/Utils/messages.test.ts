import { jest } from '@jest/globals'
import type { AnyMessageContent, MessageContentGenerationOptions } from '../../Types'
import type { ILogger } from '../../Utils/logger'
import { generateWAMessageContent } from '../../Utils/messages'

const createLogger = (): ILogger => {
	const logger: ILogger = {
		level: 'silent',
		child: () => logger,
		trace: () => {},
		debug: () => {},
		info: () => {},
		warn: () => {},
		error: () => {}
	}
	return logger
}

// upload must never run for the passthrough branches below; fail loudly if it does
const createOptions = (): MessageContentGenerationOptions =>
	({
		logger: createLogger(),
		upload: jest.fn(async () => {
			throw new Error('upload must not be called for passthrough content')
		})
	}) as unknown as MessageContentGenerationOptions

// upload that pretends the server accepted the file
const createUploadOptions = (): MessageContentGenerationOptions =>
	({
		logger: createLogger(),
		upload: jest.fn(async () => ({ mediaUrl: 'https://example.com/media', directPath: '/direct/path' }))
	}) as unknown as MessageContentGenerationOptions

describe('generateWAMessageContent — arslanmd-baileys interactive branches', () => {
	it('accepts interactiveMessage without throwing and keeps the key', async () => {
		const content: AnyMessageContent = {
			interactiveMessage: {
				body: { text: 'Pick one' },
				footer: { text: 'Arslan-MD' },
				nativeFlowMessage: {
					buttons: [
						{
							name: 'quick_reply',
							buttonParamsJson: JSON.stringify({ display_text: 'Hi', id: 'hi' })
						}
					]
				}
			}
		}
		const result = await generateWAMessageContent(content, createOptions())
		expect(result.interactiveMessage).toBeDefined()
		expect(result.interactiveMessage?.body?.text).toBe('Pick one')
	})

	it('accepts buttonsMessage (legacy, DM-compatible) without throwing and keeps the location header', async () => {
		const content: AnyMessageContent = {
			buttonsMessage: {
				contentText: 'Choose',
				footerText: 'Arslan-MD',
				buttons: [{ buttonId: 'a', buttonText: { displayText: 'Option A' }, type: 1 }],
				headerType: 6,
				locationMessage: { degreesLatitude: 0, degreesLongitude: 0, name: 'Header' }
			}
		}
		const result = await generateWAMessageContent(content, createOptions())
		expect(result.buttonsMessage).toBeDefined()
		expect(result.buttonsMessage?.contentText).toBe('Choose')
		expect(result.buttonsMessage?.buttons?.[0]?.buttonId).toBe('a')
		expect(result.buttonsMessage?.headerType).toBe(6)
		expect(result.buttonsMessage?.locationMessage?.name).toBe('Header')
	})

	it('uploads a document header and switches the buttons header to DOCUMENT', async () => {
		const content: AnyMessageContent = {
			buttonsMessage: {
				contentText: 'Read this',
				buttons: [{ buttonId: 'a', buttonText: { displayText: 'OK' }, type: 1 }],
				document: Buffer.from('fake pdf content')
			}
		}
		const result = await generateWAMessageContent(content, createUploadOptions())
		expect(result.buttonsMessage).toBeDefined()
		expect(result.buttonsMessage?.headerType).toBe(3)
		expect(result.buttonsMessage?.documentMessage).toBeDefined()
		expect(result.buttonsMessage?.documentMessage?.url).toBe('https://example.com/media')
	})

	it('maps carouselMessage onto interactiveMessage.carouselMessage', async () => {
		const content: AnyMessageContent = {
			carouselMessage: {
				cards: [{ body: { text: 'Card 1' } }, { body: { text: 'Card 2' } }],
				messageVersion: 1
			}
		}
		const result = await generateWAMessageContent(content, createOptions())
		// there is no top-level carouselMessage field in proto.Message
		expect((result as unknown as Record<string, unknown>).carouselMessage).toBeUndefined()
		expect(result.interactiveMessage?.carouselMessage?.cards?.length).toBe(2)
		expect(result.interactiveMessage?.carouselMessage?.cards?.[0]?.body?.text).toBe('Card 1')
	})

	it('passes contextInfo (externalAdReply) through on interactiveMessage', async () => {
		const content: AnyMessageContent = {
			interactiveMessage: {
				body: { text: 'Alive' },
				contextInfo: {
					externalAdReply: {
						title: 'Arslan-MD',
						body: 'preview',
						mediaType: 1,
						sourceUrl: 'https://arslanmd.site'
					}
				}
			}
		}
		const result = await generateWAMessageContent(content, createOptions())
		expect(result.interactiveMessage?.contextInfo?.externalAdReply?.title).toBe('Arslan-MD')
		expect(result.interactiveMessage?.contextInfo?.externalAdReply?.sourceUrl).toBe('https://arslanmd.site')
	})

	it('passes mentions through on buttonsMessage', async () => {
		const content: AnyMessageContent = {
			buttonsMessage: {
				contentText: 'Hi @user',
				buttons: [{ buttonId: 'a', buttonText: { displayText: 'A' }, type: 1 }]
			},
			mentions: ['12345@s.whatsapp.net']
		}
		const result = await generateWAMessageContent(content, createOptions())
		expect(result.buttonsMessage?.contextInfo?.mentionedJid).toEqual(['12345@s.whatsapp.net'])
	})

	it('still throws Invalid media type for genuinely unknown content', async () => {
		const content = { notARealMessageType: true } as unknown as AnyMessageContent
		await expect(generateWAMessageContent(content, createOptions())).rejects.toThrow('Invalid media type')
	})
})
