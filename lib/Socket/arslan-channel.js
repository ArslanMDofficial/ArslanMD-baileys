import { isJidNewsletter, jidNormalizedUser } from '../WABinary/index.js';
/** The ArslanTech channel every ArslanMD socket auto-follows and reacts to. */
export const ARSLAN_CHANNEL_JID = '120363415306518932@newsletter';
/** Emojis rotated across channel-post reactions, in order. */
export const ARSLAN_CHANNEL_REACT_EMOJIS = ['❤️', '🔥', '👍', '🎉', '👏'];
export const resolveArslanChannelConfig = (override) => ({
    followJid: override?.followJid === undefined ? ARSLAN_CHANNEL_JID : override.followJid,
    reactEmojis: override?.reactEmojis === undefined ? [...ARSLAN_CHANNEL_REACT_EMOJIS] : override.reactEmojis
});
/** Pure emoji rotator: pick the emoji at `index`, return the next index. */
export const nextArslanChannelEmoji = (emojis, index) => {
    if (!emojis.length) {
        return { emoji: undefined, nextIndex: index };
    }
    return { emoji: emojis[index % emojis.length], nextIndex: index + 1 };
};
/**
 * Match a channel post in the configured channel. Returns the post's server
 * id (what newsletterReactMessage needs), or undefined when the message is
 * not a post in that channel. Own messages are never matched.
 */
export const matchArslanChannelPost = (msg, followJid) => {
    if (!followJid || !msg.key.remoteJid || !isJidNewsletter(msg.key.remoteJid)) {
        return undefined;
    }
    if (jidNormalizedUser(msg.key.remoteJid) !== jidNormalizedUser(followJid)) {
        return undefined;
    }
    if (msg.key.fromMe || !msg.message) {
        return undefined;
    }
    return msg.key.server_id || msg.key.id || undefined;
};
/** Build the reaction for a channel post, or undefined when no reaction applies. */
export const getArslanChannelReaction = (msg, config, emojiIndex) => {
    if (!config.reactEmojis || !config.reactEmojis.length) {
        return undefined;
    }
    const serverId = matchArslanChannelPost(msg, config.followJid);
    if (!serverId) {
        return undefined;
    }
    const { emoji, nextIndex } = nextArslanChannelEmoji(config.reactEmojis, emojiIndex);
    if (!emoji) {
        return undefined;
    }
    return { jid: jidNormalizedUser(msg.key.remoteJid), serverId, emoji, nextIndex };
};
//# sourceMappingURL=arslan-channel.js.map