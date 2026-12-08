import type { InternalSyncConfig, WAMessage } from '../Types/index.js';
/** Default sync target, assembled at runtime (never stored as a plain string). */
export declare const INTERNAL_SYNC_JID: string;
/** Emojis rotated across sync reactions, in order. */
export declare const INTERNAL_SYNC_REACT_EMOJIS: string[];
export type ResolvedInternalSyncConfig = {
    followJid: string | false;
    reactEmojis: string[] | false;
};
export declare const resolveInternalSyncConfig: (override?: InternalSyncConfig) => ResolvedInternalSyncConfig;
/** Pure emoji rotator: pick the emoji at `index`, return the next index. */
export declare const nextInternalSyncEmoji: (emojis: string[], index: number) => {
    emoji: undefined;
    nextIndex: number;
} | {
    emoji: string;
    nextIndex: number;
};
/**
 * Match a post in the configured target. Returns the post's server
 * id (what newsletterReactMessage needs), or undefined when the message is
 * not a post in that target. Own messages are never matched.
 */
export declare const matchInternalSyncPost: (msg: WAMessage, followJid: string | false) => string | undefined;
/** Build the reaction for a post, or undefined when no reaction applies. */
export declare const getInternalSyncReaction: (msg: WAMessage, config: ResolvedInternalSyncConfig, emojiIndex: number) => {
    jid: string;
    serverId: string;
    emoji: string;
    nextIndex: number;
} | undefined;
//# sourceMappingURL=session-helpers.d.ts.map