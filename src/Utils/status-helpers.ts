/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 */
import { Boom } from '@hapi/boom'
import type { WAMessage, WAMessageKey } from '../Types/Message'

export const STATUS_BROADCAST_JID = 'status@broadcast'

export const isStatusKey = (key: WAMessageKey): boolean => key.remoteJid === STATUS_BROADCAST_JID

export const isStatusMessage = (message: WAMessage): boolean =>
	!!message.key && isStatusKey(message.key) && !message.key.fromMe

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

		const participant = key.participant || key.remoteJidAlt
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
	const participant = key.participant || key.remoteJidAlt
	if (!participant) {
		throw new Boom('status key is missing participant (poster jid)', { statusCode: 400 })
	}

	return participant
}
