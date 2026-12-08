import type { EventEmitter } from 'events'
import type { BinaryNode } from '../WABinary/types'

export type WACallUpdateType =
	| 'offer'
	| 'ringing'
	| 'preaccept'
	| 'transport'
	| 'relaylatency'
	| 'timeout'
	| 'reject'
	| 'accept'
	| 'terminate'

export type WACallEvent = {
	chatId: string
	from: string
	callerPn?: string
	isGroup?: boolean
	groupJid?: string
	id: string
	date: Date
	isVideo?: boolean
	status: WACallUpdateType
	offline: boolean
	latencyMs?: number
}

/**
 * Structural subset of a Baileys socket that the outgoing call engine needs.
 * A full `WASocket` satisfies this; tests may pass a mock with the same shape.
 * `assertSessions` / `getUSyncDevices` are optional: without them the engine
 * falls back to addressing the callee JID directly (and logs a warning).
 */
export type CallSocketDeps = {
	sendNode: (node: BinaryNode) => Promise<void> | void
	query: (node: BinaryNode, timeoutMs?: number) => Promise<BinaryNode>
	ws: {
		on: (event: string, listener: (node: BinaryNode) => void) => unknown
		off?: (event: string, listener: (node: BinaryNode) => void) => unknown
		removeListener?: (event: string, listener: (node: BinaryNode) => void) => unknown
	}
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	ev?: any
	authState: {
		creds: {
			me?: { id: string; lid?: string } | null
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			account?: any
		}
	}
	signalRepository: {
		encryptMessage: (opts: {
			jid: string
			data: Uint8Array
		}) => Promise<{ type: 'pkmsg' | 'msg'; ciphertext: Uint8Array }>
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		lidMapping?: any
	}
	assertSessions?: (jids: string[], force?: boolean) => Promise<unknown>
	getUSyncDevices?: (
		jids: string[],
		useCache: boolean,
		ignoreZeroDevices: boolean
	) => Promise<Array<{ jid: string; user?: string; device?: number } | string>>
	generateMessageTag?: () => string
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	logger?: any
}

export type CallEngineOptions = {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	logger?: any
	ffmpegPath?: string
	ffprobePath?: string
	tmpDir?: string
	maxConcurrentCalls?: number
	/** Internal/testing: build the offer and handle signalling, skip WebRTC transport. */
	disableTransport?: boolean
}

export type CallMediaOptions = {
	autoEndCall?: boolean
	loop?: boolean
	autoDowngrade?: boolean
	video?: boolean
}

export type CallEndedReason = 'hangup' | 'rejected' | 'terminated' | 'timeout' | 'media-ended' | 'error' | 'engine-end'

/**
 * Handle for one outgoing call. Events:
 * - `ringing` — callee device pre-accepted / is ringing
 * - `connected` — callee accepted; media is flowing (or about to)
 * - `item` — `{ index, kind }` a media item (audio/video) started playing
 * - `downgraded` — video was dropped, call continues as audio-only
 * - `ended` — `(reason: CallEndedReason, detail?: string)` call is over, resources released
 * - `error` — `(err: Error)` non-fatal or fatal error (only emitted if listened to)
 */
export interface CallHandle extends EventEmitter {
	readonly callId: string
	/** Last error seen by the session, kept even if no `error` listener was attached yet. */
	readonly lastError?: Error
	/** Short human-readable detail for why the call ended, when known. */
	readonly endedDetail?: string
	/** Toggle silence: sends silence frames + mute stanza. Resolves to the new muted state. */
	silent: () => Promise<boolean>
	hangup: () => Promise<void>
}

export type CallEngine = {
	call: (
		phoneOrJid: string,
		mediaPath: string,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		resolution?: any,
		options?: CallMediaOptions
	) => Promise<CallHandle>
	hangup: (callId: string) => Promise<void>
	end: (force?: boolean) => Promise<void>
}
