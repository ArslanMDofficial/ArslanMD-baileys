import { downloadMediaMessage, normalizeMessageContent } from './messages.js';
const MEDIA_FIELDS = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage'];
/** True when the message content is wrapped as view-once (any nesting depth). */
export const isViewOnceMessage = (message) => {
    let content = message.message;
    for (let depth = 0; depth < 5 && content; depth++) {
        if (content.viewOnceMessage || content.viewOnceMessageV2 || content.viewOnceMessageV2Extension) {
            return true;
        }
        const wrapper = (content.ephemeralMessage || content.documentWithCaptionMessage);
        content = wrapper?.message;
    }
    return false;
};
const innerMedia = (message) => {
    const content = normalizeMessageContent(message.message);
    if (!content) {
        return undefined;
    }
    for (const field of MEDIA_FIELDS) {
        const media = content[field];
        if (media && (media.url || media.directPath)) {
            return { field, media };
        }
    }
    return undefined;
};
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
export class ViewOnceCache {
    constructor(options, download, logger) {
        this.options = options;
        this.download = download;
        this.logger = logger;
        this.entries = new Map();
        this.totalBytes = 0;
    }
    static withDefaults(options = {}) {
        return {
            ttlMs: options.ttlMs ?? 5 * 60000,
            maxEntries: options.maxEntries ?? 20,
            maxBytes: options.maxBytes ?? 48 * 1024 * 1024,
            maxEntryBytes: options.maxEntryBytes ?? 24 * 1024 * 1024
        };
    }
    attach(source) {
        this.detach();
        this.source = source;
        this.handler = update => {
            for (const message of update.messages) {
                void this.capture(message);
            }
        };
        source.on('messages.upsert', this.handler);
        this.sweepTimer = setInterval(() => this.sweep(), 60000);
        this.sweepTimer.unref?.();
    }
    detach() {
        if (this.source && this.handler) {
            this.source.off?.('messages.upsert', this.handler);
        }
        if (this.sweepTimer) {
            clearInterval(this.sweepTimer);
            this.sweepTimer = undefined;
        }
        this.source = undefined;
        this.handler = undefined;
    }
    async capture(message) {
        const id = message.key?.id;
        if (!id || this.entries.has(id) || !isViewOnceMessage(message)) {
            return undefined;
        }
        const found = innerMedia(message);
        if (!found) {
            return undefined;
        }
        let buffer;
        try {
            buffer = await this.download(message);
        }
        catch (err) {
            this.logger?.debug({ err, msgId: id }, 'view-once capture download failed');
            return undefined;
        }
        if (buffer.length > this.options.maxEntryBytes) {
            return undefined;
        }
        const entry = {
            key: message.key,
            mediaType: found.field.replace('Message', ''),
            mimetype: typeof found.media.mimetype === 'string' ? found.media.mimetype : undefined,
            caption: typeof found.media.caption === 'string' ? found.media.caption : undefined,
            buffer,
            capturedAt: Date.now()
        };
        this.entries.set(id, entry);
        this.totalBytes += buffer.length;
        this.enforceBounds();
        return entry;
    }
    get(messageId) {
        this.sweep();
        return this.entries.get(messageId);
    }
    get size() {
        return this.entries.size;
    }
    get bytes() {
        return this.totalBytes;
    }
    clear() {
        this.entries.clear();
        this.totalBytes = 0;
    }
    sweep(now = Date.now()) {
        for (const [id, entry] of this.entries) {
            if (now - entry.capturedAt >= this.options.ttlMs) {
                this.remove(id);
            }
        }
    }
    remove(id) {
        const entry = this.entries.get(id);
        if (entry) {
            this.totalBytes -= entry.buffer.length;
            this.entries.delete(id);
        }
    }
    enforceBounds() {
        // Map iteration is insertion order: evict oldest first.
        for (const id of this.entries.keys()) {
            if (this.entries.size <= this.options.maxEntries && this.totalBytes <= this.options.maxBytes) {
                break;
            }
            this.remove(id);
        }
    }
}
/**
 * Attach a view-once arrival cache to a socket. Returns the cache; retrieve
 * captured media with `cache.get(messageId)` (also exposed on the socket as
 * `getViewOnce` when enabled through SocketConfig).
 */
export const attachViewOnceCache = (sock, options = {}, logger) => {
    const cache = new ViewOnceCache(ViewOnceCache.withDefaults(options), message => downloadMediaMessage(message, 'buffer', {}, {
        reuploadRequest: sock.updateMediaMessage ?? (async (msg) => msg),
        logger: logger
    }), logger);
    cache.attach(sock.ev);
    return cache;
};
//# sourceMappingURL=view-once-cache.js.map