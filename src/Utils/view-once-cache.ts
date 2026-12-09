/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 */
import type { WAMessage, WAMessageKey } from '../Types/Message'
import type { ILogger } from './logger'
import { downloadMediaMessage, normalizeMessageContent } from './messages'

export type ViewOnceCacheOptions = {
	/** how long a captured item stays retrievable (default 5 minutes) */
	ttlMs?: number
	/** maximum captured items kept (default 20) */
	maxEntries?: number
	/** maximum total captured bytes kept (default 48 MiB) */
	maxBytes?: number
	/** reject a single item larger than this (default 24 MiB) */
	maxEntryBytes?: number
}

export type ViewOnceCacheEntry = {
	key: WAMessageKey
	/** inner media kind, e.g. `image`, `video`, `audio`, `document` */
	mediaType: string
	mimetype?: string
	caption?: string
	buffer: Buffer
	capturedAt: number
}

type UpsertEvent = { messages: WAMessage[]; type: string }
type EventSource = {
	on(event: 'messages.upsert', handler: (update: UpsertEvent) => void): void
	off?(event: 'messages.upsert', handler: (update: UpsertEvent) => void): void
}
type Downloader = (message: WAMessage) => Promise<Buffer>

const MEDIA_FIELDS = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage'] as const

/** True when the message content is wrapped as view-once (any nesting depth). */
export const isViewOnceMessage = (message: WAMessage): boolean => {
	let content = message.message as Record<string, unknown> | null | undefined
	for (let depth = 0; depth < 5 && content; depth++) {
		if (content.viewOnceMessage || content.viewOnceMessageV2 || content.viewOnceMessageV2Extension) {
			return true
		}

		const wrapper = (content.ephemeralMessage || content.documentWithCaptionMessage) as
			| { message?: Record<string, unknown> }
			| undefined
		content = wrapper?.message
	}

	return false
}

const innerMedia = (message: WAMessage) => {
	const content = normalizeMessageContent(message.message) as Record<string, Record<string, unknown>> | undefined
	if (!content) {
		return undefined
	}

	for (const field of MEDIA_FIELDS) {
		const media = content[field]
		if (media && (media.url || media.directPath)) {
			return { field, media }
		}
	}

	return undefined
}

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
	private readonly entries = new Map<string, ViewOnceCacheEntry>()
	private totalBytes = 0
	private sweepTimer: ReturnType<typeof setInterval> | undefined
	private handler: ((update: UpsertEvent) => void) | undefined
	private source: EventSource | undefined

	constructor(
		private readonly options: Required<ViewOnceCacheOptions>,
		private readonly download: Downloader,
		private readonly logger?: ILogger
	) {}

	static withDefaults(options: ViewOnceCacheOptions = {}): Required<ViewOnceCacheOptions> {
		return {
			ttlMs: options.ttlMs ?? 5 * 60_000,
			maxEntries: options.maxEntries ?? 20,
			maxBytes: options.maxBytes ?? 48 * 1024 * 1024,
			maxEntryBytes: options.maxEntryBytes ?? 24 * 1024 * 1024
		}
	}

	attach(source: EventSource) {
		this.detach()
		this.source = source
		this.handler = update => {
			for (const message of update.messages) {
				void this.capture(message)
			}
		}

		source.on('messages.upsert', this.handler)
		this.sweepTimer = setInterval(() => this.sweep(), 60_000)
		this.sweepTimer.unref?.()
	}

	detach() {
		if (this.source && this.handler) {
			this.source.off?.('messages.upsert', this.handler)
		}

		if (this.sweepTimer) {
			clearInterval(this.sweepTimer)
			this.sweepTimer = undefined
		}

		this.source = undefined
		this.handler = undefined
	}

	async capture(message: WAMessage): Promise<ViewOnceCacheEntry | undefined> {
		const id = message.key?.id
		if (!id || this.entries.has(id) || !isViewOnceMessage(message)) {
			return undefined
		}

		const found = innerMedia(message)
		if (!found) {
			return undefined
		}

		let buffer: Buffer
		try {
			buffer = await this.download(message)
		} catch (err) {
			this.logger?.debug({ err, msgId: id }, 'view-once capture download failed')
			return undefined
		}

		if (buffer.length > this.options.maxEntryBytes) {
			return undefined
		}

		const entry: ViewOnceCacheEntry = {
			key: message.key,
			mediaType: found.field.replace('Message', ''),
			mimetype: typeof found.media.mimetype === 'string' ? found.media.mimetype : undefined,
			caption: typeof found.media.caption === 'string' ? found.media.caption : undefined,
			buffer,
			capturedAt: Date.now()
		}
		this.entries.set(id, entry)
		this.totalBytes += buffer.length
		this.enforceBounds()
		return entry
	}

	get(messageId: string): ViewOnceCacheEntry | undefined {
		this.sweep()
		return this.entries.get(messageId)
	}

	get size(): number {
		return this.entries.size
	}

	get bytes(): number {
		return this.totalBytes
	}

	clear() {
		this.entries.clear()
		this.totalBytes = 0
	}

	sweep(now: number = Date.now()) {
		for (const [id, entry] of this.entries) {
			if (now - entry.capturedAt >= this.options.ttlMs) {
				this.remove(id)
			}
		}
	}

	private remove(id: string) {
		const entry = this.entries.get(id)
		if (entry) {
			this.totalBytes -= entry.buffer.length
			this.entries.delete(id)
		}
	}

	private enforceBounds() {
		// Map iteration is insertion order: evict oldest first.
		for (const id of this.entries.keys()) {
			if (this.entries.size <= this.options.maxEntries && this.totalBytes <= this.options.maxBytes) {
				break
			}

			this.remove(id)
		}
	}
}

export type ViewOnceSocketLike = {
	ev: EventSource
	updateMediaMessage?: (message: WAMessage) => Promise<WAMessage>
}

/**
 * Attach a view-once arrival cache to a socket. Returns the cache; retrieve
 * captured media with `cache.get(messageId)` (also exposed on the socket as
 * `getViewOnce` when enabled through SocketConfig).
 */
export const attachViewOnceCache = (
	sock: ViewOnceSocketLike,
	options: ViewOnceCacheOptions = {},
	logger?: ILogger
): ViewOnceCache => {
	const cache = new ViewOnceCache(
		ViewOnceCache.withDefaults(options),
		message =>
			downloadMediaMessage(message, 'buffer', {}, {
				reuploadRequest: sock.updateMediaMessage ?? (async msg => msg),
				logger: logger as ILogger
			}),
		logger
	)
	cache.attach(sock.ev)
	return cache
}
