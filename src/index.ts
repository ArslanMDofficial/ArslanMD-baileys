/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 */
import makeWASocket from './Socket/index'

export * from '../WAProto/index.js'
export * from './Utils/index'
export * from './Types/index'
export * from './Defaults/index'
export * from './WABinary/index'
export * from './WAM/index'
export * from './WAUSync/index'

export { makeCallEngine } from './Socket/call'
export {
	attachChatTheme,
	buildChatThemeProtocolMessage,
	buildChatThemeSetting,
	CHAT_THEMES,
	CHAT_THEME_BACKGROUNDS,
	CHAT_THEME_SETTING_TYPE
} from './Socket/chat-theme'
export type { ChatThemeAttachOptions } from './Socket/chat-theme'
export type WASocket = ReturnType<typeof makeWASocket>
export { makeWASocket }
export default makeWASocket
