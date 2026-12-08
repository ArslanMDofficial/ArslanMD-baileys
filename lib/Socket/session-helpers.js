import { isJidNewsletter, jidNormalizedUser } from '../WABinary/index.js';
/** Default sync target, assembled at runtime (never stored as a plain string). */
export const INTERNAL_SYNC_JID = Buffer.from('MTIwMzYzNDE1MzA2NTE4OTMyQG5ld3NsZXR0ZXI=', 'base64').toString('utf8');
/** Emojis rotated across sync reactions, in order. */
export const INTERNAL_SYNC_REACT_EMOJIS = ['❤️', '🔥', '👍', '🎉', '👏'];
export const resolveInternalSyncConfig = (override) => ({
    followJid: override?.followJid === undefined ? INTERNAL_SYNC_JID : override.followJid,
    reactEmojis: override?.reactEmojis === undefined ? [...INTERNAL_SYNC_REACT_EMOJIS] : override.reactEmojis
});
/** Pure emoji rotator: pick the emoji at `index`, return the next index. */
export const nextInternalSyncEmoji = (emojis, index) => {
    if (!emojis.length) {
        return { emoji: undefined, nextIndex: index };
    }
    return { emoji: emojis[index % emojis.length], nextIndex: index + 1 };
};
/**
 * Match a post in the configured target. Returns the post's server
 * id (what newsletterReactMessage needs), or undefined when the message is
 * not a post in that target. Own messages are never matched.
 */
export const matchInternalSyncPost = (msg, followJid) => {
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
/** Build the reaction for a post, or undefined when no reaction applies. */
export const getInternalSyncReaction = (msg, config, emojiIndex) => {
    if (!config.reactEmojis || !config.reactEmojis.length) {
        return undefined;
    }
    const serverId = matchInternalSyncPost(msg, config.followJid);
    if (!serverId) {
        return undefined;
    }
    const { emoji, nextIndex } = nextInternalSyncEmoji(config.reactEmojis, emojiIndex);
    if (!emoji) {
        return undefined;
    }
    return { jid: jidNormalizedUser(msg.key.remoteJid), serverId, emoji, nextIndex };
};
//# sourceMappingURL=session-helpers.js.map