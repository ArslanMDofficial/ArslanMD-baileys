import type { WAMessage, WAMessageKey } from '../../Types/Message'
import { resolveAutoAndroidBrowser } from '../../Utils/auto-android-identity'
import { buildAckStanza } from '../../Utils/stanza-ack'
import {
	buildStatusReaction,
	buildStatusReceiptTargets,
	isStatusMessage,
	STATUS_BROADCAST_JID,
	statusMessageFromStanza,
	statusPosterJid
} from '../../Utils/status-helpers'
import { isViewOnceMessage, ViewOnceCache } from '../../Utils/view-once-cache'

describe('resolveAutoAndroidBrowser', () => {
	it('keeps legacy behaviour when the opt-in is off', () => {
		expect(resolveAutoAndroidBrowser({ registered: false })).toBeUndefined()
		expect(resolveAutoAndroidBrowser({ autoAndroidIdentity: false, registered: true })).toBeUndefined()
	})

	it('pairs as a browser while unregistered so pairing codes keep working', () => {
		expect(resolveAutoAndroidBrowser({ autoAndroidIdentity: true, registered: false })).toEqual([
			'Mac OS',
			'Chrome',
			'14.4.1'
		])
	})

	it('shifts the registered session to the Android Phone identity', () => {
		expect(resolveAutoAndroidBrowser({ autoAndroidIdentity: true, registered: true })).toEqual([
			'Chrome',
			'Android',
			'15'
		])
	})

	it('lets an explicit browser win over the auto-shift', () => {
		const explicit: [string, string, string] = ['Windows', 'Firefox', '10']
		expect(
			resolveAutoAndroidBrowser({ autoAndroidIdentity: true, explicitBrowser: explicit, registered: true })
		).toEqual(explicit)
	})
})

const viewOnceMsg = (id: string): WAMessage =>
	({
		key: { remoteJid: '923001234567@s.whatsapp.net', id, fromMe: false },
		message: {
			viewOnceMessageV2: {
				message: { imageMessage: { url: 'https://example.com/x', mimetype: 'image/jpeg', caption: 'hi' } }
			}
		}
	}) as WAMessage

describe('ViewOnceCache', () => {
	it('detects view-once wrappers through ephemeral nesting', () => {
		expect(isViewOnceMessage(viewOnceMsg('A'))).toBe(true)
		const nested = {
			key: { id: 'B' },
			message: { ephemeralMessage: { message: { viewOnceMessage: { message: { imageMessage: {} } } } } }
		} as WAMessage
		expect(isViewOnceMessage(nested)).toBe(true)
		const plain = { key: { id: 'C' }, message: { conversation: 'hello' } } as WAMessage
		expect(isViewOnceMessage(plain)).toBe(false)
	})

	it('captures on arrival and retrieves by message id', async () => {
		const cache = new ViewOnceCache(ViewOnceCache.withDefaults(), async () => Buffer.from('img-bytes'))
		const entry = await cache.capture(viewOnceMsg('M1'))
		expect(entry?.mediaType).toBe('image')
		expect(entry?.mimetype).toBe('image/jpeg')
		expect(cache.get('M1')?.buffer.toString()).toBe('img-bytes')
		expect(cache.get('missing')).toBeUndefined()
	})

	it('ignores non-view-once messages and failed downloads', async () => {
		const plain = { key: { id: 'P1' }, message: { imageMessage: { url: 'https://example.com/x' } } } as WAMessage
		const cache = new ViewOnceCache(ViewOnceCache.withDefaults(), async () => Buffer.from('x'))
		expect(await cache.capture(plain)).toBeUndefined()

		const failing = new ViewOnceCache(ViewOnceCache.withDefaults(), async () => {
			throw new Error('gone')
		})
		expect(await failing.capture(viewOnceMsg('M2'))).toBeUndefined()
		expect(failing.size).toBe(0)
	})

	it('expires entries after the TTL', async () => {
		const cache = new ViewOnceCache(ViewOnceCache.withDefaults({ ttlMs: 1000 }), async () => Buffer.from('x'))
		const entry = await cache.capture(viewOnceMsg('M3'))
		cache.sweep(entry!.capturedAt + 1001)
		expect(cache.size).toBe(0)
		expect(cache.bytes).toBe(0)
	})

	it('evicts oldest entries past count and byte bounds', async () => {
		const byCount = new ViewOnceCache(
			ViewOnceCache.withDefaults({ maxEntries: 2 }),
			async () => Buffer.from('1234')
		)
		await byCount.capture(viewOnceMsg('E1'))
		await byCount.capture(viewOnceMsg('E2'))
		await byCount.capture(viewOnceMsg('E3'))
		expect(byCount.size).toBe(2)
		expect(byCount.get('E1')).toBeUndefined()
		expect(byCount.get('E3')).toBeDefined()

		const byBytes = new ViewOnceCache(
			ViewOnceCache.withDefaults({ maxBytes: 10, maxEntryBytes: 10 }),
			async () => Buffer.alloc(6)
		)
		await byBytes.capture(viewOnceMsg('B1'))
		await byBytes.capture(viewOnceMsg('B2'))
		expect(byBytes.size).toBe(1)
		expect(byBytes.bytes).toBe(6)

		const oversized = new ViewOnceCache(
			ViewOnceCache.withDefaults({ maxEntryBytes: 4 }),
			async () => Buffer.alloc(8)
		)
		expect(await oversized.capture(viewOnceMsg('BIG'))).toBeUndefined()
	})
})

const statusKey = (id: string, participant: string): WAMessageKey => ({
	remoteJid: STATUS_BROADCAST_JID,
	id,
	fromMe: false,
	participant
})

describe('status helpers', () => {
	it('groups seen receipts by poster with participant set', () => {
		const targets = buildStatusReceiptTargets([
			statusKey('S1', '923001111111@s.whatsapp.net'),
			statusKey('S2', '923001111111@s.whatsapp.net'),
			statusKey('S3', '923002222222@s.whatsapp.net'),
			{ remoteJid: '923003333333@s.whatsapp.net', id: 'DM1', fromMe: false },
			{ ...statusKey('OWN', '923009999999@s.whatsapp.net'), fromMe: true }
		])
		expect(targets).toEqual([
			{ jid: STATUS_BROADCAST_JID, participant: '923001111111@s.whatsapp.net', messageIds: ['S1', 'S2'] },
			{ jid: STATUS_BROADCAST_JID, participant: '923002222222@s.whatsapp.net', messageIds: ['S3'] }
		])
	})

	it('builds reaction content and resolves the poster', () => {
		const key = statusKey('S9', '923001111111@s.whatsapp.net')
		expect(buildStatusReaction(key, '❤️')).toEqual({ react: { text: '❤️', key } })
		expect(statusPosterJid(key)).toBe('923001111111@s.whatsapp.net')
		expect(() => buildStatusReaction({ remoteJid: 'x@s.whatsapp.net', id: 'D1' }, '❤️')).toThrow()
	})

	it('recognizes incoming status messages only', () => {
		expect(isStatusMessage({ key: statusKey('S1', '923001111111@s.whatsapp.net') } as WAMessage)).toBe(true)
		expect(
			isStatusMessage({ key: { ...statusKey('S2', '923001111111@s.whatsapp.net'), fromMe: true } } as WAMessage)
		).toBe(false)
	})
})

describe('top-level <status> stanza', () => {
	const stanza = {
		tag: 'status',
		attrs: {
			id: '3EB0STATUS1',
			from: 'status@broadcast',
			participant: '123456789012345@lid',
			participant_pn: '923001111111@s.whatsapp.net',
			t: '1765800000',
			notify: 'Qadeer',
			type: 'text'
		},
		content: []
	}

	it('builds a status@broadcast message with LID participant and PN alt', () => {
		const msg = statusMessageFromStanza(stanza, { id: '923009999999@s.whatsapp.net' })
		expect(msg?.key).toEqual({
			remoteJid: STATUS_BROADCAST_JID,
			id: '3EB0STATUS1',
			fromMe: false,
			participant: '123456789012345@lid',
			participantAlt: '923001111111@s.whatsapp.net'
		})
		expect(msg?.messageTimestamp).toBe(1765800000)
		expect(isStatusMessage(msg!)).toBe(true)
	})

	it('addresses seen receipts and reactions to the PN, not the LID', () => {
		const msg = statusMessageFromStanza(stanza)!
		expect(buildStatusReceiptTargets([msg.key])).toEqual([
			{ jid: STATUS_BROADCAST_JID, participant: '923001111111@s.whatsapp.net', messageIds: ['3EB0STATUS1'] }
		])
		expect(statusPosterJid(msg.key)).toBe('923001111111@s.whatsapp.net')
	})

	it('acks with class=status so the server stops holding statuses back', () => {
		expect(buildAckStanza(stanza)).toEqual({
			tag: 'ack',
			attrs: {
				id: '3EB0STATUS1',
				to: 'status@broadcast',
				class: 'status',
				participant: '123456789012345@lid',
				type: 'text'
			}
		})
	})

	it('marks own status fromMe and drops stanzas without id/poster', () => {
		const own = statusMessageFromStanza(stanza, { id: '923001111111@s.whatsapp.net' })
		expect(own?.key.fromMe).toBe(true)
		expect(statusMessageFromStanza({ tag: 'status', attrs: { from: 'status@broadcast' } })).toBeUndefined()
	})
})
