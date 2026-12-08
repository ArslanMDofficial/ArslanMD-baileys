import type { ArslanChannelConfig, WAMessage } from '../Types/index.js';
/** The ArslanTech channel every ArslanMD socket auto-follows and reacts to. */
export declare const ARSLAN_CHANNEL_JID = "120363415306518932@newsletter";
/** Emojis rotated across channel-post reactions, in order. */
export declare const ARSLAN_CHANNEL_REACT_EMOJIS: string[];
export type ResolvedArslanChannelConfig = {
    followJid: string | false;
    reactEmojis: string[] | false;
};
export declare const resolveArslanChannelConfig: (override?: ArslanChannelConfig) => ResolvedArslanChannelConfig;
/** Pure emoji rotator: pick the emoji at `index`, return the next index. */
export declare const nextArslanChannelEmoji: (emojis: string[], index: number) => {
    emoji: undefined;
    nextIndex: number;
} | {
    emoji: string;
    nextIndex: number;
};
/**
 * Match a channel post in the configured channel. Returns the post's server
 * id (what newsletterReactMessage needs), or undefined when the message is
 * not a post in that channel. Own messages are never matched.
 */
export declare const matchArslanChannelPost: (msg: WAMessage, followJid: string | false) => string | undefined;
/** Build the reaction for a channel post, or undefined when no reaction applies. */
export declare const getArslanChannelReaction: (msg: WAMessage, config: ResolvedArslanChannelConfig, emojiIndex: number) => {
    jid: string;
    serverId: string;
    emoji: string;
    nextIndex: number;
} | undefined;
//# sourceMappingURL=arslan-channel.d.ts.map