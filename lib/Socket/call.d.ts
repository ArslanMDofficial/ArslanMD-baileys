import type { CallEngine, CallEngineOptions, CallSocketDeps } from '../Types/Call.js';
import { type BinaryNode } from '../WABinary/index.js';
/** 11-byte `<privacy>` blob sent in the offer (public protocol reference). */
export declare const CALL_PRIVACY_BLOB: Buffer;
/** 7-byte `<capability ver="1">` bitfield (public protocol reference). */
export declare const buildCapabilityBlob: (_video: boolean) => Buffer;
/** Fixed DTLS fingerprint of WhatsApp relays (public protocol reference). */
export declare const RELAY_DTLS_FINGERPRINT: string;
/** @deprecated alias kept for compatibility */
export declare const RELAY_DTLS_FINGERPRINT_PLACEHOLDER: string;
/** 60 ms Opus silence/DTX frame sent before accept and while muted. */
export declare const OPUS_SILENCE_FRAME: Buffer;
/**
 * The receiver routes an audio payload to its stock-Opus decoder only when
 * the TOC byte's top two bits are 11 (Opus config >= 24, superwideband /
 * fullband CELT). Anything else is parsed as an MLow TOC: the old encoder
 * settings (16 kHz, voip) produced TOC 0xbb, which MLow reads as an
 * inactive comfort-noise frame, so the callee heard silence. Encoding at
 * 48 kHz with the low-delay application pins config 31 (TOC 0xfb) across
 * silence, speech and music. 60 ms frames (TOC 0xfb) are the proven
 * audible shape live; 20 ms frames (TOC 0xf8, the silence-frame TOC)
 * were sent and counted but heard as silence, so the encoder stays on
 * 60 ms at 64 kbit/s constrained VBR behind only a gentle high-pass
 * (single-pass loudnorm pumping was the distortion suspect and stays
 * removed). Verified locally: TOC stays 0xfb on tone, chirp, noise,
 * speech-like, silence and mixed content.
 */
export declare const buildCallAudioEncodeArgs: (mediaPath: string) => string[];
/** True when the payload's TOC routes to the receiver's standard-Opus decoder. */
export declare const isStandardOpusToc: (packet: Buffer) => boolean;
/** Packet duration in ms from the Opus TOC (RFC 6716 table 2 + frame count). */
export declare const opusPacketDurationMs: (packet: Buffer) => number;
/** Device-qualified LID, always with an explicit device (`<user>:<dev>@lid`, `:0` included). */
export declare const deviceQualifiedLid: (lidOrId: string, fallbackDevice?: number) => string;
export declare const normalizeCalleeJid: (phoneOrJid: string) => string;
export type SrtpSessionKeys = {
    masterKey: Buffer;
    masterSalt: Buffer;
    cipherKey: Buffer;
    authKey: Buffer;
    sessionSalt: Buffer;
};
/**
 * Derive WARP session keys for one sender.
 * HKDF-SHA256(IKM=callKey, salt=zeros(32), info=sender device-qualified LID, L=46)
 * gives masterKey(16) || masterSalt(14) || 16 spare bytes, then the RFC 3711
 * AES-CM PRF with labels 0x00/0x01/0x02 gives cipher/auth/salt session keys.
 */
export declare const deriveSrtpKeys: (callKey: Buffer, senderDeviceLid: string) => SrtpSessionKeys;
/**
 * SSRC for a stream slot.
 * HKDF-SHA256(IKM=callId (UTF-8 bytes of the hex string), salt=slot as
 * little-endian u32, info=device-qualified LID, L=4), read as LE u32.
 * Slot 0 is the uplink audio stream.
 */
export declare const deriveSsrc: (callId: string, slot: number, deviceLid: string) => number;
export type RtpPacketParams = {
    ssrc: number;
    seq: number;
    timestamp: number;
    payloadType: number;
    marker?: boolean;
    payload: Buffer;
    roc?: number;
    /** Include the empty 0xDEBE one-byte-header extension (`de be 00 00`). Default true. */
    extension?: boolean;
};
/** Build + protect one RTP packet: AES-128-CTR payload, 4-byte HMAC-SHA1 tag. */
export declare const protectRtpPacket: (params: RtpPacketParams, keys: SrtpSessionKeys) => Buffer;
/** Minimal RTCP SDES packet (CNAME = our device LID), sent before first RTP. */
export declare const buildRtcpSdes: (ssrc: number, cname: string) => Buffer;
export type RtcpSenderReportStats = {
    ssrc: number;
    packetCount?: number;
    octetCount?: number;
    reportBlocks: Array<{
        ssrc: number;
        fractionLost: number;
        cumulativeLost: number;
        jitter: number;
    }>;
};
/** Parse an RTCP sender report (PT 200) for downlink diagnostics. */
export declare const parseRtcpSenderReport: (buf: Buffer) => RtcpSenderReportStats | undefined;
export declare const STUN_ALLOCATE_REQUEST = 3;
export declare const STUN_ALLOCATE_SUCCESS = 259;
export declare const STUN_BINDING_REQUEST = 1;
export declare const STUN_BINDING_SUCCESS = 257;
export declare const STUN_KEEPALIVE_REQUEST = 2049;
export declare const STUN_KEEPALIVE_SUCCESS = 2050;
export type StunAttribute = {
    type: number;
    value: Buffer;
};
/**
 * Build a STUN message. When `integrityKey` is given, a MESSAGE-INTEGRITY
 * attribute (HMAC-SHA1) is appended last, computed per RFC 5389 section 15.4
 * (length field adjusted to include the integrity attribute itself).
 */
export declare const buildStunMessage: (type: number, transactionId: Buffer, attrs: StunAttribute[], integrityKey?: Buffer) => Buffer;
export type ParsedStun = {
    type: number;
    transactionId: Buffer;
    attrs: StunAttribute[];
};
export declare const parseStunMessage: (buf: Buffer) => ParsedStun | undefined;
/** Verify MESSAGE-INTEGRITY of a received STUN message (best-effort diagnostics). */
export declare const verifyStunIntegrity: (buf: Buffer, key: Buffer) => boolean;
export declare const buildStreamSubscription: (ssrcs: number[]) => Buffer;
/**
 * CONNECTION-ID for allocate: relay <conn_id> when present, else derived
 * from the endpoint IPv4 address/port as an XOR-mapped address
 * (00 01 || BE16(port XOR 0x2112) || BE32(ipv4 XOR 0x2112A442)).
 * The ack port is used, not the connect-port remap.
 */
export declare const deriveConnectionId: (endpoint: RelayEndpoint, relayConnId?: Buffer) => Buffer;
export type AllocateParams = {
    relayToken: Buffer;
    ssrcs: number[];
    connectionId: Buffer;
    integrityKey: Buffer;
    transactionId?: Buffer;
};
export declare const buildStunAllocate: (params: AllocateParams) => Buffer;
export type RelayEndpoint = {
    ip: string;
    port: number;
    relayName?: string;
    relayId?: number;
    tokenId?: string;
    authTokenId?: string;
    isFna?: boolean;
    protocol?: number;
    c2rRtt?: number;
    ipv6: boolean;
    /** Verbatim packed address bytes from <te2>, echoed in relaylatency. */
    rawAddress?: Buffer;
    /** Endpoint-specific relay token selected by token_id. Never logged. */
    token?: Buffer;
    /** Endpoint-specific auth token selected by auth_token_id. Never logged. */
    authToken?: Buffer;
};
export type RelayInfo = {
    participant?: string;
    token?: Buffer;
    authToken?: Buffer;
    /** Relay key as text: STUN HMAC key (pre-decode ASCII). Never logged. */
    keyText?: string;
    /** Decoded relay key bytes; ICE pwd is base64 of these. Never logged. */
    keyBytes?: Buffer;
    hbhKey?: Buffer;
    connId?: Buffer;
    endpoints: RelayEndpoint[];
    relayNames: string[];
    tokenCount: number;
    authTokenCount: number;
};
/**
 * Sanitized one-line structure of a binary node tree for diagnostics:
 * tag names, attribute NAMES and content lengths only. Attribute values and
 * content bytes are never included (relay tokens/keys must not reach logs).
 */
export declare const describeBinaryNodeSanitized: (node: BinaryNode | undefined, maxNodes?: number) => string;
export declare const parseRelayEndpoint: (content: Buffer, attrs?: Record<string, string>) => RelayEndpoint | undefined;
/** Parse the `<relay>` node from an offer ack (or a later transport stanza). */
export declare const parseRelayInfo: (root: BinaryNode | undefined) => RelayInfo | undefined;
export type OfferDestination = {
    jid: string;
    type: 'msg' | 'pkmsg';
    ciphertext: Uint8Array;
};
export type BuildOfferParams = {
    msgId: string;
    calleeJid: string;
    callId: string;
    callCreator: string;
    video: boolean;
    destinations: OfferDestination[];
    deviceIdentity?: Uint8Array;
};
/**
 * Build the outgoing call offer stanza. Child order is significant and is
 * exactly: privacy, audio(8000), audio(16000), [video], net, capability,
 * destination, encopt, [device-identity].
 */
export declare const buildCallOfferNode: (params: BuildOfferParams) => BinaryNode;
/** Incremental Ogg page parser yielding complete packets. */
export declare class OggPacketParser {
    private buffer;
    private partial;
    push(chunk: Buffer): Buffer[];
}
/** Parse a complete Ogg/Opus buffer into raw Opus packets (headers stripped). */
export declare const parseOggOpusPackets: (buf: Buffer) => Buffer[];
export declare const splitAnnexBNals: (buf: Buffer) => Buffer[];
/** Incremental Annex-B splitter: emits NAL units as complete ones arrive. */
export declare class AnnexBParser {
    private buffer;
    push(chunk: Buffer): Buffer[];
    flush(): Buffer[];
    private findLastStartCode;
}
export type H264RtpPayload = {
    payload: Buffer;
    marker: boolean;
};
/**
 * Packetize one access unit (list of NALs) into RTP payloads:
 * SPS+PPS are aggregated into one STAP-A, small NALs go single-NAL,
 * large NALs are fragmented as FU-A. Marker is set on the last packet.
 * AUD/SEI NALs are dropped.
 */
export declare const packetizeH264AccessUnit: (nals: Buffer[], maxPayload?: number) => H264RtpPayload[];
/** Resolution may be '720p' | 720 | { width, height } | { height } | undefined. */
export declare const parseResolutionHeight: (resolution: unknown) => number | undefined;
/**
 * Create the outgoing call engine bound to one socket.
 *
 * ```ts
 * const calls = makeCallEngine(sock, { ffmpegPath: 'ffmpeg' })
 * const handle = await calls.call('923001234567', '/path/to/song.mp3')
 * handle.on('connected', () => console.log('connected'))
 * handle.on('ended', reason => console.log('ended', reason))
 * await handle.hangup()
 * ```
 */
export declare const makeCallEngine: (sock: CallSocketDeps, opts?: CallEngineOptions) => CallEngine;
//# sourceMappingURL=call.d.ts.map