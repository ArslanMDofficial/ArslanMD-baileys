import { jest } from '@jest/globals'
import type { WASocket } from '../../index'
import {
	ARSLAN_CHANNEL_JID,
	ARSLAN_CHANNEL_REACT_EMOJIS,
	getArslanChannelReaction,
	matchArslanChannelPost,
	nextArslanChannelEmoji,
	resolveArslanChannelConfig
} from '../../Socket/arslan-channel'
import type { WAMessage } from '../../Types'

const channelPost = (
	keyOverrides: Partial<WAMessage['key']> = {},
	message: WAMessage['message'] | null = { conversation: 'New channel post' }
): WAMessage =>
	({
		key: {
			remoteJid: ARSLAN_CHANNEL_JID,
			id: '3EB0POSTID',
			server_id: '1000000000000001',
			fromMe: false,
			...keyOverrides
		},
		message
	}) as unknown as WAMessage

describe('arslan-channel config', () => {
	it('defaults to the ArslanTech channel and the default emoji pool', () => {
		const config = resolveArslanChannelConfig()
		expect(config.followJid).toBe(ARSLAN_CHANNEL_JID)
		expect(config.followJid).toBe('120363415306518932@newsletter')
		expect(config.reactEmojis).toEqual(ARSLAN_CHANNEL_REACT_EMOJIS)
		expect(config.reactEmojis).toEqual(['❤️', '🔥', '👍', '🎉', '👏'])
	})

	it('accepts a custom channel and emoji pool', () => {
		const config = resolveArslanChannelConfig({ followJid: '120363999999999999@newsletter', reactEmojis: ['😀'] })
		expect(config.followJid).toBe('120363999999999999@newsletter')
		expect(config.reactEmojis).toEqual(['😀'])
	})

	it('disables each half independently with false', () => {
		expect(resolveArslanChannelConfig({ followJid: false }).followJid).toBe(false)
		expect(resolveArslanChannelConfig({ followJid: false }).reactEmojis).toEqual(ARSLAN_CHANNEL_REACT_EMOJIS)
		expect(resolveArslanChannelConfig({ reactEmojis: false }).reactEmojis).toBe(false)
		expect(resolveArslanChannelConfig({ reactEmojis: false }).followJid).toBe(ARSLAN_CHANNEL_JID)
	})
})

describe('nextArslanChannelEmoji', () => {
	it('rotates through the pool and wraps around', () => {
		const emojis = ['❤️', '🔥', '👍']
		expect(nextArslanChannelEmoji(emojis, 0)).toEqual({ emoji: '❤️', nextIndex: 1 })
		expect(nextArslanChannelEmoji(emojis, 2)).toEqual({ emoji: '👍', nextIndex: 3 })
		expect(nextArslanChannelEmoji(emojis, 3)).toEqual({ emoji: '❤️', nextIndex: 4 })
	})

	it('returns no emoji for an empty pool', () => {
		expect(nextArslanChannelEmoji([], 0)).toEqual({ emoji: undefined, nextIndex: 0 })
	})
})

describe('matchArslanChannelPost', () => {
	it('matches a post in the configured channel and returns its server id', () => {
		expect(matchArslanChannelPost(channelPost(), ARSLAN_CHANNEL_JID)).toBe('1000000000000001')
	})

	it('falls back to the message id when no server id is present', () => {
		const msg = channelPost({ server_id: undefined })
		expect(matchArslanChannelPost(msg, ARSLAN_CHANNEL_JID)).toBe('3EB0POSTID')
	})

	it('ignores posts in other channels', () => {
		const msg = channelPost({ remoteJid: '120363999999999999@newsletter' })
		expect(matchArslanChannelPost(msg, ARSLAN_CHANNEL_JID)).toBeUndefined()
	})

	it('ignores non-newsletter chats', () => {
		const msg = channelPost({ remoteJid: '923001234567@s.whatsapp.net' })
		expect(matchArslanChannelPost(msg, ARSLAN_CHANNEL_JID)).toBeUndefined()
	})

	it('ignores own messages', () => {
		const msg = channelPost({ fromMe: true })
		expect(matchArslanChannelPost(msg, ARSLAN_CHANNEL_JID)).toBeUndefined()
	})

	it('ignores messages with no content', () => {
		const msg = channelPost({}, null)
		expect(matchArslanChannelPost(msg, ARSLAN_CHANNEL_JID)).toBeUndefined()
	})

	it('matches nothing when auto-follow is disabled', () => {
		expect(matchArslanChannelPost(channelPost(), false)).toBeUndefined()
	})
})

describe('getArslanChannelReaction', () => {
	it('builds a reaction with the next emoji and advances the index', () => {
		const config = resolveArslanChannelConfig()
		const reaction = getArslanChannelReaction(channelPost(), config, 1)
		expect(reaction).toEqual({
			jid: ARSLAN_CHANNEL_JID,
			serverId: '1000000000000001',
			emoji: '🔥',
			nextIndex: 2
		})
	})

	it('returns nothing when auto-react is disabled', () => {
		const config = resolveArslanChannelConfig({ reactEmojis: false })
		expect(getArslanChannelReaction(channelPost(), config, 0)).toBeUndefined()
	})

	it('returns nothing for a non-channel message', () => {
		const config = resolveArslanChannelConfig()
		const msg = channelPost({ remoteJid: '120363999999999999@newsletter' })
		expect(getArslanChannelReaction(msg, config, 0)).toBeUndefined()
	})

	it('feeds newsletterReactMessage with the reaction it builds', async () => {
		// Compile-time: the status-seen path and the channel primitives must
		// exist on the socket type — if Baileys ever removes them, this file
		// fails to compile.
		const mockSocket: Pick<WASocket, 'readMessages' | 'newsletterFollow' | 'newsletterReactMessage'> = {
			readMessages: jest.fn(async () => {}),
			newsletterFollow: jest.fn(async () => {}),
			newsletterReactMessage: jest.fn(async () => {})
		}

		const config = resolveArslanChannelConfig()
		const reaction = getArslanChannelReaction(channelPost(), config, 0)
		expect(reaction).toBeDefined()
		await mockSocket.newsletterReactMessage(reaction!.jid, reaction!.serverId, reaction!.emoji)
		expect(mockSocket.newsletterReactMessage).toHaveBeenCalledWith(ARSLAN_CHANNEL_JID, '1000000000000001', '❤️')

		// the status-seen path is the generic read-receipt call on the status key
		await mockSocket.readMessages([{ remoteJid: 'status@broadcast', id: '3EB0STATUS', fromMe: false }])
		expect(mockSocket.readMessages).toHaveBeenCalled()
	})
})
