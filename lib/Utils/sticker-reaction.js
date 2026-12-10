/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 */
import { Boom } from '@hapi/boom';
import { proto } from '../../WAProto/index.js';
export const MAX_STICKER_REACTIONS = 30;
/** Clamp a requested reaction count to the safe 1..30 range. */
export const clampStickerReactionCount = (count) => {
    if (!count || !Number.isFinite(count)) {
        return 1;
    }
    return Math.min(Math.max(Math.floor(count), 1), MAX_STICKER_REACTIONS);
};
/**
 * Native sticker-reaction content. A sticker reaction is not a sticker
 * message and not an emoji reaction: it is a `stickerMessage` associated
 * with the parent message via `messageAssociation` type 11, which is how
 * WhatsApp attaches the sticker to the original bubble.
 */
export const buildStickerReactionMessage = (parentKey, stickerMessage) => {
    if (!parentKey?.remoteJid || !parentKey.id) {
        throw new Boom('reactWithSticker needs a message key with remoteJid and id', { statusCode: 400 });
    }
    return {
        messageContextInfo: {
            messageAssociation: {
                associationType: proto.MessageAssociation.AssociationType.STICKER_ANNOTATION,
                parentMessageKey: parentKey
            }
        },
        stickerMessage
    };
};
/**
 * Whether an incoming message is a sensible auto sticker-react target:
 * someone else's real message in a DM or group. Own messages, status,
 * newsletters, broadcasts, and protocol/reaction stubs are skipped.
 */
export const isStickerAutoReactTarget = (message) => {
    const { key } = message;
    if (!key?.id || key.fromMe || !key.remoteJid) {
        return false;
    }
    const jid = key.remoteJid;
    if (jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) {
        return false;
    }
    if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid') && !jid.endsWith('@g.us')) {
        return false;
    }
    const content = message.message;
    if (!content || content.protocolMessage || content.reactionMessage) {
        return false;
    }
    return true;
};
//# sourceMappingURL=sticker-reaction.js.map