import type { proto } from '../../WAProto/index.js'
import type { MediaConnInfo } from './Message'
import type { WAMediaUploadFunction } from './Message'

/** A preset WhatsApp chat-theme colour scheme id. */
export type ChatThemeId = string

/** Solid background colour paired with a theme (light ARGB, dark ARGB). */
export type ChatThemeSolidColor = {
	backgroundLightArgb: number
	backgroundDarkArgb: number
	isDoodleEnabled?: boolean
}

/** A custom wallpaper image, already uploaded to the media server. */
export type ChatThemeCustomImage = {
	directPath: string
	mediaKey: Uint8Array | Buffer
	fileEncSha256: Uint8Array | Buffer
	fileSha256: Uint8Array | Buffer
	/** Wallpaper dim level, 0..1. Omit for the server default. */
	dimLevel?: number
}

/**
 * One chat-theme setting, as carried by `proto.Message.ChatThemeSetting`.
 * `defaultWallpaper` is deliberately absent: no field number for it could be
 * verified against any available proto (redxbaileys, toxic-baileys) or the
 * stablebail analysis, so wallpaper reset goes through `clearTheme` only.
 */
export type ChatThemeSettingInput = {
	settingTimestampMs?: number | bigint
	clearTheme?: boolean
	colorSchemeId?: ChatThemeId
	solidColor?: ChatThemeSolidColor
	customImage?: ChatThemeCustomImage
}

/** What `sock.setChatTheme` accepts: a preset id or a full setting object. */
export type ChatThemeSettingArg = ChatThemeId | ChatThemeSettingInput

/**
 * Structural subset of a Baileys socket that the chat-theme helpers need.
 * A full `WASocket` satisfies this (including the official rc14 socket);
 * tests may pass a mock with the same shape.
 */
export type ChatThemeSocketDeps = {
	relayMessage: (
		jid: string,
		message: proto.IMessage,
		options: { additionalAttributes?: { [_: string]: string } }
	) => Promise<string>
	waUploadToServer: WAMediaUploadFunction
	/**
	 * Refreshes the media-connection info (hosts + auth token). Every
	 * Baileys socket exposes this; when present the wallpaper upload uses
	 * this library's own uploader (whose media-type map knows
	 * 'chat-wallpaper-image') instead of the socket's uploader.
	 */
	refreshMediaConn?: (force: boolean) => Promise<MediaConnInfo>
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	logger?: any
}

/** Socket methods added by `attachChatTheme` / `makeWASocket`. */
export type ChatThemeSocket = {
	/** Apply a preset theme id or a full theme setting to a chat. */
	setChatTheme: (jid: string, setting: ChatThemeSettingArg) => Promise<string>
	/** Clear the chat theme (bubbles + background back to default). */
	clearChatTheme: (jid: string) => Promise<string>
	/** Upload an image buffer and set it as the chat wallpaper. */
	setChatWallpaperFromImage: (jid: string, image: Buffer | Uint8Array) => Promise<string>
}
