import type { WAMessage, WAMessageKey } from '../Types/Message.js';
export declare const STATUS_BROADCAST_JID = "status@broadcast";
export declare const isStatusKey: (key: WAMessageKey) => boolean;
export declare const isStatusMessage: (message: WAMessage) => boolean;
export type StatusReceiptTarget = {
    jid: typeof STATUS_BROADCAST_JID;
    participant: string;
    messageIds: string[];
};
/**
 * Group status keys by poster for read receipts. A status "seen" is a read
 * receipt addressed to `status@broadcast` with the poster as participant —
 * without the participant WhatsApp drops it and the poster never sees you.
 */
export declare const buildStatusReceiptTargets: (keys: WAMessageKey[]) => StatusReceiptTarget[];
export type StatusReactionContent = {
    react: {
        text: string;
        key: WAMessageKey;
    };
};
/**
 * Reaction content for a status post. Send it to `status@broadcast` with
 * `statusJidList: [posterJid]` so the reaction is fanned out to the poster;
 * `reactToStatus` on the socket wires both halves together.
 */
export declare const buildStatusReaction: (key: WAMessageKey, emoji: string) => StatusReactionContent;
export declare const statusPosterJid: (key: WAMessageKey) => string;
//# sourceMappingURL=status-helpers.d.ts.map