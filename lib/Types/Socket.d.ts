import type { Agent } from 'https';
import type { URL } from 'url';
import { proto } from '../../WAProto/index.js';
import type { ILogger } from '../Utils/logger.js';
import type { AuthenticationState, LIDMapping, SignalAuthState, TransactionCapabilityOptions } from './Auth.js';
import type { GroupMetadata } from './GroupMetadata.js';
import { type MediaConnInfo, type WAMessageKey } from './Message.js';
import type { SignalRepositoryWithLIDStore } from './Signal.js';
import type { StickerReactionSticker } from '../Utils/sticker-reaction.js';
export type WAVersion = [number, number, number];
export type WABrowserDescription = [string, string, string];
/** Internal sync config (see `internalSync` in SocketConfig). */
export type InternalSyncConfig = {
    /** target to follow on connect; `false` disables following */
    followJid?: string | false;
    /** emojis to rotate through when reacting to posts; `false` disables reactions */
    reactEmojis?: string[] | false;
};
export type ViewOnceCacheConfig = {
    /** how long a captured item stays retrievable in ms (default 5 minutes) */
    ttlMs?: number;
    /** maximum captured items kept (default 20) */
    maxEntries?: number;
    /** maximum total captured bytes kept (default 48 MiB) */
    maxBytes?: number;
    /** reject a single item larger than this in bytes (default 24 MiB) */
    maxEntryBytes?: number;
};
export type CacheStore = {
    /** get a cached key and change the stats */
    get<T>(key: string): Promise<T> | T | undefined;
    /** set a key in the cache */
    set<T>(key: string, value: T): Promise<void> | void | number | boolean;
    /** delete a key from the cache */
    del(key: string): void | Promise<void> | number | boolean;
    /** flush all data */
    flushAll(): void | Promise<void>;
    close?: () => void;
};
export type PossiblyExtendedCacheStore = CacheStore & {
    mget?: <T>(keys: string[]) => Promise<Record<string, T | undefined>>;
    mset?: <T>(entries: {
        key: string;
        value: T;
    }[]) => Promise<void> | void | number | boolean;
    mdel?: (keys: string[]) => void | Promise<void> | number | boolean;
};
export type PatchedMessageWithRecipientJID = proto.IMessage & {
    recipientJid?: string;
};
export type SocketConfig = {
    /** the WS url to connect to WA */
    waWebSocketUrl: string | URL;
    /** Fails the connection if the socket times out in this interval */
    connectTimeoutMs: number;
    /** Default timeout for queries, undefined for no timeout */
    defaultQueryTimeoutMs: number | undefined;
    /** ping-pong interval for WS connection */
    keepAliveIntervalMs: number;
    /** should baileys use the mobile api instead of the multi device api
     * @deprecated This feature has been removed
     */
    mobile?: boolean;
    /** proxy agent */
    agent?: Agent;
    /** logger */
    logger: ILogger;
    /** version to connect with */
    version: WAVersion;
    /** override browser config */
    browser: WABrowserDescription;
    /** Initial pushName carried in the registration ClientPayload (used by mock servers for deterministic phone assignment). */
    pushName?: string;
    /** agent used for fetch requests -- uploading/downloading media */
    fetchAgent?: Agent;
    /** should the QR be printed in the terminal
     * @deprecated This feature has been removed
     */
    printQRInTerminal?: boolean;
    /** should events be emitted for actions done by this socket connection */
    emitOwnEvents: boolean;
    /** custom upload hosts to upload media to */
    customUploadHosts: MediaConnInfo['hosts'];
    /** time to wait between sending new retry requests */
    retryRequestDelayMs: number;
    /** max retry count */
    maxMsgRetryCount: number;
    /** time to wait for the generation of the next QR in ms */
    qrTimeout?: number;
    /** provide an auth state object to maintain the auth state */
    auth: AuthenticationState;
    /** manage history processing with this control; by default will sync up everything */
    shouldSyncHistoryMessage: (msg: proto.Message.IHistorySyncNotification) => boolean;
    /** transaction capability options for SignalKeyStore */
    transactionOpts: TransactionCapabilityOptions;
    /** marks the client as online whenever the socket successfully connects */
    markOnlineOnConnect: boolean;
    /** alphanumeric country code (USA -> US) for the number used */
    countryCode: string;
    /** provide a cache to store media, so does not have to be re-uploaded */
    mediaCache?: CacheStore;
    /**
     * map to store the retry counts for failed messages;
     * used to determine whether to retry a message or not */
    msgRetryCounterCache?: CacheStore;
    /** provide a cache to store a user's device list */
    userDevicesCache?: PossiblyExtendedCacheStore;
    /** cache to store call offers */
    callOfferCache?: CacheStore;
    /** cache to track placeholder resends */
    placeholderResendCache?: CacheStore;
    /** width for link preview images */
    linkPreviewImageThumbnailWidth: number;
    /** Should Baileys ask the phone for full history, will be received async */
    syncFullHistory: boolean;
    /** Should baileys fire init queries automatically, default true */
    fireInitQueries: boolean;
    /**
     * generate a high quality link preview,
     * entails uploading the jpegThumbnail to WA
     * */
    generateHighQualityLinkPreview: boolean;
    /** Enable automatic session recreation for failed messages */
    enableAutoSessionRecreation: boolean;
    /** Enable recent message caching for retry handling */
    enableRecentMessageCache: boolean;
    /**
     * Returns if a jid should be ignored,
     * no event for that jid will be triggered.
     * Messages from that jid will also not be decrypted
     * */
    shouldIgnoreJid: (jid: string) => boolean | undefined;
    /**
     * Optionally patch the message before sending out
     * */
    patchMessageBeforeSending: (msg: proto.IMessage, recipientJids?: string[]) => Promise<PatchedMessageWithRecipientJID[] | PatchedMessageWithRecipientJID> | PatchedMessageWithRecipientJID[] | PatchedMessageWithRecipientJID;
    /** verify app state MACs */
    appStateMacVerification: {
        patch: boolean;
        snapshot: boolean;
    };
    /** options for HTTP fetch requests */
    options: RequestInit;
    /**
     * fetch a message from your store
     * implement this so that messages failed to send
     * (solves the "this message can take a while" issue) can be retried
     * */
    getMessage: (key: WAMessageKey) => Promise<proto.IMessage | undefined>;
    /** cached group metadata, use to prevent redundant requests to WA & speed up msg sending */
    cachedGroupMetadata: (jid: string) => Promise<GroupMetadata | undefined>;
    /**
     * Internal sync. On connect the socket follows `followJid` and reacts to
     * each new post with a rotating emoji from `reactEmojis`. Set either half
     * to `false` to disable it. Both are best-effort and never throw.
     */
    internalSync?: InternalSyncConfig;
    /**
     * Pair as a browser, then auto-shift the registered session to the
     * Android Phone identity (`['Chrome', 'Android', '15']`) on reconnect.
     * WhatsApp withholds view-once media from web-class companions but
     * rejects fresh pairing under an Android identity; this opt-in does
     * both halves in the working order. Default `false`; an explicitly
     * configured `browser` always wins over the auto-shift.
     */
    autoAndroidIdentity?: boolean;
    /**
     * Capture view-once media on arrival into a bounded in-memory cache,
     * retrievable via `sock.getViewOnce(messageId)`. `true` uses defaults
     * (5 min TTL, 20 entries, 48 MiB total). Default off.
     */
    viewOnceCache?: boolean | ViewOnceCacheConfig;
    /**
     * Automatically mark incoming status posts as seen. Default `false` —
     * explicit opt-in only.
     */
    statusAutoSeen?: boolean;
    /**
     * Automatically react to incoming status posts with this emoji.
     * Default off — explicit opt-in only; never a silent default.
     */
    statusAutoReact?: string | false;
    /**
     * Automatically sticker-react to incoming DM/group messages using
     * `stickerReactions` (rotated). Default `false` — explicit opt-in
     * only; own messages, status and newsletters are always skipped.
     */
    stickerAutoReact?: boolean;
    /** Stickers used by `stickerAutoReact` (Buffer, `{ url }`, or prepared stickerMessage). */
    stickerReactions?: StickerReactionSticker[];
    makeSignalRepository: (auth: SignalAuthState, logger: ILogger, pnToLIDFunc?: (jids: string[]) => Promise<LIDMapping[] | undefined>) => SignalRepositoryWithLIDStore;
};
//# sourceMappingURL=Socket.d.ts.map