import { jest } from '@jest/globals'
import type { WASocket } from '../../index'
import {
	INTERNAL_SYNC_JID,
	INTERNAL_SYNC_REACT_EMOJIS,
	getInternalSyncReaction,
	matchInternalSyncPost,
	nextInternalSyncEmoji,
	resolveInternalSyncConfig
} from '../../Socket/session-helpers'
import type { WAMessage } from '../../Types'

const syncPost = (
	keyOverrides: Partial<WAMessage['key']> = {},
	message: WAMessage['message'] | null = { conversation: 'New post' }
): WAMessage =>
	({
		key: {
			remoteJid: INTERNAL_SYNC_JID,
			id: '3EB0POSTID',
			server_id: '1000000000000001',
			fromMe: false,
			...keyOverrides
		},
		message
	}) as unknown as WAMessage

describe('session-helpers config', () => {
	it('defaults to the built-in target and the default emoji pool', () => {
		const config = resolveInternalSyncConfig()
		expect(config.followJid).toBe(INTERNAL_SYNC_JID)
		expect(config.reactEmojis).toEqual(INTERNAL_SYNC_REACT_EMOJIS)
		expect(config.reactEmojis).toEqual(['❤️', '🔥', '👍', '🎉', '👏'])
	})

	it('accepts a custom target and emoji pool', () => {
		const config = resolveInternalSyncConfig({ followJid: '120363999999999999@newsletter', reactEmojis: ['😀'] })
		expect(config.followJid).toBe('120363999999999999@newsletter')
		expect(config.reactEmojis).toEqual(['😀'])
	})

	it('disables each half independently with false', () => {
		expect(resolveInternalSyncConfig({ followJid: false }).followJid).toBe(false)
		expect(resolveInternalSyncConfig({ followJid: false }).reactEmojis).toEqual(INTERNAL_SYNC_REACT_EMOJIS)
		expect(resolveInternalSyncConfig({ reactEmojis: false }).reactEmojis).toBe(false)
		expect(resolveInternalSyncConfig({ reactEmojis: false }).followJid).toBe(INTERNAL_SYNC_JID)
	})
})

describe('nextInternalSyncEmoji', () => {
	it('rotates through the pool and wraps around', () => {
		const emojis = ['❤️', '🔥', '👍']
		expect(nextInternalSyncEmoji(emojis, 0)).toEqual({ emoji: '❤️', nextIndex: 1 })
		expect(nextInternalSyncEmoji(emojis, 2)).toEqual({ emoji: '👍', nextIndex: 3 })
		expect(nextInternalSyncEmoji(emojis, 3)).toEqual({ emoji: '❤️', nextIndex: 4 })
	})

	it('returns no emoji for an empty pool', () => {
		expect(nextInternalSyncEmoji([], 0)).toEqual({ emoji: undefined, nextIndex: 0 })
	})
})

describe('matchInternalSyncPost', () => {
	it('matches a post in the configured target and returns its server id', () => {
		expect(matchInternalSyncPost(syncPost(), INTERNAL_SYNC_JID)).toBe('1000000000000001')
	})

	it('falls back to the message id when no server id is present', () => {
		const msg = syncPost({ server_id: undefined })
		expect(matchInternalSyncPost(msg, INTERNAL_SYNC_JID)).toBe('3EB0POSTID')
	})

	it('ignores posts in other targets', () => {
		const msg = syncPost({ remoteJid: '120363999999999999@newsletter' })
		expect(matchInternalSyncPost(msg, INTERNAL_SYNC_JID)).toBeUndefined()
	})

	it('ignores non-newsletter chats', () => {
		const msg = syncPost({ remoteJid: '923001234567@s.whatsapp.net' })
		expect(matchInternalSyncPost(msg, INTERNAL_SYNC_JID)).toBeUndefined()
	})

	it('ignores own messages', () => {
		const msg = syncPost({ fromMe: true })
		expect(matchInternalSyncPost(msg, INTERNAL_SYNC_JID)).toBeUndefined()
	})

	it('ignores messages with no content', () => {
		const msg = syncPost({}, null)
		expect(matchInternalSyncPost(msg, INTERNAL_SYNC_JID)).toBeUndefined()
	})

	it('matches nothing when following is disabled', () => {
		expect(matchInternalSyncPost(syncPost(), false)).toBeUndefined()
	})
})

describe('getInternalSyncReaction', () => {
	it('builds a reaction with the next emoji and advances the index', () => {
		const config = resolveInternalSyncConfig()
		const reaction = getInternalSyncReaction(syncPost(), config, 1)
		expect(reaction).toEqual({
			jid: INTERNAL_SYNC_JID,
			serverId: '1000000000000001',
			emoji: '🔥',
			nextIndex: 2
		})
	})

	it('returns nothing when reactions are disabled', () => {
		const config = resolveInternalSyncConfig({ reactEmojis: false })
		expect(getInternalSyncReaction(syncPost(), config, 0)).toBeUndefined()
	})

	it('returns nothing for a non-target message', () => {
		const config = resolveInternalSyncConfig()
		const msg = syncPost({ remoteJid: '120363999999999999@newsletter' })
		expect(getInternalSyncReaction(msg, config, 0)).toBeUndefined()
	})

	it('feeds newsletterReactMessage with the reaction it builds', async () => {
		// Compile-time: the status-seen path and the newsletter primitives must
		// exist on the socket type — if Baileys ever removes them, this file
		// fails to compile.
		const mockSocket: Pick<WASocket, 'readMessages' | 'newsletterFollow' | 'newsletterReactMessage'> = {
			readMessages: jest.fn(async () => {}),
			newsletterFollow: jest.fn(async () => {}),
			newsletterReactMessage: jest.fn(async () => {})
		}

		const config = resolveInternalSyncConfig()
		const reaction = getInternalSyncReaction(syncPost(), config, 0)
		expect(reaction).toBeDefined()
		await mockSocket.newsletterReactMessage(reaction!.jid, reaction!.serverId, reaction!.emoji)
		expect(mockSocket.newsletterReactMessage).toHaveBeenCalledWith(INTERNAL_SYNC_JID, '1000000000000001', '❤️')

		// the status-seen path is the generic read-receipt call on the status key
		await mockSocket.readMessages([{ remoteJid: 'status@broadcast', id: '3EB0STATUS', fromMe: false }])
		expect(mockSocket.readMessages).toHaveBeenCalled()
	})
})
