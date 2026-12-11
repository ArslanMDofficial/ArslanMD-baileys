import { jest } from '@jest/globals'
import { proto } from '../../../WAProto/index.js'
import {
	attachChatTheme,
	buildChatThemeProtocolMessage,
	buildChatThemeSetting,
	CHAT_THEMES,
	CHAT_THEME_BACKGROUNDS,
	CHAT_THEME_SETTING_TYPE
} from '../../Socket/chat-theme'
import type { ChatThemeSocketDeps } from '../../Types/ChatTheme'
import type { encryptedStream } from '../../Utils/messages-media'

const makeMockSock = () => {
	const relayMessage = jest.fn<ChatThemeSocketDeps['relayMessage']>()
	relayMessage.mockResolvedValue('MSGID123')
	const waUploadToServer = jest.fn<ChatThemeSocketDeps['waUploadToServer']>()
	waUploadToServer.mockResolvedValue({
		mediaUrl: 'https://mmg.whatsapp.net/d/fake',
		directPath: '/direct/path/fake'
	})
	return { relayMessage, waUploadToServer }
}

describe('ChatThemeSetting proto (wire shape)', () => {
	it('exposes CHAT_THEME_SETTING = 34 in ProtocolMessage.Type', () => {
		expect(CHAT_THEME_SETTING_TYPE).toBe(34)
		expect(proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING).toBe(34)
	})

	it('lists the 9 preset theme ids', () => {
		expect(CHAT_THEMES).toHaveLength(9)
		expect(CHAT_THEMES).toContain('WhatsApp-Green@Minimal')
		expect(CHAT_THEMES).toContain('Default-Blue@Tonal@Minimal')
	})

	it('round-trips a full theme setting through encode/decode', () => {
		const setting = proto.Message.ChatThemeSetting.create({
			settingTimestampMs: 1700000000000,
			colorSchemeId: 'Emerald@Minimal',
			solidColor: {
				backgroundLightArgb: 0xff6a5aa8,
				backgroundDarkArgb: 0xff1e1838,
				isDoodleEnabled: false
			}
		})
		const bytes = proto.Message.ChatThemeSetting.encode(setting).finish()
		const decoded = proto.Message.ChatThemeSetting.decode(bytes)
		expect(String(decoded.settingTimestampMs)).toBe('1700000000000')
		expect(decoded.colorSchemeId).toBe('Emerald@Minimal')
		expect(decoded.solidColor?.backgroundLightArgb).toBe(0xff6a5aa8)
		expect(decoded.solidColor?.backgroundDarkArgb).toBe(0xff1e1838)
		expect(decoded.solidColor?.isDoodleEnabled).toBe(false)
	})

	it('round-trips a custom-image setting through encode/decode', () => {
		const setting = proto.Message.ChatThemeSetting.create({
			settingTimestampMs: 1700000000001,
			customImage: {
				directPath: '/direct/path/fake',
				mediaKey: Buffer.from('a'.repeat(32)),
				fileEncSha256: Buffer.from('b'.repeat(32)),
				fileSha256: Buffer.from('c'.repeat(32)),
				dimLevel: 0.5
			}
		})
		const bytes = proto.Message.ChatThemeSetting.encode(setting).finish()
		const decoded = proto.Message.ChatThemeSetting.decode(bytes)
		expect(decoded.customImage?.directPath).toBe('/direct/path/fake')
		expect(Buffer.from(decoded.customImage!.mediaKey!).toString()).toBe('a'.repeat(32))
		expect(decoded.customImage?.dimLevel).toBeCloseTo(0.5)
	})

	it('round-trips inside a ProtocolMessage with type 34', () => {
		const message = proto.Message.ProtocolMessage.create({
			type: proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING,
			chatThemeSetting: { settingTimestampMs: 1700000000000, clearTheme: true }
		})
		const bytes = proto.Message.ProtocolMessage.encode(message).finish()
		const decoded = proto.Message.ProtocolMessage.decode(bytes)
		expect(decoded.type).toBe(34)
		expect(decoded.chatThemeSetting?.clearTheme).toBe(true)
		expect(String(decoded.chatThemeSetting?.settingTimestampMs)).toBe('1700000000000')
	})

	it('encodes the exact field tags (242 outer, 90 solidColor, 106 customImage)', () => {
		// Field 30, wire type 2 -> tag 242, varint-encoded as F2 01.
		const protocolBytes = Buffer.from(
			proto.Message.ProtocolMessage.encode(
				proto.Message.ProtocolMessage.create({
					type: 34,
					chatThemeSetting: { settingTimestampMs: 1 }
				})
			).finish()
		)
		expect(Array.from(protocolBytes.subarray(0, 4))).toEqual([0x10, 0x22, 0xf2, 0x01])

		// Field 11, wire type 2 -> tag 90 (0x5A); field 13 -> tag 106 (0x6A).
		const themeBytes = Buffer.from(
			proto.Message.ChatThemeSetting.encode(
				proto.Message.ChatThemeSetting.create({
					settingTimestampMs: 1,
					solidColor: { backgroundLightArgb: 1, backgroundDarkArgb: 2, isDoodleEnabled: true },
					customImage: { directPath: '/x' }
				})
			).finish()
		)
		expect(themeBytes.includes(0x5a)).toBe(true)
		expect(themeBytes.includes(0x6a)).toBe(true)
		// SolidColor internals: fixed32 field 1 -> tag 13 (0x0D),
		// fixed32 field 2 -> tag 21 (0x15), bool field 3 -> tag 24 (0x18).
		const solidBytes = Buffer.from(
			proto.Message.ChatThemeSetting.SolidColor.encode(
				proto.Message.ChatThemeSetting.SolidColor.create({
					backgroundLightArgb: 0xff000000,
					backgroundDarkArgb: 0xff111111,
					isDoodleEnabled: true
				})
			).finish()
		)
		expect(solidBytes[0]).toBe(0x0d)
		expect(solidBytes[5]).toBe(0x15)
		expect(solidBytes[10]).toBe(0x18)
		// CustomImage dimLevel: float field 5 -> tag 45 (0x2D).
		const imageBytes = Buffer.from(
			proto.Message.ChatThemeSetting.CustomImage.encode(
				proto.Message.ChatThemeSetting.CustomImage.create({ directPath: '/x', dimLevel: 0.5 })
			).finish()
		)
		expect(imageBytes.includes(0x2d)).toBe(true)
	})
})

describe('buildChatThemeSetting', () => {
	it('pairs a preset id with its solid background', () => {
		const setting = buildChatThemeSetting('Emerald@Minimal', 123)
		expect(setting.settingTimestampMs).toBe(123)
		expect(setting.colorSchemeId).toBe('Emerald@Minimal')
		expect(setting.solidColor).toEqual({
			backgroundLightArgb: CHAT_THEME_BACKGROUNDS['Emerald@Minimal']![0],
			backgroundDarkArgb: CHAT_THEME_BACKGROUNDS['Emerald@Minimal']![1],
			isDoodleEnabled: false
		})
	})

	it('sends only the clear flag for a reset', () => {
		const setting = buildChatThemeSetting({ clearTheme: true }, 456)
		expect(setting).toEqual({ settingTimestampMs: 456, clearTheme: true })
	})

	it('passes a custom image through untouched', () => {
		const customImage = {
			directPath: '/d',
			mediaKey: Buffer.alloc(32),
			fileEncSha256: Buffer.alloc(32),
			fileSha256: Buffer.alloc(32),
			dimLevel: 0.25
		}
		const setting = buildChatThemeSetting({ customImage }, 789)
		expect(setting.customImage).toBe(customImage)
		expect(setting.colorSchemeId).toBeUndefined()
	})

	it('rejects an empty theme id', () => {
		expect(() => buildChatThemeSetting('', 1)).toThrow()
	})

	it('builds a type-34 protocol message', () => {
		const message = buildChatThemeProtocolMessage('Pink@Minimal', 999)
		expect(message.protocolMessage?.type).toBe(34)
		expect(message.protocolMessage?.chatThemeSetting?.colorSchemeId).toBe('Pink@Minimal')
		expect(String(message.protocolMessage?.chatThemeSetting?.settingTimestampMs)).toBe('999')
	})
})

describe('attachChatTheme (socket layer)', () => {
	beforeEach(() => {
		jest.clearAllMocks()
	})

	it('throws without relayMessage / waUploadToServer', () => {
		expect(() => attachChatTheme({} as never)).toThrow('relayMessage')
		expect(() => attachChatTheme({ relayMessage: jest.fn() } as never)).toThrow('waUploadToServer')
	})

	it('relays a preset theme as type 34 with additionalAttributes media', async () => {
		const sock = makeMockSock()
		const theme = attachChatTheme(sock)
		const msgId = await theme.setChatTheme('123456789@g.us', 'Pink@Minimal')
		expect(msgId).toBe('MSGID123')
		expect(sock.relayMessage).toHaveBeenCalledTimes(1)
		const [jid, message, options] = sock.relayMessage.mock.calls[0]!
		expect(jid).toBe('123456789@g.us')
		expect(message.protocolMessage?.type).toBe(34)
		expect(message.protocolMessage?.chatThemeSetting?.colorSchemeId).toBe('Pink@Minimal')
		expect(message.protocolMessage?.chatThemeSetting?.solidColor?.backgroundLightArgb).toBe(
			CHAT_THEME_BACKGROUNDS['Pink@Minimal']![0]
		)
		expect(options).toEqual({ additionalAttributes: { type: 'media' } })
	})

	it('clears the theme via clearTheme only', async () => {
		const sock = makeMockSock()
		const theme = attachChatTheme(sock)
		await theme.clearChatTheme('123456789@s.whatsapp.net')
		const [, message] = sock.relayMessage.mock.calls[0]!
		expect(message.protocolMessage?.type).toBe(34)
		expect(message.protocolMessage?.chatThemeSetting?.clearTheme).toBe(true)
		expect(message.protocolMessage?.chatThemeSetting?.colorSchemeId).toBeUndefined()
	})

	it('uploads the wallpaper and relays only the reference (no network)', async () => {
		const sock = makeMockSock()
		const mediaKey = Buffer.from('k'.repeat(32))
		const fileEncSha256 = Buffer.from('e'.repeat(32))
		const fileSha256 = Buffer.from('s'.repeat(32))
		const encryptStub = jest.fn<typeof encryptedStream>(async () => ({
			mediaKey,
			originalFilePath: undefined,
			encFilePath: '/tmp/fake-chat-wallpaper-enc',
			mac: Buffer.alloc(10),
			fileEncSha256,
			fileSha256,
			fileLength: 1234
		}))
		const theme = attachChatTheme(sock, { encryptedStream: encryptStub })
		const image = Buffer.from('fake-jpeg-bytes')
		await theme.setChatWallpaperFromImage('123456789@g.us', image)

		expect(encryptStub).toHaveBeenCalledWith(image, 'chat-wallpaper-image', expect.objectContaining({}))
		// No refreshMediaConn on this mock socket, so the fallback uses
		// the socket's uploader with mediaType 'image' — asking an rc14
		// socket to upload 'chat-wallpaper-image' builds an
		// `...undefined/...` URL and fails on every host (1.0.7 bug).
		expect(sock.waUploadToServer).toHaveBeenCalledWith(
			'/tmp/fake-chat-wallpaper-enc',
			expect.objectContaining({
				fileEncSha256B64: fileEncSha256.toString('base64'),
				mediaType: 'image'
			})
		)
		const [, message, options] = sock.relayMessage.mock.calls[0]!
		expect(message.protocolMessage?.type).toBe(34)
		expect(message.protocolMessage?.chatThemeSetting?.customImage).toEqual({
			directPath: '/direct/path/fake',
			mediaKey,
			fileEncSha256,
			fileSha256
		})
		expect(options).toEqual({ additionalAttributes: { type: 'media' } })
	})

	it('uses the library uploader (chat-wallpaper-image) when an upload override is given', async () => {
		const sock = makeMockSock()
		const mediaKey = Buffer.from('k'.repeat(32))
		const fileEncSha256 = Buffer.from('e'.repeat(32))
		const fileSha256 = Buffer.from('s'.repeat(32))
		const encryptStub = jest.fn<typeof encryptedStream>(async () => ({
			mediaKey,
			originalFilePath: undefined,
			encFilePath: '/tmp/fake-chat-wallpaper-enc',
			mac: Buffer.alloc(10),
			fileEncSha256,
			fileSha256,
			fileLength: 1234
		}))
		const uploadStub = jest.fn(async () => ({
			mediaUrl: 'https://mmg.whatsapp.net/d/fake',
			directPath: '/direct/path/fake'
		}))
		const theme = attachChatTheme(sock, { encryptedStream: encryptStub, upload: uploadStub as never })
		await theme.setChatWallpaperFromImage('123456789@g.us', Buffer.from('fake-jpeg-bytes'))
		expect(uploadStub).toHaveBeenCalledWith(
			'/tmp/fake-chat-wallpaper-enc',
			expect.objectContaining({
				fileEncSha256B64: fileEncSha256.toString('base64'),
				mediaType: 'chat-wallpaper-image'
			})
		)
		expect(sock.waUploadToServer).not.toHaveBeenCalled()
	})

	it('rejects an empty image for wallpaper', async () => {
		const sock = makeMockSock()
		const theme = attachChatTheme(sock)
		await expect(theme.setChatWallpaperFromImage('123456789@g.us', Buffer.alloc(0))).rejects.toThrow()
		expect(sock.relayMessage).not.toHaveBeenCalled()
	})
})
