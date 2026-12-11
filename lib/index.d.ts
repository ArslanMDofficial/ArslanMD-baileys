import makeWASocket from './Socket/index.js';
export * from '../WAProto/index.js';
export * from './Utils/index.js';
export * from './Types/index.js';
export * from './Defaults/index.js';
export * from './WABinary/index.js';
export * from './WAM/index.js';
export * from './WAUSync/index.js';
export { makeCallEngine } from './Socket/call.js';
export { attachChatTheme, buildChatThemeProtocolMessage, buildChatThemeSetting, CHAT_THEMES, CHAT_THEME_BACKGROUNDS, CHAT_THEME_SETTING_TYPE } from './Socket/chat-theme.js';
export type { ChatThemeAttachOptions } from './Socket/chat-theme.js';
export type WASocket = ReturnType<typeof makeWASocket>;
export { makeWASocket };
export default makeWASocket;
//# sourceMappingURL=index.d.ts.map