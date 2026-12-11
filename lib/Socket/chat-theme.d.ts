import { proto } from '../../WAProto/index.js';
import type { ChatThemeSettingArg, ChatThemeSocket, ChatThemeSocketDeps } from '../Types/ChatTheme.js';
import { encryptedStream } from '../Utils/messages-media.js';
/** `proto.Message.ProtocolMessage.Type.CHAT_THEME_SETTING` (field 30, tag 242). */
export declare const CHAT_THEME_SETTING_TYPE = 34;
/** Preset WhatsApp chat-theme colour scheme ids. */
export declare const CHAT_THEMES: readonly ["Default-Blue@Minimal", "Default-Blue@Tonal@Minimal", "Emerald@Minimal", "Emerald@Tonal@Minimal", "Pink@Minimal", "Red@Minimal", "Royal-Blue@Minimal", "Tyrian-Purple@Minimal", "WhatsApp-Green@Minimal"];
/**
 * Solid background (light ARGB, dark ARGB) paired with each preset theme,
 * the way WhatsApp's own picker pairs a plain background with the bubble
 * colours. Values taken from QadeerXTech's theme plugin (used with
 * permission, 2026-12-11).
 */
export declare const CHAT_THEME_BACKGROUNDS: Record<string, readonly [number, number]>;
/**
 * Build a `ChatThemeSetting` from a preset theme id or a full setting.
 * A preset id (or a setting with a `colorSchemeId` and no explicit
 * `solidColor`) gets its paired solid background; a setting with
 * `clearTheme: true` sends only the clear flag.
 */
export declare const buildChatThemeSetting: (setting: ChatThemeSettingArg, timestampMs?: number) => proto.Message.IChatThemeSetting;
/** Wrap a theme setting in the protocol message relayed to the chat. */
export declare const buildChatThemeProtocolMessage: (setting: ChatThemeSettingArg, timestampMs?: number) => proto.IMessage;
export type ChatThemeAttachOptions = {
    /**
     * Override for the wallpaper encryption step (tests). Defaults to the
     * real `encryptedStream` from `Utils/messages-media`.
     */
    encryptedStream?: typeof encryptedStream;
};
/**
 * Attach chat-theme methods to any socket that exposes `relayMessage` and
 * `waUploadToServer` — a full `WASocket` satisfies this, as does the
 * official rc14 socket, so the bot can use themes without swapping its
 * main socket. Mirrors the `makeCallEngine(sock)` pattern.
 */
export declare const attachChatTheme: (sock: ChatThemeSocketDeps, opts?: ChatThemeAttachOptions) => ChatThemeSocket;
//# sourceMappingURL=chat-theme.d.ts.map