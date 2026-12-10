import { proto } from '../../../WAProto/index.js'
import type { WAMessage } from '../../Types'
import {
	buildStickerReactionMessage,
	clampStickerReactionCount,
	isStickerAutoReactTarget,
	MAX_STICKER_REACTIONS
} from '../../Utils/sticker-reaction'

describe('clampStickerReactionCount', () => {
	it('defaults to 1', () => {
		expect(clampStickerReactionCount()).toBe(1)
		expect(clampStickerReactionCount(0)).toBe(1)
		expect(clampStickerReactionCount(Number.NaN)).toBe(1)
	})

	it('clamps to the 1..30 range', () => {
		expect(clampStickerReactionCount(5)).toBe(5)
		expect(clampStickerReactionCount(30)).toBe(MAX_STICKER_REACTIONS)
		expect(clampStickerReactionCount(100)).toBe(MAX_STICKER_REACTIONS)
		expect(clampStickerReactionCount(-3)).toBe(1)
	})
})

describe('buildStickerReactionMessage', () => {
	it('builds a sticker annotation associated with the parent message', () => {
		const key = { remoteJid: '123@s.whatsapp.net', id: 'ABC', fromMe: false }
		const stickerMessage = { url: 'https://example.com/s.enc', mimetype: 'image/webp' }
		const msg = buildStickerReactionMessage(key, stickerMessage)
		expect(msg.stickerMessage).toEqual(stickerMessage)
		expect(msg.messageContextInfo?.messageAssociation?.associationType).toBe(
			proto.MessageAssociation.AssociationType.STICKER_ANNOTATION
		)
		expect(msg.messageContextInfo?.messageAssociation?.parentMessageKey).toEqual(key)
	})

	it('rejects a key without remoteJid or id', () => {
		expect(() => buildStickerReactionMessage({ remoteJid: '', id: '' }, {})).toThrow()
	})
})

describe('isStickerAutoReactTarget', () => {
	const base = (remoteJid: string, extra: Partial<WAMessage> = {}): WAMessage =>
		({
			key: { remoteJid, id: 'ABC', fromMe: false },
			message: { conversation: 'hello' },
			...extra
		}) as WAMessage

	it('accepts DM, lid and group messages from others', () => {
		expect(isStickerAutoReactTarget(base('123@s.whatsapp.net'))).toBe(true)
		expect(isStickerAutoReactTarget(base('123@lid'))).toBe(true)
		expect(isStickerAutoReactTarget(base('123@g.us'))).toBe(true)
	})

	it('skips own messages, status, newsletters and broadcasts', () => {
		expect(
			isStickerAutoReactTarget(base('123@s.whatsapp.net', { key: { remoteJid: '123@s.whatsapp.net', id: 'A', fromMe: true } }))
		).toBe(false)
		expect(isStickerAutoReactTarget(base('status@broadcast'))).toBe(false)
		expect(isStickerAutoReactTarget(base('123@newsletter'))).toBe(false)
		expect(isStickerAutoReactTarget(base('123@broadcast'))).toBe(false)
	})

	it('skips protocol and reaction stubs', () => {
		expect(isStickerAutoReactTarget(base('123@g.us', { message: { protocolMessage: {} } }))).toBe(false)
		expect(isStickerAutoReactTarget(base('123@g.us', { message: { reactionMessage: {} } }))).toBe(false)
		expect(isStickerAutoReactTarget(base('123@g.us', { message: undefined }))).toBe(false)
	})
})
