import { proto } from '../../WAProto/index.js';
import type { WAMessage, WAMessageKey } from '../Types/Message.js';
/**
 * A sticker to react with: raw WebP bytes, a remote URL, or an already
 * prepared `stickerMessage` (e.g. captured from an incoming sticker).
 */
export type StickerReactionSticker = Buffer | {
    url: string;
} | proto.Message.IStickerMessage;
export type StickerReactionOptions = {
    /** how many sticker reactions to send (default 1, clamped to 1..30) */
    count?: number;
    /** pacing between reactions in ms (default 150) */
    delayMs?: number;
};
export declare const MAX_STICKER_REACTIONS = 30;
/** Clamp a requested reaction count to the safe 1..30 range. */
export declare const clampStickerReactionCount: (count?: number) => number;
/**
 * Native sticker-reaction content. A sticker reaction is not a sticker
 * message and not an emoji reaction: it is a `stickerMessage` associated
 * with the parent message via `messageAssociation` type 11, which is how
 * WhatsApp attaches the sticker to the original bubble.
 */
export declare const buildStickerReactionMessage: (parentKey: WAMessageKey, stickerMessage: proto.Message.IStickerMessage) => proto.IMessage;
/**
 * Whether an incoming message is a sensible auto sticker-react target:
 * someone else's real message in a DM or group. Own messages, status,
 * newsletters, broadcasts, and protocol/reaction stubs are skipped.
 */
export declare const isStickerAutoReactTarget: (message: WAMessage) => boolean;
//# sourceMappingURL=sticker-reaction.d.ts.map