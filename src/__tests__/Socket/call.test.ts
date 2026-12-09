import { EventEmitter } from 'events'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { proto } from '../../../WAProto/index.js'
import {
	buildCallAudioEncodeArgs,
	buildCallOfferNode,
	buildRtcpSdes,
	buildStreamSubscription,
	deriveConnectionId,
	describeBinaryNodeSanitized,
	buildStunAllocate,
	deriveSsrc,
	deriveSrtpKeys,
	deviceQualifiedLid,
	isStandardOpusToc,
	makeCallEngine,
	normalizeCalleeJid,
	opusPacketDurationMs,
	packetizeH264AccessUnit,
	parseOggOpusPackets,
	parseRelayEndpoint,
	parseRelayInfo,
	parseResolutionHeight,
	parseRtcpSenderReport,
	parseStunMessage,
	protectRtpPacket,
	splitAnnexBNals,
	verifyStunIntegrity
} from '../../Socket/call'
import type { CallSocketDeps } from '../../Types/Call'
import { unpadRandomMax16 } from '../../Utils/generics'
import type { BinaryNode } from '../../WABinary'

const LID = '123456789:0@lid'
const CALL_ID = '0123456789ABCDEF0123456789ABCDEF'

describe('call engine crypto (known-answer)', () => {
	it('derives WARP master + session keys via HKDF-SHA256 and RFC3711 PRF labels', () => {
		const callKey = Buffer.from(Array.from({ length: 32 }, (_, i) => i))
		const keys = deriveSrtpKeys(callKey, LID)
		expect(keys.masterKey.toString('hex')).toBe('df14a3a0581ee2b5895268a205aef994')
		expect(keys.masterSalt.toString('hex')).toBe('d4d59c0c6886f19a66b33572fb49')
		expect(keys.cipherKey.toString('hex')).toBe('f9c072229f15c870035530b2880bebea')
		expect(keys.authKey.toString('hex')).toBe('fa049f7279f4e7b756b00e16d0959736f9db8947')
		expect(keys.sessionSalt.toString('hex')).toBe('1d62baade5cef0ebd38e94f9a2ca')
	})

	it('protects an RTP packet with AES-128-CTR payload and 4-byte WARP tag', () => {
		const callKey = Buffer.from(Array.from({ length: 32 }, (_, i) => i))
		const keys = deriveSrtpKeys(callKey, LID)
		const packet = protectRtpPacket(
			{
				ssrc: 0x11223344,
				seq: 1,
				timestamp: 2880,
				payloadType: 120,
				payload: Buffer.from([0xf8, 0xff, 0xfe]),
				roc: 0
			},
			keys
		)
		expect(packet.toString('hex')).toBe('9078000100000b4011223344debe0000b6eef1f176a6ad')
	})

	it('derives SSRCs per slot from callId + device LID', () => {
		expect(deriveSsrc(CALL_ID, 0, LID)).toBe(75737361)
		expect(deriveSsrc(CALL_ID, 1, LID)).toBe(3437615735)
		expect(deriveSsrc(CALL_ID, 0, LID)).not.toBe(deriveSsrc(CALL_ID, 0, '123456789:1@lid'))
	})
})

describe('call audio encoding (standard-Opus TOC routing)', () => {
	it('encodes at 48 kHz low-delay so the TOC routes to the stock Opus decoder', () => {
		const args = buildCallAudioEncodeArgs('/tmp/media.mp3')
		// 16 kHz voip produced TOC 0xbb, which the receiver parses as an
		// inactive MLow frame (silence). 48 kHz low-delay pins TOC 0xfb.
		expect(args).toContain('48000')
		expect(args).toContain('lowdelay')
		expect(args).toContain('constrained')
		expect(args).not.toContain('16000')
		expect(args).not.toContain('voip')
		// 60 ms frames (TOC 0xfb) are the proven audible shape; 20 ms
		// frames (TOC 0xf8) were heard as silence live. Loudnorm stays out.
		expect(args).toContain('64k')
		expect(args).not.toContain('24k')
		const afIdx = args.indexOf('-af')
		expect(args[afIdx + 1]).toContain('highpass')
		expect(args[afIdx + 1]).not.toContain('loudnorm')
		const frameIdx = args.indexOf('-frame_duration')
		expect(args[frameIdx + 1]).toBe('60')
	})

	it('classifies TOC bytes by the receiver routing rule', () => {
		expect(isStandardOpusToc(Buffer.from([0xfb, 0x83]))).toBe(true) // config 31 code 3
		expect(isStandardOpusToc(Buffer.from([0xdb, 0x83]))).toBe(true) // config 27 code 3
		expect(isStandardOpusToc(Buffer.from([0xf8, 0xff, 0xfe]))).toBe(true) // silence frame
		expect(isStandardOpusToc(Buffer.from([0xbb, 0x83]))).toBe(false) // old wideband TOC -> MLow silence
		expect(isStandardOpusToc(Buffer.from([0x50, 0x01]))).toBe(false) // MLow speech TOC
		expect(isStandardOpusToc(Buffer.alloc(0))).toBe(false)
	})

	it('reads 60 ms packet duration from config 31 code 3 with 3 frames', () => {
		expect(opusPacketDurationMs(Buffer.from([0xfb, 0x83]))).toBe(60)
		expect(opusPacketDurationMs(Buffer.from([0xbb, 0x83]))).toBe(60)
		expect(opusPacketDurationMs(Buffer.from([0xf8, 0xff, 0xfe]))).toBe(20)
		expect(opusPacketDurationMs(Buffer.alloc(0))).toBe(0)
	})
})

describe('call STUN', () => {
	it('builds an allocate request with relay-token, stream-subscription, connection-id and MI last', () => {
		const ssrcs = Array.from({ length: 9 }, (_, slot) => deriveSsrc(CALL_ID, slot, LID))
		const msg = buildStunAllocate({
			relayToken: Buffer.from('relay-token-123'),
			ssrcs,
			connectionId: Buffer.from('deadbeef', 'hex'),
			integrityKey: Buffer.from('relay-key-text'),
			transactionId: Buffer.from(Array.from({ length: 12 }, (_, i) => i))
		})
		expect(msg.readUInt16BE(0)).toBe(0x0003)
		expect(msg.readUInt32BE(4)).toBe(0x2112a442)
		const parsed = parseStunMessage(msg)
		expect(parsed?.attrs.map(a => a.type)).toEqual([0x4000, 0x4024, 0x0016, 0x0008])
		expect(parsed?.attrs[0]?.value.toString()).toBe('relay-token-123')
		expect(parsed?.attrs[1]?.value.length).toBeGreaterThan(80) // nested protobuf entries, ~96 bytes typical
		expect(parsed?.attrs[2]?.value.toString('hex')).toBe('deadbeef')
		expect(verifyStunIntegrity(msg, Buffer.from('relay-key-text'))).toBe(true)
		expect(verifyStunIntegrity(msg, Buffer.from('wrong-key'))).toBe(false)
		const tampered = Buffer.from(msg)
		tampered[24] = (tampered[24] ?? 0) ^ 0xff
		expect(verifyStunIntegrity(tampered, Buffer.from('relay-key-text'))).toBe(false)
	})

	it('encodes 9 SSRC slots in the stream subscription (nested protobuf)', () => {
		const sub = buildStreamSubscription([1, 2, 3])
		// (0,0): 0a 02 18 01 ; (0,1): 0a 04 10 01 18 02 ; (0,2): 0a 04 10 02 18 03
		expect(sub.subarray(0, 4).toString('hex')).toBe('0a021801')
		expect(sub.subarray(4, 10).toString('hex')).toBe('0a0410011802')
		expect(sub.subarray(10, 16).toString('hex')).toBe('0a0410021803')
		// (1,0) entry follows with participant field
		expect(sub[16]).toBe(0x0a)
		expect(sub[18]).toBe(0x08)
	})

	it('derives CONNECTION-ID as XOR-mapped endpoint address', () => {
		const endpoint = parseRelayEndpoint(Buffer.from([192, 0, 2, 10, 0x0d, 0x98]))!
		expect(endpoint.port).toBe(3480)
		expect(deriveConnectionId(endpoint).toString('hex')).toBe('00012c8ae112a648')
		const explicit = Buffer.from('0102030405060708', 'hex')
		expect(deriveConnectionId(endpoint, explicit)).toEqual(explicit)
	})
})

describe('call offer stanza', () => {
	it('uses the exact child order for an audio offer', () => {
		const node = buildCallOfferNode({
			msgId: 'MSG1',
			calleeJid: '923001234567@s.whatsapp.net',
			callId: CALL_ID,
			callCreator: LID,
			video: false,
			destinations: [{ jid: '923001234567:0@s.whatsapp.net', type: 'msg', ciphertext: Buffer.from([1, 2, 3]) }]
		})
		expect(node.tag).toBe('call')
		expect(node.attrs).toEqual({ to: '923001234567@s.whatsapp.net', id: 'MSG1' })
		const offer = (node.content as BinaryNode[])[0]!
		expect(offer.attrs).toEqual({ 'call-id': CALL_ID, 'call-creator': LID })
		const children = offer.content as BinaryNode[]
		expect(children.map(c => c.tag)).toEqual([
			'privacy',
			'audio',
			'audio',
			'net',
			'capability',
			'destination',
			'encopt'
		])
		expect((children[0]?.content as Buffer).length).toBe(11)
		expect(children[1]?.attrs).toEqual({ enc: 'opus', rate: '8000' })
		expect(children[2]?.attrs).toEqual({ enc: 'opus', rate: '16000' })
		expect(children[3]?.attrs).toEqual({ medium: '3' })
		expect(children[4]?.attrs).toEqual({ ver: '1' })
		expect((children[4]?.content as Buffer).length).toBe(7)
		const to = (children[5]?.content as BinaryNode[])[0]!
		expect(to.attrs).toEqual({ jid: '923001234567:0@s.whatsapp.net' })
		const enc = (to.content as BinaryNode[])[0]!
		expect(enc.attrs).toEqual({ v: '2', type: 'msg', count: '0' })
		expect(children[6]?.attrs).toEqual({ keygen: '2' })
	})

	it('adds video after audio and device-identity last for pkmsg', () => {
		const node = buildCallOfferNode({
			msgId: 'MSG2',
			calleeJid: '923001234567@s.whatsapp.net',
			callId: CALL_ID,
			callCreator: LID,
			video: true,
			destinations: [{ jid: '923001234567:0@s.whatsapp.net', type: 'pkmsg', ciphertext: Buffer.from([9]) }],
			deviceIdentity: Buffer.from([7, 7, 7])
		})
		const children = ((node.content as BinaryNode[])[0]?.content as BinaryNode[]) || []
		expect(children.map(c => c.tag)).toEqual([
			'privacy',
			'audio',
			'audio',
			'video',
			'net',
			'capability',
			'destination',
			'encopt',
			'device-identity'
		])
	})
})

describe('relay ack parsing', () => {
	const relayAck: BinaryNode = {
		tag: 'ack',
		attrs: { id: 'MSG1' },
		content: [
			{
				tag: 'relay',
				attrs: {},
				content: [
					{ tag: 'participant', attrs: { jid: '923001234567:0@s.whatsapp.net' } },
					{ tag: 'token', attrs: { token_id: '7' }, content: Buffer.from('tok-bytes') },
					{ tag: 'auth_token', attrs: { auth_token_id: '8' }, content: Buffer.from('auth-bytes') },
					{ tag: 'key', attrs: {}, content: Buffer.from('relay-key-text-value') },
					{ tag: 'hbh_key', attrs: {}, content: Buffer.from('hbh') },
					{
						tag: 'te2',
						attrs: { relay_name: 'relay-a', token_id: '7', auth_token_id: '8' },
						content: Buffer.from([203, 0, 113, 10, 0x0d, 0x98]) // 203.0.113.10:3480
					},
					{
						tag: 'te',
						attrs: { relay_name: 'relay-b' },
						content: Buffer.concat([
							Buffer.from('20010db8000000000000000000000001', 'hex'),
							Buffer.from([0x13, 0x88]) // port 5000
						])
					}
				]
			}
		]
	}

	it('parses participant, tokens, key and te/te2 endpoints', () => {
		const relay = parseRelayInfo(relayAck)
		expect(relay?.participant).toBe('923001234567:0@s.whatsapp.net')
		expect(relay?.token?.toString()).toBe('tok-bytes')
		expect(relay?.authToken?.toString()).toBe('auth-bytes')
		expect(relay?.keyText).toBe('relay-key-text-value')
		expect(relay?.hbhKey?.toString()).toBe('hbh')
		expect(relay?.endpoints).toHaveLength(2)
		expect(relay?.endpoints[0]).toMatchObject({ ip: '203.0.113.10', port: 3480, relayName: 'relay-a', ipv6: false })
		expect(relay?.endpoints[1]).toMatchObject({ port: 5000, relayName: 'relay-b', ipv6: true })
		expect(relay?.endpoints[1]?.ip).toContain('2001:db8')
		expect(relay?.relayNames).toEqual(['relay-a', 'relay-b'])
		expect(relay?.tokenCount).toBe(1)
		expect(relay?.authTokenCount).toBe(1)
		expect(relay?.endpoints[0]?.token?.toString()).toBe('tok-bytes')
		expect(relay?.endpoints[0]?.authToken?.toString()).toBe('auth-bytes')
	})


	it('parses a live-shaped ack with tokens but no auth_token table', () => {
		// Observed live 2026-12-08: 10 endpoints, 3 tokens, 0 auth tokens.
		const ack: BinaryNode = {
			tag: 'ack',
			attrs: { class: 'call', type: 'offer' },
			content: [
				{
					tag: 'relay',
					attrs: { uuid: 'u', self_pid: '0', peer_pid: '1' },
					content: [
						{ tag: 'key', attrs: {}, content: Buffer.from('a2V5LWJ5dGVzLTE2Ynl0ZXMh').toString('utf8') },
						{ tag: 'token', attrs: { id: '0' }, content: Buffer.from([1, 2, 3]) },
						{ tag: 'token', attrs: { id: '1' }, content: Buffer.from([4, 5, 6]) },
						{
							tag: 'te2',
							attrs: { relay_name: 'lga3c02', relay_id: '0', token_id: '1', auth_token_id: '0', is_fna: '1' },
							content: Buffer.from([203, 0, 113, 10, 0x0d, 0x96])
						},
						{
							tag: 'te2',
							attrs: { relay_name: 'bos5c01', relay_id: '1', token_id: '0', auth_token_id: '0' },
							content: Buffer.from([203, 0, 113, 11, 0x0d, 0x96])
						}
					]
				},
				{ tag: 'user', attrs: {} },
				{ tag: 'rte', attrs: {} }
			]
		}
		const relay = parseRelayInfo(ack)
		expect(relay?.tokenCount).toBe(2)
		expect(relay?.authTokenCount).toBe(0)
		expect(relay?.authToken).toBeUndefined()
		expect(relay?.endpoints).toHaveLength(2)
		expect(relay?.endpoints[0]).toMatchObject({ isFna: true, authTokenId: '0', relayId: 0 })
		expect(relay?.endpoints[0]?.token).toEqual(Buffer.from([4, 5, 6]))
		expect(relay?.keyText).toBe('a2V5LWJ5dGVzLTE2Ynl0ZXMh')
		expect(relay?.keyBytes?.toString()).toBe('key-bytes-16bytes!')
	})

	it('finds nested/base64 auth material and sanitizes structure logs', () => {
		const secret = Buffer.from('super-secret-auth').toString('base64')
		const ack: BinaryNode = {
			tag: 'ack',
			attrs: { class: 'call' },
			content: [
				{
					tag: 'relay',
					attrs: {},
					content: [
						{ tag: 'key', attrs: {}, content: 'a2V5' },
						{
							tag: 'tokens',
							attrs: {},
							content: [{ tag: 'auth_token', attrs: { id: '2' }, content: secret }]
						},
						{
							tag: 'te2',
							attrs: { relay_name: 'r1', token_id: '0', auth_token_id: '2' },
							content: Buffer.from([203, 0, 113, 12, 0x0d, 0x96])
						}
					]
				}
			]
		}
		const relay = parseRelayInfo(ack)
		expect(relay?.authTokenCount).toBe(1)
		expect(relay?.endpoints[0]?.authToken?.toString()).toBe('super-secret-auth')
		const structure = describeBinaryNodeSanitized(ack)
		expect(structure).toContain('auth_token[id]')
		expect(structure).toContain('te2[relay_name,token_id,auth_token_id]{6}')
		expect(structure).not.toContain(secret)
		expect(structure).not.toContain('super-secret')
	})

	it('rejects malformed endpoint blobs', () => {
		expect(parseRelayEndpoint(Buffer.from([1, 2, 3]))).toBeUndefined()
		expect(parseRelayInfo({ tag: 'ack', attrs: {} })).toBeUndefined()
	})
})

describe('media helpers', () => {
	it('parses Ogg/Opus pages into raw packets, stripping headers', () => {
		const page = (packets: Buffer[], seq: number): Buffer => {
			const segments: number[] = []
			const bodies: Buffer[] = []
			for (const packet of packets) {
				let remaining = packet.length
				while (remaining >= 255) {
					segments.push(255)
					remaining -= 255
				}
				segments.push(remaining)
				bodies.push(packet)
			}
			const header = Buffer.alloc(27 + segments.length)
			header.write('OggS', 0, 'latin1')
			header[5] = seq === 0 ? 2 : 0
			header.writeUInt32LE(42, 14) // serial
			header.writeUInt32LE(seq, 18)
			header[26] = segments.length
			segments.forEach((len, i) => (header[27 + i] = len))
			return Buffer.concat([header, ...bodies])
		}
		const opusHead = Buffer.concat([Buffer.from('OpusHead', 'latin1'), Buffer.alloc(11)])
		const frame1 = Buffer.from([0xf8, 0xff, 0xfe])
		const frame2 = Buffer.alloc(300, 0xab) // spans a 255 segment boundary
		const ogg = Buffer.concat([page([opusHead], 0), page([frame1, frame2], 1)])
		const packets = parseOggOpusPackets(ogg)
		expect(packets).toHaveLength(2)
		expect(packets[0]).toEqual(frame1)
		expect(packets[1]).toEqual(frame2)
	})

	it('packetizes H.264 access units: STAP-A for SPS+PPS, FU-A for large slices', () => {
		const sps = Buffer.from([0x67, 0x42, 0x00, 0x1e, 1, 2, 3])
		const pps = Buffer.from([0x68, 0xce, 0x38, 0x80])
		const smallSlice = Buffer.from([0x41, 0x9a, 0x22])
		const largeSlice = Buffer.concat([Buffer.from([0x65]), Buffer.alloc(3000, 0x55)])
		const payloads = packetizeH264AccessUnit([sps, pps, smallSlice, largeSlice], 1200)
		// STAP-A + single NAL + 3 FU-A fragments (3000 bytes / 1198)
		expect(payloads).toHaveLength(5)
		expect(payloads[0]?.payload[0]! & 0x1f).toBe(24) // STAP-A
		expect(payloads[0]?.payload.readUInt16BE(1)).toBe(sps.length)
		expect(payloads[1]?.payload).toEqual(smallSlice)
		const fu = payloads.slice(2)
		expect(fu[0]?.payload[0]! & 0x1f).toBe(28) // FU-A
		expect(fu[0]?.payload[1]! & 0x80).toBe(0x80) // start bit
		expect(fu[0]?.payload[1]! & 0x1f).toBe(5) // IDR type preserved
		expect(fu[2]?.payload[1]! & 0x40).toBe(0x40) // end bit
		expect(payloads.every(p => p.payload.length <= 1200)).toBe(true)
		expect(payloads.map(p => p.marker)).toEqual([false, false, false, false, true])
		// FU-A reassembly round-trips the original NAL body
		const reassembled = Buffer.concat(fu.map(p => p.payload.subarray(2)))
		expect(reassembled).toEqual(largeSlice.subarray(1))
	})

	it('splits Annex-B streams and drops AUD/SEI in packetization', () => {
		const stream = Buffer.concat([
			Buffer.from([0, 0, 0, 1, 0x09, 0xf0]),
			Buffer.from([0, 0, 1, 0x67, 1, 2]),
			Buffer.from([0, 0, 0, 1, 0x68, 3]),
			Buffer.from([0, 0, 1, 0x65, 4, 5, 6])
		])
		const nals = splitAnnexBNals(stream)
		expect(nals.map(n => n[0]! & 0x1f)).toEqual([9, 7, 8, 5])
		const payloads = packetizeH264AccessUnit(nals)
		expect(payloads).toHaveLength(2) // STAP-A + IDR
	})

	it('builds RTCP SDES and parses sender reports', () => {
		const sdes = buildRtcpSdes(0x11223344, LID)
		expect(sdes[0]).toBe(0x81)
		expect(sdes[1]).toBe(202)
		expect(sdes.readUInt32BE(4)).toBe(0x11223344)
		expect(sdes.length % 4).toBe(0)

		const sr = Buffer.alloc(28 + 24)
		sr[0] = 0x81
		sr[1] = 200
		sr.writeUInt16BE(sr.length / 4 - 1, 2)
		sr.writeUInt32BE(0xaabbccdd, 4)
		sr.writeUInt32BE(1234, 20)
		sr.writeUInt32BE(56789, 24)
		sr.writeUInt32BE(0x11223344, 28)
		sr[32] = 10 // fraction lost
		sr.writeUInt32BE(42, 40) // jitter at block offset +12
		const stats = parseRtcpSenderReport(sr)
		expect(stats?.ssrc).toBe(0xaabbccdd)
		expect(stats?.packetCount).toBe(1234)
		expect(stats?.reportBlocks[0]).toMatchObject({ ssrc: 0x11223344, fractionLost: 10, jitter: 42 })
	})

	it('normalizes callees, LIDs and resolutions', () => {
		expect(normalizeCalleeJid('+92 300 1234567')).toBe('923001234567@s.whatsapp.net')
		expect(normalizeCalleeJid('123@lid')).toBe('123@lid')
		expect(deviceQualifiedLid('123456789@lid')).toBe('123456789:0@lid')
		expect(deviceQualifiedLid('123456789:4@lid')).toBe('123456789:4@lid')
		expect(parseResolutionHeight('720p')).toBe(720)
		expect(parseResolutionHeight(480)).toBe(480)
		expect(parseResolutionHeight({ width: 1280, height: 720 })).toBe(720)
		expect(parseResolutionHeight(undefined)).toBeUndefined()
	})
})

describe('call engine with a mock socket', () => {
	const makeMockSock = () => {
		const ws = new EventEmitter()
		const sentNodes: BinaryNode[] = []
		const queriedNodes: BinaryNode[] = []
		const encrypted: Array<{ jid: string; data: Uint8Array }> = []
		const sock: CallSocketDeps = {
			sendNode: async node => {
				sentNodes.push(node)
			},
			query: async (node): Promise<BinaryNode> => {
				queriedNodes.push(node)
				const child = (node.content as BinaryNode[])[0]
				if (child?.tag === 'offer') {
					return {
						tag: 'ack',
						attrs: { id: node.attrs.id ?? '' },
						content: [
							{
								tag: 'relay',
								attrs: {},
								content: [
									{ tag: 'token', attrs: {}, content: Buffer.from('tok') },
									{ tag: 'auth_token', attrs: {}, content: Buffer.from('auth') },
									{ tag: 'key', attrs: {}, content: Buffer.from('relay-key-text-value') },
									{
										tag: 'te2',
										attrs: { relay_name: 'relay-a' },
										content: Buffer.from([203, 0, 113, 10, 0x0d, 0x98])
									}
								]
							}
						]
					}
				}
				return { tag: 'ack', attrs: { id: node.attrs.id ?? '' } }
			},
			ws,
			authState: { creds: { me: { id: '923009999999:2@s.whatsapp.net', lid: '123456789@lid' } } },
			signalRepository: {
				encryptMessage: async ({ jid, data }) => {
					encrypted.push({ jid, data })
					return { type: 'msg' as const, ciphertext: Buffer.from(`cipher-${jid}`) }
				}
			},
			assertSessions: async () => true,
			getUSyncDevices: async () => [
				{ jid: '923001234567:0@s.whatsapp.net', user: '923001234567', device: 0 },
				{ jid: '923001234567:3@s.whatsapp.net', user: '923001234567', device: 3 }
			],
			logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined }
		}
		return { sock, ws, sentNodes, queriedNodes, encrypted }
	}

	const mediaFile = () => {
		const dir = mkdtempSync(join(tmpdir(), 'arslan-call-test-'))
		const path = join(dir, 'media.bin')
		writeFileSync(path, Buffer.from('not real media'))
		return path
	}

	it('sends an offer with a Signal-encrypted 32-byte call key per device', async () => {
		const { sock, queriedNodes, encrypted } = makeMockSock()
		const engine = makeCallEngine(sock, { disableTransport: true, ffprobePath: '/nonexistent/ffprobe' })
		const handle = await engine.call('923001234567', mediaFile())
		expect(handle.callId).toMatch(/^[0-9A-F]{32}$/)
		expect(encrypted.map(e => e.jid)).toEqual(['923001234567:0@s.whatsapp.net', '923001234567:3@s.whatsapp.net'])
		for (const { data } of encrypted) {
			const decoded = proto.Message.decode(unpadRandomMax16(data))
			expect(decoded.call?.callKey?.length).toBe(32)
		}
		const offerNode = queriedNodes.find(n => (n.content as BinaryNode[])[0]?.tag === 'offer')
		expect(offerNode?.attrs.to).toBe('923001234567@s.whatsapp.net')
		const offer = (offerNode?.content as BinaryNode[])[0]!
		expect(offer.attrs['call-id']).toBe(handle.callId)
		expect(offer.attrs['call-creator']).toBe('123456789:2@lid')
		await handle.hangup()
		const terminate = queriedNodes.find(n => (n.content as BinaryNode[])[0]?.tag === 'terminate')
		expect(terminate).toBeDefined()
		await engine.end()
	})

	it('emits ringing/connected/item/ended and handles silent()', async () => {
		const { sock, ws, sentNodes } = makeMockSock()
		const engine = makeCallEngine(sock, {
			disableTransport: true,
			ffprobePath: '/nonexistent/ffprobe',
			ffmpegPath: '/nonexistent/ffmpeg'
		})
		const handle = await engine.call('923001234567', mediaFile())
		const events: string[] = []
		handle.on('ringing', () => events.push('ringing'))
		handle.on('connected', () => events.push('connected'))
		handle.on('item', item => events.push(`item:${item.index}:${item.kind}`))
		handle.on('ended', reason => events.push(`ended:${reason}`))
		handle.on('error', () => events.push('error'))
		const stanza = (tag: string): BinaryNode => ({
			tag: 'call',
			attrs: { from: '923001234567@s.whatsapp.net' },
			content: [{ tag, attrs: { 'call-id': handle.callId, 'call-creator': '123456789:2@lid' } }]
		})
		ws.emit('CB:call', stanza('preaccept'))
		await new Promise(r => setTimeout(r, 20))
		expect(events).toContain('ringing')
		// relaylatency is only sent once a relay transport is open; with
		// transport disabled it must not be emitted on preaccept alone
		expect(sentNodes.some(n => (n.content as BinaryNode[])[0]?.tag === 'relaylatency')).toBe(false)

		ws.emit('CB:call', stanza('accept'))
		await new Promise(r => setTimeout(r, 20))
		expect(events).toContain('connected')
		expect(events).toContain('item:0:audio')
		const mute = sentNodes.find(n => (n.content as BinaryNode[])[0]?.tag === 'mute_v2')
		expect((mute?.content as BinaryNode[])[0]?.attrs['mute-state']).toBe('0')

		expect(await handle.silent()).toBe(true)
		expect(await handle.silent()).toBe(false)

		ws.emit('CB:call', stanza('terminate'))
		await new Promise(r => setTimeout(r, 20))
		expect(events).toContain('ended:terminated')
		await engine.end()
	})

	it('addresses the offer to the callee bare LID when PN mapping exists', async () => {
		const { sock, queriedNodes, encrypted } = makeMockSock()
		sock.signalRepository.lidMapping = {
			getLIDForPN: async () => '987654321:0@lid'
		}
		sock.getUSyncDevices = async jids => {
			expect(jids).toEqual(['987654321@lid'])
			return [
				{ jid: '987654321@lid', user: '987654321', device: 0 },
				{ jid: '987654321:3@lid', user: '987654321', device: 3 }
			]
		}
		const engine = makeCallEngine(sock, { disableTransport: true, ffprobePath: '/nonexistent/ffprobe' })
		const handle = await engine.call('923001234567', mediaFile())
		const offerNode = queriedNodes.find(n => (n.content as BinaryNode[])[0]?.tag === 'offer')
		expect(offerNode?.attrs.to).toBe('987654321@lid')
		expect(encrypted.map(e => e.jid)).toEqual(['987654321@lid', '987654321:3@lid'])
		await handle.hangup()
		await engine.end()
	})

	it('surfaces an offer ack error instead of silently ending', async () => {
		const { sock } = makeMockSock()
		const originalQuery = sock.query
		sock.query = async node => {
			const child = (node.content as BinaryNode[])[0]
			if (child?.tag === 'offer') {
				return { tag: 'ack', attrs: { id: node.attrs.id ?? '', class: 'call', type: 'offer', error: '401' } }
			}
			return originalQuery(node)
		}
		const engine = makeCallEngine(sock, { disableTransport: true, ffprobePath: '/nonexistent/ffprobe' })
		await expect(engine.call('923001234567', mediaFile())).rejects.toThrow(/offer rejected by server \(ack error=401\)/)
		await engine.end(true)
	})

	it('rejects missing media and enforces maxConcurrentCalls', async () => {
		const { sock } = makeMockSock()
		const engine = makeCallEngine(sock, {
			disableTransport: true,
			ffprobePath: '/nonexistent/ffprobe',
			maxConcurrentCalls: 1
		})
		await expect(engine.call('923001234567', '/nonexistent/media.mp3')).rejects.toThrow(/not found/)
		const handle = await engine.call('923001234567', mediaFile())
		await expect(engine.call('923001234567', mediaFile())).rejects.toThrow(/max concurrent/)
		await engine.hangup(handle.callId)
		await engine.end(true)
	})
})
