/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 */
import { Boom } from '@hapi/boom';
export const STATUS_BROADCAST_JID = 'status@broadcast';
export const isStatusKey = (key) => key.remoteJid === STATUS_BROADCAST_JID;
export const isStatusMessage = (message) => !!message.key && isStatusKey(message.key) && !message.key.fromMe;
/**
 * Group status keys by poster for read receipts. A status "seen" is a read
 * receipt addressed to `status@broadcast` with the poster as participant —
 * without the participant WhatsApp drops it and the poster never sees you.
 */
export const buildStatusReceiptTargets = (keys) => {
    const byParticipant = new Map();
    for (const key of keys) {
        if (!isStatusKey(key) || key.fromMe || !key.id) {
            continue;
        }
        const participant = key.participant || key.remoteJidAlt;
        if (!participant) {
            throw new Boom('status key is missing participant (poster jid)', { statusCode: 400 });
        }
        const ids = byParticipant.get(participant) ?? [];
        ids.push(key.id);
        byParticipant.set(participant, ids);
    }
    return [...byParticipant.entries()].map(([participant, messageIds]) => ({
        jid: STATUS_BROADCAST_JID,
        participant,
        messageIds
    }));
};
/**
 * Reaction content for a status post. Send it to `status@broadcast` with
 * `statusJidList: [posterJid]` so the reaction is fanned out to the poster;
 * `reactToStatus` on the socket wires both halves together.
 */
export const buildStatusReaction = (key, emoji) => {
    if (!isStatusKey(key) || !key.id) {
        throw new Boom('reactToStatus needs a status@broadcast message key', { statusCode: 400 });
    }
    return { react: { text: emoji, key } };
};
export const statusPosterJid = (key) => {
    const participant = key.participant || key.remoteJidAlt;
    if (!participant) {
        throw new Boom('status key is missing participant (poster jid)', { statusCode: 400 });
    }
    return participant;
};
//# sourceMappingURL=status-helpers.js.map