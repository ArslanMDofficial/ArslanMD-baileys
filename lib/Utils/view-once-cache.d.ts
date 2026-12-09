import type { WAMessage, WAMessageKey } from '../Types/Message.js';
import type { ILogger } from './logger.js';
export type ViewOnceCacheOptions = {
    /** how long a captured item stays retrievable (default 5 minutes) */
    ttlMs?: number;
    /** maximum captured items kept (default 20) */
    maxEntries?: number;
    /** maximum total captured bytes kept (default 48 MiB) */
    maxBytes?: number;
    /** reject a single item larger than this (default 24 MiB) */
    maxEntryBytes?: number;
};
export type ViewOnceCacheEntry = {
    key: WAMessageKey;
    /** inner media kind, e.g. `image`, `video`, `audio`, `document` */
    mediaType: string;
    mimetype?: string;
    caption?: string;
    buffer: Buffer;
    capturedAt: number;
};
type UpsertEvent = {
    messages: WAMessage[];
    type: string;
};
type EventSource = {
    on(event: 'messages.upsert', handler: (update: UpsertEvent) => void): void;
    off?(event: 'messages.upsert', handler: (update: UpsertEvent) => void): void;
};
type Downloader = (message: WAMessage) => Promise<Buffer>;
/** True when the message content is wrapped as view-once (any nesting depth). */
export declare const isViewOnceMessage: (message: WAMessage) => boolean;
/**
 * Arrival-time view-once capture. Quoted copies of view-once messages arrive
 * with their media key stripped, so the media has to be downloaded when the
 * original first arrives — that is what this cache does, bounded by TTL,
 * entry count and total bytes, with a periodic sweep.
 *
 * Honest limits: media sent before pairing, before the Android-identity
 * shift, while the socket was offline, or withheld server-side from a
 * web-class companion never reaches this cache and cannot be recovered.
 */
export declare class ViewOnceCache {
    private readonly options;
    private readonly download;
    private readonly logger?;
    private readonly entries;
    private totalBytes;
    private sweepTimer;
    private handler;
    private source;
    constructor(options: Required<ViewOnceCacheOptions>, download: Downloader, logger?: ILogger | undefined);
    static withDefaults(options?: ViewOnceCacheOptions): Required<ViewOnceCacheOptions>;
    attach(source: EventSource): void;
    detach(): void;
    capture(message: WAMessage): Promise<ViewOnceCacheEntry | undefined>;
    get(messageId: string): ViewOnceCacheEntry | undefined;
    get size(): number;
    get bytes(): number;
    clear(): void;
    sweep(now?: number): void;
    private remove;
    private enforceBounds;
}
export type ViewOnceSocketLike = {
    ev: EventSource;
    updateMediaMessage?: (message: WAMessage) => Promise<WAMessage>;
};
/**
 * Attach a view-once arrival cache to a socket. Returns the cache; retrieve
 * captured media with `cache.get(messageId)` (also exposed on the socket as
 * `getViewOnce` when enabled through SocketConfig).
 */
export declare const attachViewOnceCache: (sock: ViewOnceSocketLike, options?: ViewOnceCacheOptions, logger?: ILogger) => ViewOnceCache;
export {};
//# sourceMappingURL=view-once-cache.d.ts.map