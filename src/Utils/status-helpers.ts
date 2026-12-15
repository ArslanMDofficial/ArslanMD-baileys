/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 */
import { Boom } from '@hapi/boom'
import type { WAMessage, WAMessageKey } from '../Types/Message'
import { areJidsSameUser, type BinaryNode, isLidUser } from '../WABinary'

export const STATUS_BROADCAST_JID = 'status@broadcast'

export const isStatusKey = (key: WAMessageKey): boolean => key.remoteJid === STATUS_BROADCAST_JID

export const isStatusMessage = (message: WAMessage): boolean =>
	!!message.key && isStatusKey(message.key) && !message.key.fromMe

/**
 * Poster jid to address receipts/reactions to. When the poster arrives as
 * an `@lid` participant with the phone-number jid alongside
 * (`participantAlt`), the server silently ignores receipts addressed to
 * the LID — the PN jid is the one that lands.
 */
export const statusPosterPn = (key: WAMessageKey): string | undefined => {
	if (isLidUser(key.participant ?? undefined) && key.participantAlt && !isLidUser(key.participantAlt)) {
		return key.participantAlt
	}

	return key.participant || key.remoteJidAlt
}

export type StatusReceiptTarget = {
	jid: typeof STATUS_BROADCAST_JID
	participant: string
	messageIds: string[]
}

/**
 * Group status keys by poster for read receipts. A status "seen" is a read
 * receipt addressed to `status@broadcast` with the poster as participant —
 * without the participant WhatsApp drops it and the poster never sees you.
 */
export const buildStatusReceiptTargets = (keys: WAMessageKey[]): StatusReceiptTarget[] => {
	const byParticipant = new Map<string, string[]>()
	for (const key of keys) {
		if (!isStatusKey(key) || key.fromMe || !key.id) {
			continue
		}

		const participant = statusPosterPn(key)
		if (!participant) {
			throw new Boom('status key is missing participant (poster jid)', { statusCode: 400 })
		}

		const ids = byParticipant.get(participant) ?? []
		ids.push(key.id)
		byParticipant.set(participant, ids)
	}

	return [...byParticipant.entries()].map(([participant, messageIds]) => ({
		jid: STATUS_BROADCAST_JID,
		participant,
		messageIds
	}))
}

export type StatusReactionContent = {
	react: { text: string; key: WAMessageKey }
}

/**
 * Reaction content for a status post. Send it to `status@broadcast` with
 * `statusJidList: [posterJid]` so the reaction is fanned out to the poster;
 * `reactToStatus` on the socket wires both halves together.
 */
export const buildStatusReaction = (key: WAMessageKey, emoji: string): StatusReactionContent => {
	if (!isStatusKey(key) || !key.id) {
		throw new Boom('reactToStatus needs a status@broadcast message key', { statusCode: 400 })
	}

	return { react: { text: emoji, key } }
}

export const statusPosterJid = (key: WAMessageKey): string => {
	const participant = statusPosterPn(key)
	if (!participant) {
		throw new Boom('status key is missing participant (poster jid)', { statusCode: 400 })
	}

	return participant
}

/**
 * WhatsApp now delivers some accounts' contact statuses as a top-level
 * `<status>` stanza instead of a `<message from="status@broadcast">`.
 * A socket with no `CB:status` handler never acks them, so the server
 * holds the statuses back and eventually cuts the stream (~50 min).
 * This builds the `status@broadcast` message shape library users already
 * handle in `messages.upsert` from that stanza. The poster is the
 * `participant` (often an `@lid`, with the phone-number jid in
 * `participant_pn`); `from` is `status@broadcast` itself. Returns
 * undefined when the stanza carries no usable id/poster — the caller
 * still acks it so the server stops holding it back.
 */
export const statusMessageFromStanza = (
	node: BinaryNode,
	me?: { id?: string; lid?: string }
): WAMessage | undefined => {
	const { attrs } = node
	const participant =
		attrs.participant || (attrs.from && attrs.from !== STATUS_BROADCAST_JID ? attrs.from : undefined)
	if (!attrs.id || !participant) {
		return undefined
	}

	const participantAlt = attrs.participant_pn || attrs.participantPn || undefined
	const fromMe =
		areJidsSameUser(participant, me?.id) ||
		areJidsSameUser(participant, me?.lid) ||
		areJidsSameUser(participantAlt, me?.id)

	return {
		key: {
			remoteJid: STATUS_BROADCAST_JID,
			id: attrs.id,
			fromMe,
			participant,
			participantAlt
		},
		messageTimestamp: attrs.t ? Number(attrs.t) : undefined,
		pushName: attrs.notify || undefined,
		broadcast: true
	} as WAMessage
}
