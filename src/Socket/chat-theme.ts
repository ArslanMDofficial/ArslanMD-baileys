/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 *
 * Original chat-theme support for ArslanMD-Baileys: set a preset colour
 * theme, a solid background, or a custom photo wallpaper on any chat via
 * WhatsApp's own CHAT_THEME_SETTING protocol message (type 34).
 *
 * Mechanism inspired by QadeerXTech's stablebail (`setChatTheme` /
 * `setChatWallpaperFromImage`) and Syed-Meer's theme plugin, used with
 * permission given 2026-12-11; this implementation is original ArslanMD
 * code. The wallpaper path mirrors the normal media flow: the image is
 * encrypted with the 'chat-wallpaper-image' media keys (HKDF info
 * "WhatsApp Chat Wallpaper Keys") and uploaded to /mms/image, then only
 * the reference is relayed — a reference borrowed from a normal chat
 * image is silently ignored by clients.
 *
 * Honest limitations:
 * - `defaultWallpaper` is NOT in the proto: no field number for it could
 *   be verified against any available proto (redxbaileys, toxic-baileys)
 *   or the stablebail mechanism analysis, so wallpaper reset goes
 *   through `clearTheme` only.
 * - Whether the receiving client actually renders the theme/wallpaper
 *   still needs a live phone test; the wire shape is verified by unit
 *   tests only.
 *
 * Upload split (1.0.7 bug, fixed in 1.0.8): the wallpaper bytes are
 * encrypted with THIS library's `encryptedStream` (its media-type map
 * knows 'chat-wallpaper-image'), but 1.0.7 handed the encrypted file to
 * the SOCKET's `waUploadToServer` — and the bot's main socket is the
 * official rc14, whose `MEDIA_PATH_MAP` has no 'chat-wallpaper-image'
 * entry, so it built `https://<host>undefined/<sha256>…` and every host
 * failed DNS ("Media upload failed on all hosts"). The upload must
 * therefore go through this library's own uploader (built from the
 * socket's `refreshMediaConn`), never through a foreign socket's
 * uploader for a media type it does not know.
 */
import { Boom } from '@hapi/boom'
import { unlink } from 'fs/promises'
import { proto } from '../../WAProto/index.js'
import type { SocketConfig } from '../Types/Socket'
import type {
	ChatThemeSettingArg,
	ChatThemeSettingInput,
	ChatThemeSocket,
	ChatThemeSocketDeps,
	ChatThemeSolidColor
} from '../Types/ChatTheme'
import type { WAMediaUploadFunction } from '../Types/Message'
import { encryptedStream, getWAUploadToServer } from '../Utils/messages-media'

/** `proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING` (field 30, tag 242). */
export const CHAT_THEME_SETTING_TYPE = 34

/** Preset WhatsApp chat-theme colour scheme ids. */
export const CHAT_THEMES = [
	'Default-Blue@Minimal',
	'Default-Blue@Tonal@Minimal',
	'Emerald@Minimal',
	'Emerald@Tonal@Minimal',
	'Pink@Minimal',
	'Red@Minimal',
	'Royal-Blue@Minimal',
	'Tyrian-Purple@Minimal',
	'WhatsApp-Green@Minimal'
] as const

/**
 * Solid background (light ARGB, dark ARGB) paired with each preset theme,
 * the way WhatsApp's own picker pairs a plain background with the bubble
 * colours. Values taken from QadeerXTech's theme plugin (used with
 * permission, 2026-12-11).
 */
export const CHAT_THEME_BACKGROUNDS: Record<string, readonly [number, number]> = {
	'Default-Blue@Minimal': [0xffc08a3e, 0xff2e1e08],
	'Default-Blue@Tonal@Minimal': [0xffb26e6a, 0xff2c1714],
	'Emerald@Minimal': [0xff6a5aa8, 0xff1e1838],
	'Emerald@Tonal@Minimal': [0xff2c5f8a, 0xff0c2036],
	'Pink@Minimal': [0xff1e6e5c, 0xff08231c],
	'Red@Minimal': [0xff4e7fa0, 0xff142a3a],
	'Royal-Blue@Minimal': [0xff5f7a5e, 0xff1c2a1a],
	'Tyrian-Purple@Minimal': [0xff8a5f74, 0xff2a1a22],
	'WhatsApp-Green@Minimal': [0xff7a6aae, 0xff241c3e]
}

const pairedSolidColor = (colorSchemeId: string): ChatThemeSolidColor | undefined => {
	const bg = CHAT_THEME_BACKGROUNDS[colorSchemeId]
	if (!bg) {
		return undefined
	}

	return { backgroundLightArgb: bg[0], backgroundDarkArgb: bg[1], isDoodleEnabled: false }
}

/**
 * Build a `ChatThemeSetting` from a preset theme id or a full setting.
 * A preset id (or a setting with a `colorSchemeId` and no explicit
 * `solidColor`) gets its paired solid background; a setting with
 * `clearTheme: true` sends only the clear flag.
 */
export const buildChatThemeSetting = (
	setting: ChatThemeSettingArg,
	timestampMs: number = Date.now()
): proto.Message.IChatThemeSetting => {
	if (typeof setting === 'string') {
		if (!setting) {
			throw new Boom('chat theme id is required', { statusCode: 400 })
		}

		return {
			settingTimestampMs: timestampMs,
			colorSchemeId: setting,
			solidColor: pairedSolidColor(setting)
		}
	}

	if (setting.clearTheme) {
		return { settingTimestampMs: timestampMs, clearTheme: true }
	}

	const timestamp =
		typeof setting.settingTimestampMs === 'bigint'
			? Number(setting.settingTimestampMs)
			: (setting.settingTimestampMs ?? timestampMs)

	return {
		settingTimestampMs: timestamp,
		colorSchemeId: setting.colorSchemeId,
		solidColor: setting.solidColor ?? (setting.colorSchemeId ? pairedSolidColor(setting.colorSchemeId) : undefined),
		customImage: setting.customImage
	}
}

/** Wrap a theme setting in the protocol message relayed to the chat. */
export const buildChatThemeProtocolMessage = (
	setting: ChatThemeSettingArg,
	timestampMs: number = Date.now()
): proto.IMessage => ({
	protocolMessage: {
		type: proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING,
		chatThemeSetting: buildChatThemeSetting(setting, timestampMs)
	}
})

export type ChatThemeAttachOptions = {
	/**
	 * Override for the wallpaper encryption step (tests). Defaults to the
	 * real `encryptedStream` from `Utils/messages-media`.
	 */
	encryptedStream?: typeof encryptedStream
	/**
	 * Override for the wallpaper upload step (tests). Defaults to the
	 * library's own uploader when the socket exposes `refreshMediaConn`,
	 * else the socket's uploader with mediaType 'image'.
	 */
	upload?: WAMediaUploadFunction
}

/**
 * Attach chat-theme methods to any socket that exposes `relayMessage` and
 * `waUploadToServer` — a full `WASocket` satisfies this, as does the
 * official rc14 socket, so the bot can use themes without swapping its
 * main socket. Mirrors the `makeCallEngine(sock)` pattern.
 */
export const attachChatTheme = (sock: ChatThemeSocketDeps, opts: ChatThemeAttachOptions = {}): ChatThemeSocket => {
	if (typeof sock?.relayMessage !== 'function') {
		throw new Boom('attachChatTheme: sock with relayMessage() is required', { statusCode: 400 })
	}

	if (typeof sock?.waUploadToServer !== 'function') {
		throw new Boom('attachChatTheme: sock with waUploadToServer() is required', { statusCode: 400 })
	}

	const logger = sock.logger

	// Wallpaper upload, resolved once at attach time. See the header
	// comment: the socket's own uploader must never be asked to upload a
	// media type its map does not know.
	const uploadWallpaper: WAMediaUploadFunction =
		opts.upload ??
		(typeof sock.refreshMediaConn === 'function'
			? getWAUploadToServer(
					{
						customUploadHosts: [],
						fetchAgent: undefined,
						logger,
						options: {}
					} as unknown as SocketConfig,
					sock.refreshMediaConn
				)
			: async (filePath, args) =>
					sock.waUploadToServer(filePath, {
						...args,
						// 'image' is the one media type every Baileys
						// socket knows, and it uploads to /mms/image —
						// the same bucket Syed-Meer's working wallpaper
						// code used (his runtime patch mapped
						// 'chat-wallpaper-image' to '/mms/image').
						mediaType: 'image'
					}))

	const setChatTheme = async (jid: string, setting: ChatThemeSettingArg): Promise<string> => {
		if (!jid) {
			throw new Boom('setChatTheme: jid is required', { statusCode: 400 })
		}

		return sock.relayMessage(jid, buildChatThemeProtocolMessage(setting), {
			additionalAttributes: { type: 'media' }
		})
	}

	const clearChatTheme = async (jid: string): Promise<string> => setChatTheme(jid, { clearTheme: true })

	const setChatWallpaperFromImage = async (jid: string, image: Buffer | Uint8Array): Promise<string> => {
		if (!jid) {
			throw new Boom('setChatWallpaperFromImage: jid is required', { statusCode: 400 })
		}

		if (!image || !image.length) {
			throw new Boom('setChatWallpaperFromImage: image buffer is required', { statusCode: 400 })
		}

		const { mediaKey, encFilePath, fileEncSha256, fileSha256 } = await (opts.encryptedStream ?? encryptedStream)(
			Buffer.isBuffer(image) ? image : Buffer.from(image),
			'chat-wallpaper-image',
			{ logger }
		)
		try {
			const fileEncSha256B64 = fileEncSha256.toString('base64')
			const { directPath } = await uploadWallpaper(encFilePath, {
				fileEncSha256B64,
				mediaType: 'chat-wallpaper-image',
				timeoutMs: 30_000
			})
			logger?.debug({ directPath }, 'chat wallpaper uploaded')
			const setting: ChatThemeSettingInput = {
				customImage: {
					directPath,
					mediaKey,
					fileEncSha256,
					fileSha256
				}
			}
			return setChatTheme(jid, setting)
		} finally {
			// The encrypted temp file is single-use; drop it after the upload.
			await unlink(encFilePath).catch(() => {})
		}
	}

	return { setChatTheme, clearChatTheme, setChatWallpaperFromImage }
}
