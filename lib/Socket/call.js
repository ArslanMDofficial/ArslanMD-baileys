/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 *
 * Original outgoing 1:1 WhatsApp call engine for ArslanMD-Baileys.
 * Written from scratch against the public wire behaviour of the protocol:
 * call offer stanza with a Signal-encrypted call key, relay allocation over
 * a pre-negotiated WebRTC data channel, private STUN inside that channel,
 * and WARP (SRTP-profile) media packets. No third-party call code is used.
 *
 * Honest limitations (also in the README):
 * - WhatsApp's primary wire audio codec is MLow. This engine sends
 *   standard Opus whose TOC top bits are 11 (config 31, fullband CELT),
 *   the documented routing signal for the receiver's stock-Opus decoder.
 *   Wideband Opus (TOC 0xbb) is routed to the MLow decoder and heard as
 *   silence, so the encoder settings below are load-bearing. Audible
 *   playback still needs live validation on a real call.
 * - Offer/transport constants (privacy blob, capability bitfield, relay
 *   DTLS fingerprint) are taken from public protocol documentation and
 *   still need live validation on a real call.
 */
import { Boom } from '@hapi/boom';
import { spawn } from 'child_process';
import { createCipheriv, createHmac, hkdfSync, randomBytes } from 'crypto';
import { EventEmitter } from 'events';
import { existsSync } from 'fs';
import { encodeWAMessage } from '../Utils/generics.js';
import { encodeSignedDeviceIdentity } from '../Utils/validate-connection.js';
import { getAllBinaryNodeChildren, getBinaryNodeChild, jidDecode } from '../WABinary/index.js';
/** 11-byte `<privacy>` blob sent in the offer (public protocol reference). */
export const CALL_PRIVACY_BLOB = Buffer.from('04012bd2d6ddbcc7ddc12c', 'hex');
/** 7-byte `<capability ver="1">` bitfield (public protocol reference). */
export const buildCapabilityBlob = (_video) => Buffer.from('0105f709e4bb13', 'hex');
/** Fixed DTLS fingerprint of WhatsApp relays (public protocol reference). */
export const RELAY_DTLS_FINGERPRINT = 'F9:CA:0C:98:A3:CC:71:D6:42:CE:5A:E2:53:D2:15:20:D3:1B:BA:D8:57:A4:F0:AF:BE:0B:FB:F3:6B:0C:A0:68';
/** @deprecated alias kept for compatibility */
export const RELAY_DTLS_FINGERPRINT_PLACEHOLDER = RELAY_DTLS_FINGERPRINT;
/** 60 ms Opus silence/DTX frame sent before accept and while muted. */
export const OPUS_SILENCE_FRAME = Buffer.from([0xf8, 0xff, 0xfe]);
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
export const buildCallAudioEncodeArgs = (mediaPath) => [
    '-v',
    'error',
    '-i',
    mediaPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '48000',
    '-af',
    'highpass=f=80',
    '-c:a',
    'libopus',
    '-b:a',
    '64k',
    '-vbr',
    'constrained',
    '-frame_duration',
    '60',
    '-application',
    'lowdelay',
    '-f',
    'ogg',
    'pipe:1'
];
/** True when the payload's TOC routes to the receiver's standard-Opus decoder. */
export const isStandardOpusToc = (packet) => packet.length > 0 && (packet[0] & 0xc0) === 0xc0;
/** Packet duration in ms from the Opus TOC (RFC 6716 table 2 + frame count). */
export const opusPacketDurationMs = (packet) => {
    if (!packet.length)
        return 0;
    const config = packet[0] >> 3;
    const code = packet[0] & 0x03;
    const frameMs = config < 12
        ? [10, 20, 40, 60][config % 4]
        : config < 16
            ? [10, 20][config % 2]
            : [2.5, 5, 10, 20][config % 4];
    const frames = code === 0 ? 1 : code === 3 ? (packet[1] ?? 0) & 0x3f : 2;
    return frameMs * frames;
};
const AUDIO_PT = 120;
const VIDEO_PT = 97;
const AUDIO_FRAME_MS = 60;
const AUDIO_TS_STEP = 2880; // 48 kHz clock * 60 ms
const VIDEO_CLOCK = 90000;
const STUN_MAGIC = 0x2112a442;
const RELAY_FALLBACK_PORT = 3480;
const makeLog = (logger) => {
    const emit = (level, msg, obj) => {
        const line = `[arslan-call] ${msg}`;
        try {
            if (logger && typeof logger[level] === 'function') {
                if (obj && Object.keys(obj).length)
                    logger[level](obj, line);
                else
                    logger[level](line);
                return;
            }
        }
        catch {
            /* fall through to console */
        }
        if (level !== 'debug')
            console[level === 'info' ? 'log' : level](line, obj ?? '');
    };
    return {
        info: (msg, obj) => emit('info', msg, obj),
        warn: (msg, obj) => emit('warn', msg, obj),
        error: (msg, obj) => emit('error', msg, obj),
        debug: (msg, obj) => emit('debug', msg, obj)
    };
};
/** Device-qualified LID, always with an explicit device (`<user>:<dev>@lid`, `:0` included). */
export const deviceQualifiedLid = (lidOrId, fallbackDevice = 0) => {
    const decoded = jidDecode(lidOrId);
    if (!decoded?.user)
        throw new Boom(`Invalid LID/JID for call identity: ${lidOrId}`, { statusCode: 400 });
    return `${decoded.user}:${decoded.device ?? fallbackDevice}@lid`;
};
const maskJid = (jid) => {
    const decoded = jidDecode(jid);
    if (!decoded?.user)
        return '***';
    return `***${decoded.user.slice(-4)}@${decoded.server}`;
};
export const normalizeCalleeJid = (phoneOrJid) => {
    const raw = String(phoneOrJid || '').trim();
    if (!raw)
        throw new Boom('call: phone number or JID is required', { statusCode: 400 });
    if (raw.includes('@'))
        return raw;
    const digits = raw.replace(/[^\d]/g, '');
    if (digits.length < 7)
        throw new Boom(`call: invalid phone number: ${phoneOrJid}`, { statusCode: 400 });
    return `${digits}@s.whatsapp.net`;
};
const aesCmPrf = (masterKey, masterSalt, label, length) => {
    // RFC 3711 section 4.3: x = master_salt XOR (label || r), r = 0 (no rekeying).
    // label||r is 7 bytes aligned to the tail of the 14-byte salt, so the
    // label lands on octet 7 of the 16-byte AES-CM IV.
    const iv = Buffer.alloc(16, 0);
    masterSalt.copy(iv, 0, 0, 14);
    iv[7] = (iv[7] ?? 0) ^ label;
    const cipher = createCipheriv('aes-128-ctr', masterKey, iv);
    return Buffer.concat([cipher.update(Buffer.alloc(length, 0)), cipher.final()]).subarray(0, length);
};
/**
 * Derive WARP session keys for one sender.
 * HKDF-SHA256(IKM=callKey, salt=zeros(32), info=sender device-qualified LID, L=46)
 * gives masterKey(16) || masterSalt(14) || 16 spare bytes, then the RFC 3711
 * AES-CM PRF with labels 0x00/0x01/0x02 gives cipher/auth/salt session keys.
 */
export const deriveSrtpKeys = (callKey, senderDeviceLid) => {
    if (callKey.length !== 32)
        throw new Boom('callKey must be 32 bytes', { statusCode: 400 });
    const master = Buffer.from(hkdfSync('sha256', callKey, Buffer.alloc(32, 0), Buffer.from(senderDeviceLid, 'utf8'), 46));
    const masterKey = master.subarray(0, 16);
    const masterSalt = master.subarray(16, 30);
    return {
        masterKey: Buffer.from(masterKey),
        masterSalt: Buffer.from(masterSalt),
        cipherKey: aesCmPrf(masterKey, masterSalt, 0x00, 16),
        authKey: aesCmPrf(masterKey, masterSalt, 0x01, 20),
        sessionSalt: aesCmPrf(masterKey, masterSalt, 0x02, 14)
    };
};
/**
 * SSRC for a stream slot.
 * HKDF-SHA256(IKM=callId (UTF-8 bytes of the hex string), salt=slot as
 * little-endian u32, info=device-qualified LID, L=4), read as LE u32.
 * Slot 0 is the uplink audio stream.
 */
export const deriveSsrc = (callId, slot, deviceLid) => {
    const salt = Buffer.alloc(4);
    salt.writeUInt32LE(slot >>> 0, 0);
    const out = Buffer.from(hkdfSync('sha256', Buffer.from(callId, 'utf8'), salt, Buffer.from(deviceLid, 'utf8'), 4));
    return out.readUInt32LE(0);
};
/** Build + protect one RTP packet: AES-128-CTR payload, 4-byte HMAC-SHA1 tag. */
export const protectRtpPacket = (params, keys) => {
    const roc = params.roc ?? 0;
    const useExt = params.extension !== false;
    const header = Buffer.alloc(useExt ? 16 : 12);
    header[0] = useExt ? 0x90 : 0x80; // V=2, X=ext, CC=0
    header[1] = (params.marker ? 0x80 : 0) | (params.payloadType & 0x7f);
    header.writeUInt16BE(params.seq & 0xffff, 2);
    header.writeUInt32BE(params.timestamp >>> 0, 4);
    header.writeUInt32BE(params.ssrc >>> 0, 8);
    if (useExt) {
        header[12] = 0xde;
        header[13] = 0xbe;
        header.writeUInt16BE(0, 14); // extension length: 0 words
    }
    // RFC 3711 IV: (sessionSalt << 16) XOR (SSRC << 64) XOR (index << 16),
    // index = ROC || SEQ (48 bits).
    const iv = Buffer.alloc(16, 0);
    keys.sessionSalt.copy(iv, 0, 0, 14);
    iv.writeUInt32BE((iv.readUInt32BE(4) ^ (params.ssrc >>> 0)) >>> 0, 4);
    iv.writeUInt32BE((iv.readUInt32BE(8) ^ (roc >>> 0)) >>> 0, 8);
    iv.writeUInt16BE(((iv.readUInt16BE(12) ^ (params.seq & 0xffff)) & 0xffff) >>> 0, 12);
    const cipher = createCipheriv('aes-128-ctr', keys.cipherKey, iv);
    const encrypted = Buffer.concat([cipher.update(params.payload), cipher.final()]);
    const packet = Buffer.concat([header, encrypted]);
    const rocBuf = Buffer.alloc(4);
    rocBuf.writeUInt32BE(roc >>> 0, 0);
    const tag = createHmac('sha1', keys.authKey).update(packet).update(rocBuf).digest().subarray(0, 4);
    return Buffer.concat([packet, tag]);
};
/** Minimal RTCP SDES packet (CNAME = our device LID), sent before first RTP. */
export const buildRtcpSdes = (ssrc, cname) => {
    const name = Buffer.from(cname, 'utf8');
    const chunkBody = Buffer.concat([
        Buffer.from([1, name.length]),
        name,
        Buffer.from([0]) // END item
    ]);
    const paddedChunk = Buffer.concat([chunkBody, Buffer.alloc((4 - (chunkBody.length % 4)) % 4, 0)]);
    const packet = Buffer.alloc(8 + paddedChunk.length);
    packet[0] = 0x81; // V=2, SC=1
    packet[1] = 202; // SDES
    packet.writeUInt16BE(packet.length / 4 - 1, 2);
    packet.writeUInt32BE(ssrc >>> 0, 4);
    paddedChunk.copy(packet, 8);
    return packet;
};
/** Parse an RTCP sender report (PT 200) for downlink diagnostics. */
export const parseRtcpSenderReport = (buf) => {
    if (buf.length < 8 || buf[0] >> 6 !== 2 || buf[1] !== 200)
        return undefined;
    const rc = buf[0] & 0x1f;
    const stats = { ssrc: buf.readUInt32BE(4), reportBlocks: [] };
    if (buf.length >= 28) {
        stats.packetCount = buf.readUInt32BE(20);
        stats.octetCount = buf.readUInt32BE(24);
    }
    for (let i = 0; i < rc; i++) {
        const off = 28 + i * 24;
        if (off + 24 > buf.length)
            break;
        const lostRaw = buf.readUIntBE(off + 5, 3);
        stats.reportBlocks.push({
            ssrc: buf.readUInt32BE(off),
            fractionLost: buf[off + 4],
            cumulativeLost: lostRaw & 0x800000 ? lostRaw - 0x1000000 : lostRaw,
            jitter: buf.readUInt32BE(off + 12)
        });
    }
    return stats;
};
// ---------------------------------------------------------------------------
// Private STUN (inside the data channel)
// ---------------------------------------------------------------------------
export const STUN_ALLOCATE_REQUEST = 0x0003;
export const STUN_ALLOCATE_SUCCESS = 0x0103;
export const STUN_BINDING_REQUEST = 0x0001;
export const STUN_BINDING_SUCCESS = 0x0101;
export const STUN_KEEPALIVE_REQUEST = 0x0801;
export const STUN_KEEPALIVE_SUCCESS = 0x0802;
const STUN_ATTR_MESSAGE_INTEGRITY = 0x0008;
const STUN_ATTR_CONNECTION_ID = 0x0016;
const STUN_ATTR_RELAY_TOKEN = 0x4000;
const STUN_ATTR_STREAM_SUBSCRIPTION = 0x4024;
const stunAttrBytes = (attr) => {
    const head = Buffer.alloc(4);
    head.writeUInt16BE(attr.type, 0);
    head.writeUInt16BE(attr.value.length, 2);
    const pad = Buffer.alloc((4 - (attr.value.length % 4)) % 4, 0);
    return Buffer.concat([head, attr.value, pad]);
};
/**
 * Build a STUN message. When `integrityKey` is given, a MESSAGE-INTEGRITY
 * attribute (HMAC-SHA1) is appended last, computed per RFC 5389 section 15.4
 * (length field adjusted to include the integrity attribute itself).
 */
export const buildStunMessage = (type, transactionId, attrs, integrityKey) => {
    if (transactionId.length !== 12)
        throw new Boom('STUN transaction id must be 12 bytes', { statusCode: 400 });
    const body = Buffer.concat(attrs.map(stunAttrBytes));
    const header = Buffer.alloc(20);
    header.writeUInt16BE(type, 0);
    header.writeUInt32BE(STUN_MAGIC, 4);
    transactionId.copy(header, 8);
    if (!integrityKey) {
        header.writeUInt16BE(body.length, 2);
        return Buffer.concat([header, body]);
    }
    header.writeUInt16BE(body.length + 24, 2); // + MESSAGE-INTEGRITY attribute
    const mac = createHmac('sha1', integrityKey).update(header).update(body).digest();
    return Buffer.concat([header, body, stunAttrBytes({ type: STUN_ATTR_MESSAGE_INTEGRITY, value: mac })]);
};
export const parseStunMessage = (buf) => {
    if (buf.length < 20 || buf.readUInt32BE(4) !== STUN_MAGIC)
        return undefined;
    const length = buf.readUInt16BE(2);
    const attrs = [];
    let off = 20;
    const end = Math.min(buf.length, 20 + length);
    while (off + 4 <= end) {
        const type = buf.readUInt16BE(off);
        const len = buf.readUInt16BE(off + 2);
        if (off + 4 + len > buf.length)
            break;
        attrs.push({ type, value: Buffer.from(buf.subarray(off + 4, off + 4 + len)) });
        off += 4 + len + ((4 - (len % 4)) % 4);
    }
    return { type: buf.readUInt16BE(0), transactionId: Buffer.from(buf.subarray(8, 20)), attrs };
};
/** Verify MESSAGE-INTEGRITY of a received STUN message (best-effort diagnostics). */
export const verifyStunIntegrity = (buf, key) => {
    const parsed = parseStunMessage(buf);
    if (!parsed)
        return false;
    let off = 20;
    for (const attr of parsed.attrs) {
        if (attr.type === STUN_ATTR_MESSAGE_INTEGRITY) {
            const header = Buffer.from(buf.subarray(0, 20));
            header.writeUInt16BE(off - 20 + 24, 2);
            const expected = createHmac('sha1', key).update(header).update(buf.subarray(20, off)).digest();
            return expected.equals(attr.value);
        }
        off += 4 + attr.value.length + ((4 - (attr.value.length % 4)) % 4);
    }
    return false;
};
/**
 * STREAM-SUBSCRIPTION value: protobuf, 9 entries in (participant, stream)
 * order (0,0) (0,1) (0,2) (1,0) ... Each entry is field 1, wire type 2,
 * whose payload carries participant (field 1 varint, omitted when 0),
 * stream (field 2 varint, omitted when 0) and SSRC (field 3 varint,
 * always). Public protocol reference; 96 bytes for typical SSRCs.
 */
const encodeVarint = (value) => {
    const bytes = [];
    let v = value >>> 0;
    do {
        let byte = v & 0x7f;
        v >>>= 7;
        if (v)
            byte |= 0x80;
        bytes.push(byte);
    } while (v);
    return Buffer.from(bytes);
};
export const buildStreamSubscription = (ssrcs) => {
    const parts = [];
    for (let i = 0; i < 9; i++) {
        const participant = Math.floor(i / 3);
        const stream = i % 3;
        const inner = [];
        if (participant)
            inner.push(Buffer.from([0x08]), encodeVarint(participant));
        if (stream)
            inner.push(Buffer.from([0x10]), encodeVarint(stream));
        inner.push(Buffer.from([0x18]), encodeVarint((ssrcs[i] ?? 0) >>> 0));
        const payload = Buffer.concat(inner);
        parts.push(Buffer.from([0x0a]), encodeVarint(payload.length), payload);
    }
    return Buffer.concat(parts);
};
/**
 * CONNECTION-ID for allocate: relay <conn_id> when present, else derived
 * from the endpoint IPv4 address/port as an XOR-mapped address
 * (00 01 || BE16(port XOR 0x2112) || BE32(ipv4 XOR 0x2112A442)).
 * The ack port is used, not the connect-port remap.
 */
export const deriveConnectionId = (endpoint, relayConnId) => {
    if (relayConnId?.length === 8)
        return Buffer.from(relayConnId);
    const out = Buffer.alloc(8);
    out[0] = 0x00;
    out[1] = 0x01;
    out.writeUInt16BE((endpoint.port ^ 0x2112) & 0xffff, 2);
    const octets = endpoint.ip.split('.').map(part => Number(part) & 0xff);
    if (octets.length === 4 && !endpoint.ipv6) {
        const ip = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
        out.writeUInt32BE((ip ^ STUN_MAGIC) >>> 0, 4);
    }
    else {
        // Non-IPv4 fallback per public reference shape.
        out.writeUInt16BE(0x2c84, 2);
        let hash = 0;
        for (const ch of `${endpoint.ip}:${endpoint.port}`)
            hash = ((hash * 31) + ch.charCodeAt(0)) >>> 0;
        out.writeUInt32BE(hash, 4);
    }
    return out;
};
export const buildStunAllocate = (params) => buildStunMessage(STUN_ALLOCATE_REQUEST, params.transactionId ?? randomBytes(12), [
    { type: STUN_ATTR_RELAY_TOKEN, value: params.relayToken },
    { type: STUN_ATTR_STREAM_SUBSCRIPTION, value: buildStreamSubscription(params.ssrcs) },
    { type: STUN_ATTR_CONNECTION_ID, value: params.connectionId }
], params.integrityKey);
const nodeContentBuffer = (node) => {
    if (!node)
        return undefined;
    if (Buffer.isBuffer(node.content))
        return node.content;
    if (node.content instanceof Uint8Array)
        return Buffer.from(node.content);
    if (typeof node.content === 'string')
        return Buffer.from(node.content, 'utf8');
    return undefined;
};
const findNodeDeep = (node, tag) => {
    if (!node)
        return undefined;
    if (node.tag === tag)
        return node;
    for (const child of getAllBinaryNodeChildren(node)) {
        const found = findNodeDeep(child, tag);
        if (found)
            return found;
    }
    return undefined;
};
const collectNodesDeep = (node, tags, out = []) => {
    if (!node)
        return out;
    if (tags.includes(node.tag))
        out.push(node);
    for (const child of getAllBinaryNodeChildren(node))
        collectNodesDeep(child, tags, out);
    return out;
};
/**
 * Sanitized one-line structure of a binary node tree for diagnostics:
 * tag names, attribute NAMES and content lengths only. Attribute values and
 * content bytes are never included (relay tokens/keys must not reach logs).
 */
export const describeBinaryNodeSanitized = (node, maxNodes = 120) => {
    if (!node)
        return '<none>';
    let budget = maxNodes;
    const walk = (n, depth) => {
        if (budget-- <= 0)
            return '...';
        const attrNames = Object.keys(n.attrs ?? {});
        const head = attrNames.length ? `${n.tag}[${attrNames.join(',')}]` : n.tag;
        if (Array.isArray(n.content)) {
            if (!n.content.length)
                return head;
            if (depth >= 6)
                return `${head}(${n.content.length} children)`;
            return `${head}(${n.content.map(child => walk(child, depth + 1)).join(' ')})`;
        }
        const len = Buffer.isBuffer(n.content) || n.content instanceof Uint8Array
            ? n.content.length
            : typeof n.content === 'string'
                ? n.content.length
                : 0;
        return len ? `${head}{${len}}` : head;
    };
    return walk(node, 0);
};
/** Decode relay material that may arrive as base64 ASCII text. */
const decodeRelayMaterial = (node) => {
    if (!node)
        return undefined;
    if (typeof node.content === 'string') {
        const text = node.content.trim();
        if (!text)
            return undefined;
        if (/^[A-Za-z0-9+/]+={0,2}$/.test(text) && text.length % 4 !== 1) {
            const decoded = Buffer.from(text, 'base64');
            // Only treat as base64 when it round-trips (padding aside); plain
            // words that happen to use the alphabet stay verbatim.
            if (decoded.length && decoded.toString('base64').replace(/=+$/, '') === text.replace(/=+$/, '')) {
                return decoded;
            }
        }
        return Buffer.from(text, 'utf8');
    }
    return nodeContentBuffer(node);
};
const AUTH_TOKEN_TAGS = ['auth_token', 'auth-token', 'authtoken'];
export const parseRelayEndpoint = (content, attrs = {}) => {
    const base = {
        relayName: attrs['relay_name'] || attrs['relay-name'] || attrs['name'],
        relayId: attrs['relay_id'] !== undefined ? Number(attrs['relay_id']) : undefined,
        tokenId: attrs['token_id'] || attrs['token-id'],
        authTokenId: attrs['auth_token_id'] || attrs['auth-token-id'],
        isFna: attrs['is_fna'] === '1' || attrs['is-fna'] === '1',
        protocol: attrs['protocol'] !== undefined ? Number(attrs['protocol']) : undefined,
        c2rRtt: attrs['c2r_rtt'] !== undefined ? Number(attrs['c2r_rtt']) : undefined
    };
    if (content.length === 6) {
        return {
            ...base,
            ip: `${content[0]}.${content[1]}.${content[2]}.${content[3]}`,
            port: content.readUInt16BE(4),
            ipv6: false
        };
    }
    if (content.length === 18) {
        const groups = [];
        for (let i = 0; i < 16; i += 2)
            groups.push(content.readUInt16BE(i).toString(16));
        return { ...base, ip: groups.join(':'), port: content.readUInt16BE(16), ipv6: true };
    }
    if (attrs['ip'] && attrs['port']) {
        return { ...base, ip: attrs['ip'], port: Number(attrs['port']), ipv6: attrs['ip'].includes(':') };
    }
    return undefined;
};
/** Parse the `<relay>` node from an offer ack (or a later transport stanza). */
export const parseRelayInfo = (root) => {
    const relay = findNodeDeep(root, 'relay');
    if (!relay)
        return undefined;
    const childBuf = (tag) => nodeContentBuffer(getBinaryNodeChild(relay, tag) ?? findNodeDeep(relay, tag));
    const keyNode = getBinaryNodeChild(relay, 'key') ?? findNodeDeep(relay, 'key');
    const keyTextRaw = typeof keyNode?.content === 'string'
        ? keyNode.content.trim()
        : nodeContentBuffer(keyNode)?.toString('utf8').trim();
    const keyBytes = decodeRelayMaterial(keyNode);
    // Token/auth tables may sit directly under <relay> or nested in a
    // wrapper; collect deep. Slot id may be in id/token_id/auth_token_id.
    const tokenTable = new Map();
    const authTokenTable = new Map();
    const slotOf = (node, table) => node.attrs['id'] ?? node.attrs['token_id'] ?? node.attrs['auth_token_id'] ?? String(table.size);
    for (const node of collectNodesDeep(relay, ['token'])) {
        const content = decodeRelayMaterial(node);
        if (content?.length)
            tokenTable.set(slotOf(node, tokenTable), content);
    }
    for (const node of collectNodesDeep(relay, AUTH_TOKEN_TAGS)) {
        const content = decodeRelayMaterial(node);
        if (content?.length)
            authTokenTable.set(slotOf(node, authTokenTable), content);
    }
    // Some acks carry auth material as <auth id="N"> instead of <auth_token>.
    if (!authTokenTable.size) {
        for (const node of collectNodesDeep(relay, ['auth'])) {
            const content = decodeRelayMaterial(node);
            if (content?.length && (node.attrs['id'] !== undefined || node.attrs['auth_token_id'] !== undefined)) {
                authTokenTable.set(slotOf(node, authTokenTable), content);
            }
        }
    }
    const endpoints = [];
    for (const teNode of collectNodesDeep(relay, ['te', 'te2'])) {
        const content = nodeContentBuffer(teNode);
        const endpoint = content
            ? parseRelayEndpoint(content, teNode.attrs)
            : parseRelayEndpoint(Buffer.alloc(0), teNode.attrs);
        if (endpoint && endpoint.port > 0) {
            if (content?.length === 6 || content?.length === 18)
                endpoint.rawAddress = Buffer.from(content);
            endpoint.token = tokenTable.get(endpoint.tokenId ?? '0') ?? tokenTable.values().next().value;
            endpoint.authToken = authTokenTable.get(endpoint.authTokenId ?? '0') ?? authTokenTable.values().next().value;
            endpoints.push(endpoint);
        }
    }
    const participantNode = findNodeDeep(relay, 'participant');
    const relayNames = Array.from(new Set(endpoints.map(e => e.relayName).filter((n) => !!n)));
    return {
        participant: participantNode?.attrs['jid'] || relay.attrs['participant'],
        token: tokenTable.values().next().value,
        authToken: authTokenTable.values().next().value,
        keyText: keyTextRaw || undefined,
        keyBytes,
        hbhKey: childBuf('hbh_key') ?? childBuf('hbh-key'),
        connId: childBuf('conn_id') ?? childBuf('conn-id'),
        endpoints,
        relayNames,
        tokenCount: tokenTable.size,
        authTokenCount: authTokenTable.size
    };
};
/**
 * Build the outgoing call offer stanza. Child order is significant and is
 * exactly: privacy, audio(8000), audio(16000), [video], net, capability,
 * destination, encopt, [device-identity].
 */
export const buildCallOfferNode = (params) => {
    const hasPkmsg = params.destinations.some(d => d.type === 'pkmsg');
    const offerChildren = [
        { tag: 'privacy', attrs: {}, content: Buffer.from(CALL_PRIVACY_BLOB) },
        { tag: 'audio', attrs: { enc: 'opus', rate: '8000' } },
        { tag: 'audio', attrs: { enc: 'opus', rate: '16000' } }
    ];
    if (params.video)
        offerChildren.push({ tag: 'video', attrs: {} });
    offerChildren.push({ tag: 'net', attrs: { medium: '3' } }, { tag: 'capability', attrs: { ver: '1' }, content: buildCapabilityBlob(params.video) }, {
        tag: 'destination',
        attrs: {},
        content: params.destinations.map(d => ({
            tag: 'to',
            attrs: { jid: d.jid },
            content: [
                {
                    tag: 'enc',
                    attrs: { v: '2', type: d.type, count: '0' },
                    content: Buffer.from(d.ciphertext)
                }
            ]
        }))
    }, { tag: 'encopt', attrs: { keygen: '2' } });
    if (hasPkmsg && params.deviceIdentity) {
        offerChildren.push({ tag: 'device-identity', attrs: {}, content: Buffer.from(params.deviceIdentity) });
    }
    return {
        tag: 'call',
        attrs: { to: params.calleeJid, id: params.msgId },
        content: [
            {
                tag: 'offer',
                attrs: { 'call-id': params.callId, 'call-creator': params.callCreator },
                content: offerChildren
            }
        ]
    };
};
const buildCallChildNode = (calleeJid, msgId, childTag, callId, callCreator, extraAttrs = {}, children) => ({
    tag: 'call',
    attrs: { to: calleeJid, id: msgId },
    content: [
        {
            tag: childTag,
            attrs: { 'call-id': callId, 'call-creator': callCreator, ...extraAttrs },
            content: children
        }
    ]
});
// ---------------------------------------------------------------------------
// Ogg/Opus parsing (ffmpeg output -> raw Opus packets)
// ---------------------------------------------------------------------------
/** Incremental Ogg page parser yielding complete packets. */
export class OggPacketParser {
    constructor() {
        this.buffer = Buffer.alloc(0);
        this.partial = [];
    }
    push(chunk) {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        const packets = [];
        for (;;) {
            const start = this.buffer.indexOf('OggS');
            if (start < 0) {
                this.buffer = this.buffer.subarray(Math.max(0, this.buffer.length - 3));
                break;
            }
            if (start > 0)
                this.buffer = this.buffer.subarray(start);
            if (this.buffer.length < 27)
                break;
            const segmentCount = this.buffer[26];
            if (this.buffer.length < 27 + segmentCount)
                break;
            const segments = this.buffer.subarray(27, 27 + segmentCount);
            const bodyLength = segments.reduce((sum, n) => sum + n, 0);
            if (this.buffer.length < 27 + segmentCount + bodyLength)
                break;
            let off = 27 + segmentCount;
            for (const segLen of segments) {
                this.partial.push(Buffer.from(this.buffer.subarray(off, off + segLen)));
                off += segLen;
                if (segLen < 255) {
                    packets.push(Buffer.concat(this.partial));
                    this.partial = [];
                }
            }
            this.buffer = this.buffer.subarray(27 + segmentCount + bodyLength);
        }
        return packets;
    }
}
const isOpusHeaderPacket = (packet) => packet.subarray(0, 8).toString('latin1') === 'OpusHead' || packet.subarray(0, 8).toString('latin1') === 'OpusTags';
/** Parse a complete Ogg/Opus buffer into raw Opus packets (headers stripped). */
export const parseOggOpusPackets = (buf) => new OggPacketParser().push(buf).filter(p => p.length > 0 && !isOpusHeaderPacket(p));
// ---------------------------------------------------------------------------
// H.264 Annex-B parsing + RTP packetization (RFC 6184)
// ---------------------------------------------------------------------------
export const splitAnnexBNals = (buf) => {
    const nals = [];
    let start = -1;
    let i = 0;
    const startCodeLengthAt = (pos) => {
        if (buf[pos] === 0 && buf[pos + 1] === 0 && buf[pos + 2] === 1)
            return 3;
        if (buf[pos] === 0 && buf[pos + 1] === 0 && buf[pos + 2] === 0 && buf[pos + 3] === 1)
            return 4;
        return 0;
    };
    while (i < buf.length) {
        const sc = startCodeLengthAt(i);
        if (sc > 0) {
            if (start >= 0 && i > start) {
                let end = i;
                while (end > start && buf[end - 1] === 0)
                    end--;
                if (end > start)
                    nals.push(Buffer.from(buf.subarray(start, end)));
            }
            start = i + sc;
            i = start;
        }
        else {
            i++;
        }
    }
    if (start >= 0 && start < buf.length)
        nals.push(Buffer.from(buf.subarray(start)));
    return nals.filter(n => n.length > 0);
};
/** Incremental Annex-B splitter: emits NAL units as complete ones arrive. */
export class AnnexBParser {
    constructor() {
        this.buffer = Buffer.alloc(0);
    }
    push(chunk) {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        // Keep the last (possibly incomplete) NAL in the buffer: only split
        // up to the final start code.
        const lastStart = this.findLastStartCode();
        if (lastStart <= 0)
            return [];
        const complete = this.buffer.subarray(0, lastStart);
        this.buffer = this.buffer.subarray(lastStart);
        return splitAnnexBNals(Buffer.from(complete));
    }
    flush() {
        const nals = splitAnnexBNals(this.buffer);
        this.buffer = Buffer.alloc(0);
        return nals;
    }
    findLastStartCode() {
        for (let i = this.buffer.length - 3; i > 0; i--) {
            if (this.buffer[i] === 0 && this.buffer[i + 1] === 0 && this.buffer[i + 2] === 1) {
                return this.buffer[i - 1] === 0 ? i - 1 : i;
            }
        }
        return -1;
    }
}
/**
 * Packetize one access unit (list of NALs) into RTP payloads:
 * SPS+PPS are aggregated into one STAP-A, small NALs go single-NAL,
 * large NALs are fragmented as FU-A. Marker is set on the last packet.
 * AUD/SEI NALs are dropped.
 */
export const packetizeH264AccessUnit = (nals, maxPayload = 1200) => {
    const payloads = [];
    const sps = nals.find(n => (n[0] & 0x1f) === 7);
    const pps = nals.find(n => (n[0] & 0x1f) === 8);
    if (sps && pps && 1 + 2 + sps.length + 2 + pps.length <= maxPayload) {
        const stap = Buffer.alloc(1 + 2 + sps.length + 2 + pps.length);
        stap[0] = (sps[0] & 0xe0) | 24; // STAP-A, NRI from SPS
        stap.writeUInt16BE(sps.length, 1);
        sps.copy(stap, 3);
        stap.writeUInt16BE(pps.length, 3 + sps.length);
        pps.copy(stap, 5 + sps.length);
        payloads.push(stap);
    }
    for (const nal of nals) {
        const nalType = nal[0] & 0x1f;
        if (nalType === 9 || nalType === 6)
            continue; // AUD, SEI
        if (sps && pps && (nal === sps || nal === pps) && payloads.length > 0 && (payloads[0][0] & 0x1f) === 24) {
            continue; // already sent inside STAP-A
        }
        if (nal.length <= maxPayload) {
            payloads.push(Buffer.from(nal));
            continue;
        }
        // FU-A fragmentation
        const fuIndicator = (nal[0] & 0xe0) | 28;
        const body = nal.subarray(1);
        const chunkSize = maxPayload - 2;
        for (let off = 0; off < body.length; off += chunkSize) {
            const chunk = body.subarray(off, Math.min(body.length, off + chunkSize));
            const isFirst = off === 0;
            const isLast = off + chunkSize >= body.length;
            const header = Buffer.from([fuIndicator, (isFirst ? 0x80 : 0) | (isLast ? 0x40 : 0) | nalType]);
            payloads.push(Buffer.concat([header, chunk]));
        }
    }
    return payloads.map((payload, idx) => ({ payload, marker: idx === payloads.length - 1 }));
};
const probeMedia = (ffprobePath, mediaPath) => new Promise(resolve => {
    const fallback = { hasAudio: true, hasVideo: false };
    let out = '';
    let proc;
    try {
        proc = spawn(ffprobePath, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', mediaPath]);
    }
    catch {
        resolve(fallback);
        return;
    }
    const timer = setTimeout(() => {
        proc.kill('SIGKILL');
        resolve(fallback);
    }, 10000);
    proc.stdout?.on('data', (d) => (out += d.toString()));
    proc.on('error', () => {
        clearTimeout(timer);
        resolve(fallback);
    });
    proc.on('close', () => {
        clearTimeout(timer);
        try {
            const parsed = JSON.parse(out);
            resolve({
                hasAudio: !!parsed.streams?.some(s => s.codec_type === 'audio'),
                hasVideo: !!parsed.streams?.some(s => s.codec_type === 'video'),
                durationSec: parsed.format?.duration ? Number(parsed.format.duration) : undefined
            });
        }
        catch {
            resolve(fallback);
        }
    });
});
/** Resolution may be '720p' | 720 | { width, height } | { height } | undefined. */
export const parseResolutionHeight = (resolution) => {
    if (typeof resolution === 'number' && resolution > 0)
        return Math.round(resolution);
    if (typeof resolution === 'string') {
        const match = resolution.match(/(\d{3,4})\s*p?/i);
        if (match)
            return Number(match[1]);
        const dims = resolution.match(/(\d+)x(\d+)/i);
        if (dims)
            return Number(dims[2]);
    }
    if (resolution && typeof resolution === 'object') {
        const obj = resolution;
        if (obj.height && obj.height > 0)
            return Math.round(obj.height);
        if (obj.width && obj.width > 0)
            return Math.round((obj.width * 9) / 16);
    }
    return undefined;
};
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
class CallSession extends EventEmitter {
    constructor(params) {
        super();
        this.connected = false;
        this.ringing = false;
        this.ended = false;
        this.muted = false;
        this.relayReady = false;
        this.transportStarted = false;
        this.sentRelayLatency = false;
        this.mediaIndex = 0;
        this.destinationJids = [];
        this.transportAttempts = [];
        this.allocatedTransports = [];
        this.transportWinnerSelected = false;
        this.downlinkSeen = false;
        this.audioSeq = 1;
        // Reference sequencer: seq starts at 1, timestamp at a small random
        // value in 0..0x7fff, +2880 per 60 ms packet on the 48 kHz clock.
        this.audioTs = randomBytes(2).readUInt16BE(0) & 0x7fff;
        this.audioRoc = 0;
        this.videoSeq = 1;
        this.videoFrame = 0;
        this.videoRoc = 0;
        this.opusQueue = [];
        this.audioEnded = false;
        this.mediaStarted = false;
        this.downlinkRtpCount = 0;
        // Sanitized uplink media statistics (counts/bytes/TOC only, never keys).
        this.uplinkPackets = 0;
        this.uplinkSilencePackets = 0;
        this.uplinkMediaPackets = 0;
        this.uplinkPayloadBytes = 0;
        this.uplinkWireBytes = 0;
        this.uplinkTocCounts = new Map();
        this.decodedPacketsTotal = 0;
        this.droppedNonStandardToc = 0;
        this.speechMarkerSent = false;
        this.sock = params.sock;
        this.opts = {
            ...params.opts,
            ffmpegPath: params.opts.ffmpegPath || 'ffmpeg',
            ffprobePath: params.opts.ffprobePath || 'ffprobe'
        };
        this.log = params.log;
        this.callId = params.callId;
        this.callKey = params.callKey;
        this.calleeJid = params.calleeJid;
        this.callCreator = params.callCreator;
        this.mediaPath = params.mediaPath;
        this.resolution = params.resolution;
        this.mediaOpts = params.mediaOpts;
        this.videoRequested = params.video;
        this.videoActive = params.video;
        this.onEnded = params.onEnded;
        this.audioKeys = deriveSrtpKeys(this.callKey, this.callCreator);
        this.videoKeys = this.audioKeys;
        this.ssrcSlots = [0, 1, 4, 2, 3, 5, 7, 8, 6].map(slot => deriveSsrc(this.callId, slot, this.callCreator));
        this.audioSsrc = this.ssrcSlots[0];
        this.videoSsrc = this.ssrcSlots[1];
    }
    msgId() {
        return this.sock.generateMessageTag?.() || randomBytes(8).toString('hex').toUpperCase();
    }
    emitError(err) {
        this.lastError = err;
        this.log.error('call error', {
            callId: this.callId,
            err: err.message,
            stack: err.stack?.split('\n').slice(0, 6).join(' | ').slice(0, 800)
        });
        if (this.listenerCount('error') > 0)
            this.emit('error', err);
    }
    // -- signalling -----------------------------------------------------------
    async sendOffer(destinations, deviceIdentity) {
        this.destinationJids = destinations.map(d => d.jid);
        this.log.warn('offer privacy/capability blobs from public protocol reference (validate live)', { callId: this.callId });
        const node = buildCallOfferNode({
            msgId: this.msgId(),
            calleeJid: this.calleeJid,
            callId: this.callId,
            callCreator: this.callCreator,
            video: this.videoRequested,
            destinations,
            deviceIdentity
        });
        this.log.info('sending call offer', {
            callId: this.callId,
            to: maskJid(this.calleeJid),
            devices: destinations.length,
            video: this.videoRequested,
            audioCodec: 'standard-opus-toc-fb'
        });
        this.log.info('audio codec=standard-opus (TOC 0xfb routes to stock Opus decoder; MLow is the primary wire codec)', {
            callId: this.callId
        });
        const ack = await this.sock.query(node, 30000);
        this.log.info('offer ack received', {
            callId: this.callId,
            ackTag: ack.tag,
            ackClass: ack.attrs['class'],
            ackType: ack.attrs['type'],
            ackError: ack.attrs['error'],
            childTags: getAllBinaryNodeChildren(ack).map(child => child.tag),
            ackStructure: describeBinaryNodeSanitized(ack)
        });
        if (ack.attrs['error'] && ack.attrs['error'] !== '0') {
            throw new Boom(`call offer rejected by server (ack error=${ack.attrs['error']})`, { statusCode: 502 });
        }
        const relay = parseRelayInfo(ack);
        if (relay) {
            this.relay = relay;
            this.log.info('offer ack received with relay', {
                callId: this.callId,
                relayEndpoints: relay.endpoints.length,
                relayNames: relay.relayNames,
                hasToken: !!relay.token,
                tokenCount: relay.tokenCount,
                hasAuthToken: !!relay.authToken,
                authTokenCount: relay.authTokenCount,
                hasKey: !!relay.keyText,
                keyLength: relay.keyText?.length ?? 0,
                endpointPorts: relay.endpoints.map(endpoint => endpoint.port),
                endpointIpv6: relay.endpoints.map(endpoint => endpoint.ipv6),
                endpointAuthTokenIds: relay.endpoints.map(endpoint => endpoint.authTokenId ?? null),
                endpointTokenIds: relay.endpoints.map(endpoint => endpoint.tokenId ?? null),
                endpointIsFna: relay.endpoints.map(endpoint => !!endpoint.isFna)
            });
        }
        else {
            this.log.warn('offer ack had no <relay>; waiting for transport stanza', { callId: this.callId });
        }
        this.ringingTimer = setTimeout(() => {
            if (!this.connected && !this.ended) {
                this.log.warn('ringing timeout, ending call', { callId: this.callId });
                void this.finish('timeout', true);
            }
        }, 120000);
        this.ringingTimer.unref?.();
        if (relay && !this.opts.disableTransport) {
            void this.startTransport().catch(err => {
                this.emitError(err instanceof Error ? err : new Error(String(err)));
                void this.finish('error', true);
            });
        }
    }
    /** Merge a later relay block (transport/accept) into the ack relay. */
    mergeRelay(incoming, source) {
        if (!incoming)
            return false;
        const beforeAuth = this.relay?.authTokenCount ?? 0;
        if (!this.relay) {
            this.relay = incoming;
        }
        else {
            // Later blocks may carry the auth_token table the ack lacked.
            if (incoming.authTokenCount > this.relay.authTokenCount) {
                this.relay.authToken = incoming.authToken;
                this.relay.authTokenCount = incoming.authTokenCount;
                for (const endpoint of this.relay.endpoints) {
                    const match = incoming.endpoints.find(e => e.ip === endpoint.ip && e.authTokenId === endpoint.authTokenId);
                    if (match?.authToken)
                        endpoint.authToken = match.authToken;
                    else if (!endpoint.authToken && incoming.authToken)
                        endpoint.authToken = incoming.authToken;
                }
            }
            if (!this.relay.connId && incoming.connId)
                this.relay.connId = incoming.connId;
            if (!this.relay.keyText && incoming.keyText) {
                this.relay.keyText = incoming.keyText;
                this.relay.keyBytes = incoming.keyBytes;
            }
        }
        this.log.info('relay info merged', {
            callId: this.callId,
            source,
            endpoints: this.relay.endpoints.length,
            tokenCount: this.relay.tokenCount,
            authTokenCount: this.relay.authTokenCount,
            authGained: this.relay.authTokenCount > beforeAuth
        });
        return this.relay.authTokenCount > beforeAuth;
    }
    async handleCallStanza(child, from) {
        if (this.ended)
            return;
        const tag = child.tag;
        this.log.info(`call stanza: ${tag}`, {
            callId: this.callId,
            from,
            attrs: Object.fromEntries(Object.entries(child.attrs || {}).filter(([k]) => !/token|key|auth|cipher/i.test(k))),
            childTags: getAllBinaryNodeChildren(child).map(c => c.tag),
            // Negotiated audio format is not secret; log it to prove which
            // codec/rate the peer selected in preaccept/accept.
            audioNodes: getAllBinaryNodeChildren(child)
                .filter(c => c.tag === 'audio')
                .map(c => ({ enc: c.attrs?.['enc'], rate: c.attrs?.['rate'] })),
            structure: describeBinaryNodeSanitized(child)
        });
        if (tag === 'relaylatency') {
            await this.sendRelayLatency();
        }
        else if (tag === 'preaccept' || tag === 'ringing') {
            if (!this.ringing) {
                this.ringing = true;
                this.emit('ringing');
            }
            await this.sendRelayLatency();
        }
        else if (tag === 'transport') {
            const authGained = this.mergeRelay(parseRelayInfo(child), 'transport');
            if (!this.opts.disableTransport && (!this.transportStarted || (authGained && !this.relayReady))) {
                // Auth material arriving late invalidates in-flight attempts
                // that used the token-ufrag fallback; restart with real ufrag.
                if (authGained && this.transportStarted && !this.relayReady) {
                    this.log.warn('auth_token arrived via transport stanza; restarting relay transport', {
                        callId: this.callId
                    });
                    for (const attempt of this.transportAttempts) {
                        try {
                            attempt.pc.close();
                        }
                        catch { /* ignore */ }
                    }
                    this.transportAttempts = [];
                    this.allocatedTransports = [];
                    this.transportWinnerSelected = false;
                    this.selectedTransport = undefined;
                    this.downlinkSeen = false;
                    if (this.routeFallbackTimer)
                        clearTimeout(this.routeFallbackTimer);
                    this.routeFallbackTimer = undefined;
                    this.transportStarted = false;
                }
                void this.startTransport().catch(err => {
                    const error = err instanceof Error ? err : new Error(String(err));
                    this.emitError(error);
                    void this.finish('error', true, error.message);
                });
            }
            await this.sendRelayLatency();
        }
        else if (tag === 'accept') {
            this.mergeRelay(parseRelayInfo(child), 'accept');
            if (this.videoRequested && this.mediaOpts.autoDowngrade && !getBinaryNodeChild(child, 'video')) {
                this.downgrade('accept stanza had no video');
            }
            if (!this.connected) {
                this.connected = true;
                if (this.ringingTimer)
                    clearTimeout(this.ringingTimer);
                this.log.info('call connected (accept)', { callId: this.callId });
                this.emit('connected');
                await this.sendMuteState(this.muted);
                this.startMedia();
            }
        }
        else if (tag === 'reject') {
            await this.finish('rejected', false);
        }
        else if (tag === 'terminate') {
            await this.finish('terminated', false);
        }
        else if (tag === 'timeout') {
            await this.finish('timeout', false);
        }
    }
    async sendRelayLatency() {
        // Advertise ONE selected relay route, as in the audible v65/v66
        // calls. Advertising every allocated relay (v69) let the peer pick
        // a downlink route while our uplink copies/winner-close logic
        // diverged from it: call connected, uplink fb packets sent, callee
        // silent. Other relays stay open (unadvertised) only as fallback;
        // if no downlink arrives, selection rotates and re-advertises.
        const transports = this.selectedTransport?.endpoint.rawAddress ? [this.selectedTransport] : [];
        if (!this.relayReady || !transports.length) {
            this.log.debug('skipping relaylatency (no open relay transport yet)', { callId: this.callId });
            return;
        }
        const first = !this.sentRelayLatency;
        this.sentRelayLatency = true;
        for (const transport of transports) {
            const endpoint = transport.endpoint;
            const measured = transport.allocateRttMs;
            const rttMs = Math.min(65535, Math.max(1, Math.round(measured && measured > 1 ? measured : endpoint.c2rRtt && endpoint.c2rRtt > 1 ? endpoint.c2rRtt : 30)));
            const children = [
                {
                    tag: 'te',
                    attrs: {
                        latency: String(0x02000000 | rttMs),
                        ...(endpoint.relayName ? { relay_name: endpoint.relayName } : {})
                    },
                    content: Buffer.from(endpoint.rawAddress)
                }
            ];
            if (first && this.destinationJids.length) {
                children.push({
                    tag: 'destination',
                    attrs: {},
                    content: this.destinationJids.map(jid => ({ tag: 'to', attrs: { jid } }))
                });
            }
            try {
                await this.sock.sendNode(buildCallChildNode(this.calleeJid, this.msgId(), 'relaylatency', this.callId, this.callCreator, {}, children));
                this.log.info('sent relaylatency', {
                    callId: this.callId,
                    first,
                    relayName: endpoint.relayName,
                    port: transport.port,
                    rttMs
                });
            }
            catch (err) {
                this.log.warn('failed to send relaylatency', {
                    callId: this.callId,
                    relayName: endpoint.relayName,
                    err: err instanceof Error ? err.message : String(err)
                });
            }
        }
    }
    async sendMuteState(muted) {
        try {
            await this.sock.sendNode(buildCallChildNode(this.calleeJid, this.msgId(), 'mute_v2', this.callId, this.callCreator, {
                'mute-state': muted ? '1' : '0'
            }));
            this.log.info('sent mute_v2', { callId: this.callId, muteState: muted ? '1' : '0' });
        }
        catch (err) {
            this.log.warn('failed to send mute_v2', {
                callId: this.callId,
                err: err instanceof Error ? err.message : String(err)
            });
        }
    }
    async silent() {
        this.muted = !this.muted;
        if (!this.muted)
            this.speechMarkerSent = false; // talk-spurt restart on unmute
        this.log.info(this.muted ? 'call muted (silence frames)' : 'call unmuted', { callId: this.callId });
        await this.sendMuteState(this.muted);
        return this.muted;
    }
    async hangup() {
        await this.finish('hangup', true);
    }
    /** End the call once, releasing timers/processes/transport. */
    async finish(reason, sendTerminate, detail) {
        if (this.ended)
            return;
        this.ended = true;
        this.endedDetail = detail ?? (reason === 'error' ? this.lastError?.message : undefined);
        this.log.info('call ended', {
            callId: this.callId,
            reason,
            detail: this.endedDetail,
            downlinkRtp: this.downlinkRtpCount
        });
        this.logUplinkStats('final');
        if (this.routeFallbackTimer)
            clearTimeout(this.routeFallbackTimer);
        if (this.ringingTimer)
            clearTimeout(this.ringingTimer);
        if (this.keepaliveTimer)
            clearInterval(this.keepaliveTimer);
        if (this.pacerTimer)
            clearTimeout(this.pacerTimer);
        this.audioProc?.kill('SIGKILL');
        this.videoProc?.kill('SIGKILL');
        try {
            this.dc?.close?.();
        }
        catch {
            /* ignore */
        }
        try {
            this.pc?.close();
        }
        catch {
            /* ignore */
        }
        for (const attempt of this.transportAttempts) {
            try {
                attempt.pc.close();
            }
            catch { /* ignore */ }
        }
        this.transportAttempts = [];
        this.allocatedTransports = [];
        if (sendTerminate) {
            try {
                let terminateTimer;
                await Promise.race([
                    this.sock.query(buildCallChildNode(this.calleeJid, this.msgId(), 'terminate', this.callId, this.callCreator), 5000),
                    new Promise(resolve => {
                        terminateTimer = setTimeout(resolve, 5000);
                        terminateTimer.unref?.();
                    })
                ]).finally(() => {
                    if (terminateTimer)
                        clearTimeout(terminateTimer);
                });
                this.log.debug('terminate acked (or timed out)', { callId: this.callId });
            }
            catch (err) {
                this.log.warn('terminate stanza failed', {
                    callId: this.callId,
                    err: err instanceof Error ? err.message : String(err)
                });
            }
        }
        this.onEnded(this);
        this.emit('ended', reason, this.endedDetail);
    }
    downgrade(why) {
        if (!this.videoActive)
            return;
        this.videoActive = false;
        this.videoProc?.kill('SIGKILL');
        this.videoProc = undefined;
        this.log.warn('call downgraded to audio-only', { callId: this.callId, why });
        this.emit('downgraded');
    }
    // -- transport (werift data channel + private STUN) ------------------------
    buildRemoteAnswerSdp(localSdp, endpoint, port) {
        const authToken = endpoint.authToken ?? this.relay?.authToken ?? endpoint.token ?? this.relay?.token ?? Buffer.alloc(0);
        const ufrag = authToken.toString('base64');
        // ICE pwd is the relay <key> TEXT verbatim (24 chars incl. padding),
        // not a re-encoding of the decoded bytes (public protocol reference).
        const pwd = this.relay?.keyText ?? '';
        if (pwd.length < 22) {
            this.log.warn('relay key is shorter than the ICE password minimum (22 chars); using it as-is', {
                callId: this.callId,
                pwdLength: pwd.length
            });
        }
        // Fabricate the relay answer by copying our own offer and editing it
        // (public protocol reference): relay is DTLS server (setup passive),
        // ICE ufrag = base64(auth_token) (relay token fallback when the ack
        // carried no auth_token), pwd = relay key text, fixed relay
        // fingerprint, single host candidate at the relay address.
        const lines = localSdp
            .split(/\r\n|\n/)
            .filter(line => line &&
            !line.startsWith('a=candidate:') &&
            !line.startsWith('a=end-of-candidates') &&
            !line.startsWith('a=ice-options:'))
            .map(line => {
            if (line.startsWith('a=setup:'))
                return 'a=setup:passive';
            if (line.startsWith('a=ice-ufrag:'))
                return `a=ice-ufrag:${ufrag}`;
            if (line.startsWith('a=ice-pwd:'))
                return `a=ice-pwd:${pwd}`;
            if (line.startsWith('a=fingerprint:'))
                return `a=fingerprint:sha-256 ${RELAY_DTLS_FINGERPRINT}`;
            if (line.startsWith('a=max-message-size:'))
                return 'a=max-message-size:1200';
            return line;
        });
        lines.push(`a=candidate:2 1 udp 2122262783 ${endpoint.ip} ${port} typ host generation 0 network-cost 5`, 'a=end-of-candidates', '');
        return lines.join('\r\n');
    }
    async startTransport() {
        if (this.transportStarted || this.ended)
            return;
        this.transportStarted = true;
        this.log.info('relay transport starting', {
            callId: this.callId,
            endpoints: this.relay?.endpoints.length ?? 0,
            tokenCount: this.relay?.tokenCount ?? 0,
            authTokenCount: this.relay?.authTokenCount ?? 0,
            hasKey: !!this.relay?.keyText,
            keyLength: this.relay?.keyText?.length ?? 0
        });
        if (!this.relay?.endpoints.length) {
            throw new Boom('call: no relay endpoints in offer ack', { statusCode: 502 });
        }
        const hasAuthToken = !!this.relay.authToken || this.relay.endpoints.some(endpoint => endpoint.authToken);
        if (!hasAuthToken) {
            this.log.warn('relay ack has no auth_token; using relay token as ICE ufrag fallback', {
                callId: this.callId,
                tokenCount: this.relay.tokenCount,
                endpoints: this.relay.endpoints.length
            });
        }
        const missingRelayFields = [
            ...(!this.relay.token && !this.relay.endpoints.some(endpoint => endpoint.token) && !hasAuthToken
                ? ['token/auth_token']
                : []),
            ...(!this.relay.keyText ? ['key'] : [])
        ];
        if (missingRelayFields.length) {
            throw new Boom(`call: relay ack missing ${missingRelayFields.join('/')}`, { statusCode: 502 });
        }
        let werift;
        try {
            const specifier = 'werift';
            werift = (await import(/* @vite-ignore */ specifier));
        }
        catch (err) {
            throw new Boom(`call: werift is required for call transport but could not be loaded (${err instanceof Error ? err.message : String(err)}). Install it with: npm install werift`, { statusCode: 500 });
        }
        this.log.info('werift loaded for call transport', { callId: this.callId });
        // Public reference: one peer connection per IPv4 relay IN PARALLEL
        // (ack order = ascending c2r_rtt, primary first), connect port 3480
        // in web mode regardless of the ack port (3478 only for one known
        // edge address). Sequential 10 s attempts starve the call: edge
        // relays may never answer while a later FNA relay would open in ~1 s.
        const ipv4 = this.relay.endpoints.filter(endpoint => !endpoint.ipv6);
        const pool = ipv4.length ? ipv4 : this.relay.endpoints;
        const seen = new Set();
        const endpoints = pool.filter(endpoint => {
            if (seen.has(endpoint.ip))
                return false;
            seen.add(endpoint.ip);
            return true;
        });
        const webPort = (endpoint) => (endpoint.ip === '157.240.24.133' ? 3478 : RELAY_FALLBACK_PORT);
        const waves = [
            endpoints.map(endpoint => ({ endpoint, port: webPort(endpoint) })),
            endpoints
                .filter(endpoint => endpoint.port !== webPort(endpoint))
                .map(endpoint => ({ endpoint, port: endpoint.port })),
            endpoints
                .filter(endpoint => webPort(endpoint) !== 3478 && endpoint.port !== 3478)
                .map(endpoint => ({ endpoint, port: 3478 }))
        ];
        let lastError;
        for (let wave = 0; wave < waves.length; wave++) {
            const attempts = waves[wave];
            if (!attempts.length || this.ended)
                continue;
            this.log.info('relay transport wave starting', {
                callId: this.callId,
                wave: wave + 1,
                attempts: attempts.length,
                ports: attempts.map(a => a.port),
                relayNames: attempts.map(a => a.endpoint.relayName ?? null)
            });
            const results = await Promise.allSettled(attempts.map(async ({ endpoint, port }) => {
                this.log.info('relay transport attempt', {
                    callId: this.callId,
                    relayName: endpoint.relayName,
                    port,
                    ackPort: endpoint.port,
                    ipv6: endpoint.ipv6,
                    isFna: !!endpoint.isFna,
                    authTokenId: endpoint.authTokenId ?? null,
                    tokenId: endpoint.tokenId ?? null,
                    hasEndpointToken: !!endpoint.token,
                    hasEndpointAuthToken: !!endpoint.authToken,
                    ufragLength: (endpoint.authToken ?? this.relay?.authToken ?? endpoint.token ?? this.relay?.token ?? Buffer.alloc(0)).toString('base64').length,
                    pwdLength: this.relay?.keyText?.length ?? 0
                });
                const opened = await this.tryTransportEndpoint(werift.RTCPeerConnection, endpoint, port);
                return { ...opened, endpoint, port };
            }));
            const allocated = results
                .filter((r) => r.status === 'fulfilled')
                .map(r => r.value);
            for (const result of results) {
                if (result.status === 'rejected') {
                    lastError = result.reason instanceof Error ? result.reason : new Error(String(result.reason));
                }
            }
            if (allocated.length && !this.ended) {
                // Rank allocated relays and select ONE uplink/advertised route
                // (audible v65/v66 shape). Keep the rest open but unadvertised
                // as fallback: v68 proved the first relay can black-hole
                // (zero downlink, phone stuck connecting), while v69 proved
                // advertising/broadcasting on all + closing losers on first
                // downlink can connect yet stay silent. Single selection +
                // no duplicate RTP + rotation only when downlink is absent
                // avoids both failure modes.
                const ranked = [...allocated].sort((a, b) => (a.allocateRttMs ?? 9999) + (a.endpoint.c2rRtt ?? 0) -
                    ((b.allocateRttMs ?? 9999) + (b.endpoint.c2rRtt ?? 0)));
                this.allocatedTransports = ranked;
                const primary = ranked[0];
                this.selectedTransport = primary;
                this.pc = primary.pc;
                this.dc = primary.dc;
                this.winningEndpoint = primary.endpoint;
                this.winningPort = primary.port;
                this.relayReady = true;
                this.log.info('relay transport ready (allocate ok)', {
                    callId: this.callId,
                    relayName: primary.endpoint.relayName,
                    port: primary.port,
                    wave: wave + 1,
                    allocatedTransports: ranked.map(t => `${t.endpoint.relayName ?? '?'}:${t.port}`),
                    selectedTransport: `${primary.endpoint.relayName ?? '?'}:${primary.port}`,
                    winnerSelected: false
                });
                this.startKeepalive();
                this.startAudioPacer();
                void this.sendRelayLatency();
                this.scheduleRouteFallback();
                if (this.connected)
                    this.startMedia();
                return;
            }
            this.log.warn('relay transport wave failed', {
                callId: this.callId,
                wave: wave + 1,
                err: lastError?.message
            });
        }
        throw lastError ?? new Boom('call: all relay transport attempts failed', { statusCode: 502 });
    }
    async tryTransportEndpoint(RTCPeerConnection, endpoint, port) {
        const pc = new RTCPeerConnection({ iceServers: [] });
        const dc = pc.createDataChannel('pre-negotiated', {
            negotiated: true,
            id: 0,
            ordered: false,
            maxRetransmits: 0,
            priority: 'high'
        });
        const transport = { pc, dc, endpoint, port, allocated: false, sdesSent: false };
        this.transportAttempts.push(transport);
        const stateLog = (kind, state) => this.log.info('relay transport state', {
            callId: this.callId,
            relayName: endpoint.relayName,
            port,
            kind,
            state: state ?? null,
            iceConnectionState: pc.iceConnectionState ?? null,
            connectionState: pc.connectionState ?? null,
            signalingState: pc.signalingState ?? null,
            dtlsState: pc.dtlsTransports?.[0]?.state ?? null,
            dcReadyState: dc.readyState ?? null
        });
        try {
            pc.iceConnectionStateChange?.subscribe(state => stateLog('ice', state));
        }
        catch { /* ignore */ }
        try {
            pc.connectionStateChange?.subscribe(state => stateLog('connection', state));
        }
        catch { /* ignore */ }
        try {
            pc.signalingStateChange?.subscribe(state => stateLog('signaling', state));
        }
        catch { /* ignore */ }
        pc.oniceconnectionstatechange = () => stateLog('ice-callback', pc.iceConnectionState);
        pc.onconnectionstatechange = () => stateLog('connection-callback', pc.connectionState);
        const opened = new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                stateLog('dc-open-timeout', dc.readyState);
                reject(new Error(`data channel open timeout relay=${endpoint.relayName ?? '?'} port=${port} ice=${pc.iceConnectionState ?? '?'} conn=${pc.connectionState ?? '?'} dtls=${pc.dtlsTransports?.[0]?.state ?? '?'}`));
            }, 12000);
            const onOpen = () => {
                clearTimeout(timer);
                resolve();
            };
            dc.onopen = onOpen;
            dc.onOpen?.subscribe(onOpen);
            if (dc.readyState === 'open')
                onOpen();
        });
        const onMessage = (data) => {
            this.handleDataChannelMessage(data, transport);
        };
        dc.onmessage = event => onMessage(event.data);
        dc.onMessage?.subscribe(onMessage);
        try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await Promise.race([
                new Promise(resolve => {
                    if (!pc.iceGatheringState || pc.iceGatheringState === 'complete')
                        resolve();
                    else {
                        pc.onicegatheringstatechange = () => {
                            if (pc.iceGatheringState === 'complete')
                                resolve();
                        };
                    }
                }),
                sleep(2000)
            ]);
            const localSdp = pc.localDescription?.sdp ?? offer.sdp ?? '';
            await pc.setRemoteDescription({ type: 'answer', sdp: this.buildRemoteAnswerSdp(localSdp, endpoint, port) });
            stateLog('remote-answer-set', pc.signalingState);
            await opened;
            this.log.info('data channel open, sending STUN allocate', {
                callId: this.callId,
                relayName: endpoint.relayName,
                port
            });
            await this.allocateRelay(transport);
            return transport;
        }
        catch (err) {
            try {
                pc.close();
            }
            catch { /* ignore */ }
            throw err;
        }
    }
    allocateRelay(transport) {
        const { endpoint, dc } = transport;
        return new Promise((resolve, reject) => {
            const deadline = Date.now() + 10000;
            let settled = false;
            const connectionId = deriveConnectionId(endpoint, this.relay?.connId);
            transport.allocateStartedAt = Date.now();
            const sendAllocate = () => {
                if (settled || this.ended)
                    return;
                if (Date.now() > deadline) {
                    settled = true;
                    transport.allocateResolve = undefined;
                    reject(new Error(`STUN allocate timeout (no 0x0103) relay=${endpoint.relayName ?? '?'}`));
                    return;
                }
                try {
                    dc.send(buildStunAllocate({
                        relayToken: endpoint.token ?? this.relay.token ?? endpoint.authToken ?? this.relay.authToken,
                        ssrcs: this.ssrcSlots,
                        connectionId,
                        integrityKey: Buffer.from(this.relay.keyText, 'utf8'),
                        transactionId: randomBytes(12)
                    }));
                }
                catch (err) {
                    settled = true;
                    transport.allocateResolve = undefined;
                    reject(err instanceof Error ? err : new Error(String(err)));
                    return;
                }
                setTimeout(sendAllocate, 500).unref?.();
            };
            // Per-channel resolution: an allocate success on relay A must not
            // mark relay B allocated. The previous global resolver did exactly
            // that under parallel attempts, so the chosen "winner" could be a
            // relay whose own subscription never succeeded.
            transport.allocateResolve = () => {
                if (settled)
                    return;
                settled = true;
                transport.allocated = true;
                transport.allocateRttMs = transport.allocateStartedAt
                    ? Date.now() - transport.allocateStartedAt
                    : undefined;
                transport.allocateResolve = undefined;
                resolve();
            };
            sendAllocate();
        });
    }
    startKeepalive() {
        // Keepalive is a bare 20-byte indication: no attributes, no MI.
        const send = () => {
            if (this.ended)
                return;
            const transports = this.allocatedTransports.length
                ? this.allocatedTransports
                : this.dc
                    ? [{ dc: this.dc }]
                    : [];
            for (const transport of transports) {
                try {
                    transport.dc.send(buildStunMessage(STUN_KEEPALIVE_REQUEST, randomBytes(12), []));
                }
                catch {
                    /* channel closing */
                }
            }
        };
        send();
        this.keepaliveTimer = setInterval(send, 1100);
        this.keepaliveTimer.unref?.();
    }
    /**
     * First downlink media proves the peer can reach us; it does NOT prove
     * that relay is the right uplink route (routes can be asymmetric, and
     * v69 closing every other relay on this signal connected silent).
     * Keep the advertised selected uplink route, keep all relays open for
     * downlink, and stop fallback rotation.
     */
    selectTransportWinner(transport, via) {
        if (this.ended)
            return;
        const first = !this.downlinkSeen;
        this.downlinkSeen = true;
        if (this.routeFallbackTimer)
            clearTimeout(this.routeFallbackTimer);
        this.routeFallbackTimer = undefined;
        if (!first || this.transportWinnerSelected)
            return;
        this.transportWinnerSelected = true;
        this.log.info('relay downlink route proven; keeping selected uplink route', {
            callId: this.callId,
            downlinkRelayName: transport.endpoint.relayName,
            downlinkPort: transport.port,
            via,
            selectedTransport: this.selectedTransport
                ? `${this.selectedTransport.endpoint.relayName ?? '?'}:${this.selectedTransport.port}`
                : null,
            allocatedTransports: this.allocatedTransports.map(t => `${t.endpoint.relayName ?? '?'}:${t.port}`)
        });
    }
    /** Rotate the advertised/uplink relay only while downlink is absent. */
    scheduleRouteFallback() {
        if (this.routeFallbackTimer)
            clearTimeout(this.routeFallbackTimer);
        this.routeFallbackTimer = setTimeout(() => {
            this.routeFallbackTimer = undefined;
            if (this.ended || this.downlinkSeen || this.allocatedTransports.length < 2)
                return;
            const idx = this.selectedTransport ? this.allocatedTransports.indexOf(this.selectedTransport) : -1;
            const next = this.allocatedTransports[(idx + 1) % this.allocatedTransports.length];
            this.selectedTransport = next;
            this.pc = next.pc;
            this.dc = next.dc;
            this.winningEndpoint = next.endpoint;
            this.winningPort = next.port;
            this.log.warn('no downlink media yet; rotating selected relay route', {
                callId: this.callId,
                relayName: next.endpoint.relayName,
                port: next.port,
                connected: this.connected
            });
            void this.sendRelayLatency();
            this.scheduleRouteFallback();
        }, 6000);
        this.routeFallbackTimer.unref?.();
    }
    handleDataChannelMessage(data, transport) {
        let buf;
        if (Buffer.isBuffer(data))
            buf = data;
        else if (data instanceof ArrayBuffer)
            buf = Buffer.from(data);
        else if (data instanceof Uint8Array)
            buf = Buffer.from(data);
        else if (typeof data === 'string')
            buf = Buffer.from(data, 'latin1');
        else
            return;
        if (buf.length < 4)
            return;
        const stun = parseStunMessage(buf);
        if (stun) {
            if (stun.type === STUN_ALLOCATE_SUCCESS) {
                this.log.info('STUN allocate success (0x0103)', {
                    callId: this.callId,
                    relayName: transport?.endpoint.relayName,
                    port: transport?.port
                });
                transport?.allocateResolve?.();
            }
            else if (stun.type === STUN_BINDING_REQUEST) {
                this.log.debug('STUN binding request from relay, answering', { callId: this.callId });
                try {
                    ;
                    (transport?.dc ?? this.dc)?.send(buildStunMessage(STUN_BINDING_SUCCESS, stun.transactionId, [], this.relay?.keyText ? Buffer.from(this.relay.keyText, 'utf8') : undefined));
                }
                catch {
                    /* ignore */
                }
            }
            else if (stun.type === STUN_KEEPALIVE_SUCCESS) {
                this.log.debug('STUN keepalive ack (0x0802)', { callId: this.callId });
            }
            else {
                this.log.debug('STUN message from relay', { callId: this.callId, type: stun.type.toString(16) });
            }
            return;
        }
        const version = buf[0] >> 6;
        if (version === 2 && transport)
            this.selectTransportWinner(transport, buf[1] >= 192 && buf[1] <= 208 ? 'rtcp' : 'rtp');
        if (version === 2 && buf[1] >= 192 && buf[1] <= 208) {
            // RTCP (payload types 192-208 in the second octet, marker bit aside)
            const pt = buf[1] & 0x7f;
            if (pt === 72 || buf[1] === 200) {
                const stats = parseRtcpSenderReport(buf);
                if (stats) {
                    const ours = stats.reportBlocks.filter(b => b.ssrc === this.audioSsrc || b.ssrc === this.videoSsrc);
                    this.log.info('downlink RTCP sender report', {
                        callId: this.callId,
                        fromSsrc: stats.ssrc,
                        packetCount: stats.packetCount,
                        octetCount: stats.octetCount,
                        ourReportBlocks: ours
                    });
                }
            }
            else if (buf[1] === 206) {
                this.log.info('downlink RTCP feedback (PLI/FIR); periodic IDR covers keyframe requests', {
                    callId: this.callId
                });
            }
            return;
        }
        if (version === 2) {
            this.downlinkRtpCount++;
            if (this.downlinkRtpCount === 1 || this.downlinkRtpCount % 500 === 0) {
                this.log.info('downlink RTP received', {
                    callId: this.callId,
                    count: this.downlinkRtpCount,
                    pt: buf[1] & 0x7f
                });
            }
        }
    }
    // -- media ------------------------------------------------------------------
    /** Sanitized uplink summary: counts, bytes, TOC histogram, state. No keys. */
    logUplinkStats(phase) {
        if (!this.uplinkPackets && phase !== 'final')
            return;
        // One line on purpose: multi-line objects get truncated in log pulls,
        // hiding the very values (TOC histogram, counts) needed to diagnose.
        const toc = [...this.uplinkTocCounts.entries()].map(([k, v]) => `${k}:${v}`).join(',');
        const firstMs = this.firstMediaPacketAt && this.pacerStartedAt ? this.firstMediaPacketAt - this.pacerStartedAt : -1;
        this.log.info(`uplink audio stats phase=${phase} callId=${this.callId} pt=${AUDIO_PT} ssrcSlot=0 ` +
            `packets=${this.uplinkPackets} silence=${this.uplinkSilencePackets} media=${this.uplinkMediaPackets} ` +
            `payloadBytes=${this.uplinkPayloadBytes} wireBytes=${this.uplinkWireBytes} toc={${toc}} ` +
            `decoded=${this.decodedPacketsTotal} droppedNonStandardToc=${this.droppedNonStandardToc} ` +
            `queue=${this.opusQueue.length} connected=${this.connected} muted=${this.muted} ` +
            `mediaStarted=${this.mediaStarted} firstMediaAfterPacerMs=${firstMs}`);
    }
    sendRtp(params, keys) {
        if (this.ended)
            return false;
        if (!this.selectedTransport && !this.dc)
            return false;
        const packet = protectRtpPacket(params, keys);
        let sent = false;
        // Send each RTP packet exactly once, on the single advertised
        // selected relay (audible v65/v66 shape). v69 duplicate seq/SSRC
        // copies across relays + winner-close connected silent; duplicate
        // SRTP copies can poison receiver replay/jitter handling.
        const targets = this.selectedTransport
            ? [this.selectedTransport]
            : [{ dc: this.dc, sdesSent: true }];
        for (const target of targets) {
            if (!target.sdesSent) {
                target.sdesSent = true;
                try {
                    target.dc.send(buildRtcpSdes(this.audioSsrc, this.callCreator));
                    this.log.debug('sent RTCP SDES before first RTP', { callId: this.callId });
                }
                catch {
                    /* ignore */
                }
            }
            try {
                target.dc.send(packet);
                sent = true;
            }
            catch (err) {
                this.log.warn('failed to send RTP packet', {
                    callId: this.callId,
                    err: err instanceof Error ? err.message : String(err)
                });
            }
        }
        return sent;
    }
    /** Absolute-paced 60 ms audio sender; silence until media starts / while muted. */
    startAudioPacer() {
        if (this.pacerTimer)
            return;
        this.pacerStartedAt = Date.now();
        let nextAt = Date.now() + AUDIO_FRAME_MS;
        const tick = () => {
            if (this.ended)
                return;
            // Resume a backpressured decoder once the queue has drained.
            // Resuming only from the stdout data handler deadlocks: a paused
            // stream emits no further data events, so the tail of long media
            // was never decoded.
            if (this.opusQueue.length < 100)
                this.audioProc?.stdout?.resume();
            let payload = OPUS_SILENCE_FRAME;
            let isMedia = false;
            if (this.connected && !this.muted && this.mediaStarted) {
                const next = this.opusQueue.shift();
                if (next) {
                    payload = next;
                    isMedia = true;
                }
                else if (this.audioEnded)
                    this.onAudioFinished();
            }
            // Marker on the first speech packet of a talk spurt; silence
            // frames before it must not latch the onset.
            const marker = isMedia && !this.speechMarkerSent;
            if (marker)
                this.speechMarkerSent = true;
            const sent = this.sendRtp({
                ssrc: this.audioSsrc,
                seq: this.audioSeq,
                timestamp: this.audioTs,
                payloadType: AUDIO_PT,
                marker,
                payload,
                roc: this.audioRoc
            }, this.audioKeys);
            if (sent) {
                this.uplinkPackets++;
                if (isMedia)
                    this.uplinkMediaPackets++;
                else
                    this.uplinkSilencePackets++;
                this.uplinkPayloadBytes += payload.length;
                this.uplinkWireBytes += 16 + payload.length + 4; // header+ext, payload, WARP tag
                const toc = (payload[0] ?? 0).toString(16).padStart(2, '0');
                this.uplinkTocCounts.set(toc, (this.uplinkTocCounts.get(toc) ?? 0) + 1);
                if (isMedia && !this.firstMediaPacketAt) {
                    this.firstMediaPacketAt = Date.now();
                    this.log.info('first uplink media packet sent', {
                        callId: this.callId,
                        pt: AUDIO_PT,
                        ssrcSlot: 0,
                        toc,
                        payloadBytes: payload.length,
                        marker,
                        queueDepth: this.opusQueue.length
                    });
                }
                if (this.uplinkPackets % 83 === 0)
                    this.logUplinkStats('interval'); // ~every 5 s
            }
            this.audioSeq++;
            if (this.audioSeq > 0xffff) {
                this.audioSeq = 0;
                this.audioRoc++;
            }
            this.audioTs = (this.audioTs + AUDIO_TS_STEP) >>> 0;
            nextAt += AUDIO_FRAME_MS;
            const delay = Math.max(0, nextAt - Date.now());
            if (delay === 0)
                nextAt = Date.now() + AUDIO_FRAME_MS;
            this.pacerTimer = setTimeout(tick, delay);
            this.pacerTimer.unref?.();
        };
        this.pacerTimer = setTimeout(tick, AUDIO_FRAME_MS);
        this.pacerTimer.unref?.();
        this.log.info('audio pacer started (silence frames until accept)', { callId: this.callId });
    }
    onAudioFinished() {
        if (this.ended || !this.audioEnded || this.opusQueue.length)
            return;
        if (this.mediaOpts.loop) {
            this.audioEnded = false;
            this.speechMarkerSent = false;
            this.mediaIndex++;
            this.log.info('media looping', { callId: this.callId, index: this.mediaIndex });
            this.startAudioDecode();
            if (this.videoActive)
                this.startVideoDecode();
            return;
        }
        if (this.mediaOpts.autoEndCall) {
            this.log.info('media finished, auto-ending call', { callId: this.callId });
            void this.finish('media-ended', true);
        }
    }
    startMedia() {
        if (this.mediaStarted || this.ended)
            return;
        this.mediaStarted = true;
        this.speechMarkerSent = false;
        this.log.info('call media starting', {
            callId: this.callId,
            video: this.videoActive,
            audioEncoder: 'opus 48kHz lowdelay 64k constrained-vbr 60ms highpass80',
            ffmpegPath: this.opts.ffmpegPath
        });
        this.emit('item', { index: this.mediaIndex, kind: this.videoActive ? 'video' : 'audio' });
        this.startAudioDecode();
        if (this.videoActive)
            this.startVideoDecode();
    }
    startAudioDecode() {
        this.audioEnded = false;
        const args = buildCallAudioEncodeArgs(this.mediaPath);
        let proc;
        try {
            proc = spawn(this.opts.ffmpegPath, args);
        }
        catch (err) {
            this.emitError(new Error(`failed to spawn ffmpeg for audio: ${err instanceof Error ? err.message : String(err)}`));
            this.audioEnded = true;
            return;
        }
        this.audioProc = proc;
        const parser = new OggPacketParser();
        let stderr = '';
        proc.stderr?.on('data', (d) => (stderr += d.toString()));
        proc.stdout?.on('data', (chunk) => {
            for (const packet of parser.push(chunk)) {
                if (!packet.length || isOpusHeaderPacket(packet))
                    continue;
                this.decodedPacketsTotal++;
                if (isStandardOpusToc(packet)) {
                    this.opusQueue.push(packet);
                }
                else {
                    // A TOC without top bits 11 would be parsed as MLow by the
                    // receiver; send clean silence instead of garbage audio.
                    this.droppedNonStandardToc++;
                    if (this.droppedNonStandardToc === 1) {
                        this.log.warn('dropping non-standard-Opus TOC packet (would route to MLow decoder)', {
                            callId: this.callId,
                            toc: (packet[0] ?? 0).toString(16).padStart(2, '0')
                        });
                    }
                    this.opusQueue.push(OPUS_SILENCE_FRAME);
                }
            }
            if (this.opusQueue.length > 200)
                proc.stdout?.pause();
            else
                proc.stdout?.resume();
        });
        proc.on('error', err => {
            this.emitError(new Error(`ffmpeg audio failed: ${err.message}`));
            this.audioEnded = true;
        });
        proc.on('close', code => {
            if (this.audioProc === proc)
                this.audioProc = undefined;
            this.audioEnded = true;
            if (code && code !== 0 && !this.ended) {
                this.log.warn('ffmpeg audio exited non-zero', { callId: this.callId, code, stderr: stderr.slice(0, 300) });
                if (!this.opusQueue.length)
                    this.emitError(new Error(`ffmpeg audio decode failed (exit ${code})`));
            }
            this.log.info('audio decode finished', {
                callId: this.callId,
                decodedPacketsTotal: this.decodedPacketsTotal,
                queuedPackets: this.opusQueue.length,
                droppedNonStandardToc: this.droppedNonStandardToc
            });
        });
    }
    startVideoDecode() {
        const height = parseResolutionHeight(this.resolution) ?? 360;
        const evenHeight = height % 2 === 0 ? height : height - 1;
        const args = [
            '-v',
            'error',
            '-re',
            '-i',
            this.mediaPath,
            '-an',
            '-vf',
            `scale=-2:${evenHeight},fps=30`,
            '-c:v',
            'libx264',
            '-profile:v',
            'baseline',
            '-pix_fmt',
            'yuv420p',
            '-g',
            '60',
            '-keyint_min',
            '60',
            '-sc_threshold',
            '0',
            '-x264-params',
            'repeat-headers=1:aud=1',
            '-f',
            'h264',
            'pipe:1'
        ];
        let proc;
        try {
            proc = spawn(this.opts.ffmpegPath, args);
        }
        catch (err) {
            this.handleVideoFailure(err instanceof Error ? err : new Error(String(err)));
            return;
        }
        this.videoProc = proc;
        const parser = new AnnexBParser();
        let currentAu = [];
        let stderr = '';
        const flushAu = () => {
            if (!currentAu.length)
                return;
            const au = currentAu;
            currentAu = [];
            this.sendVideoAccessUnit(au);
        };
        proc.stderr?.on('data', (d) => (stderr += d.toString()));
        proc.stdout?.on('data', (chunk) => {
            for (const nal of parser.push(chunk)) {
                const nalType = nal[0] & 0x1f;
                if (nalType === 9)
                    flushAu(); // AUD starts a new access unit
                else
                    currentAu.push(nal);
            }
        });
        proc.on('error', err => this.handleVideoFailure(err));
        proc.on('close', code => {
            if (this.videoProc === proc)
                this.videoProc = undefined;
            for (const nal of parser.flush()) {
                if ((nal[0] & 0x1f) !== 9)
                    currentAu.push(nal);
            }
            flushAu();
            if (code && code !== 0 && !this.ended && this.videoActive) {
                this.handleVideoFailure(new Error(`ffmpeg video exited ${code}: ${stderr.slice(0, 200)}`));
            }
        });
        this.log.info('video decode started (H.264 PT97, IDR every 2s)', { callId: this.callId, height: evenHeight });
    }
    handleVideoFailure(err) {
        if (this.ended)
            return;
        if (this.mediaOpts.autoDowngrade) {
            this.downgrade(`video failed: ${err.message}`);
        }
        else {
            this.emitError(err);
        }
    }
    sendVideoAccessUnit(nals) {
        if (this.ended || !this.videoActive || !this.relayReady)
            return;
        const timestamp = (this.videoFrame * (VIDEO_CLOCK / 30)) >>> 0;
        this.videoFrame++;
        for (const { payload, marker } of packetizeH264AccessUnit(nals, 1200)) {
            this.sendRtp({
                ssrc: this.videoSsrc,
                seq: this.videoSeq,
                timestamp,
                payloadType: VIDEO_PT,
                marker,
                payload,
                roc: this.videoRoc
            }, this.videoKeys);
            this.videoSeq++;
            if (this.videoSeq > 0xffff) {
                this.videoSeq = 0;
                this.videoRoc++;
            }
        }
    }
}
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
export const makeCallEngine = (sock, opts = {}) => {
    if (!sock || typeof sock.sendNode !== 'function' || typeof sock.query !== 'function') {
        throw new Boom('makeCallEngine: sock with sendNode() and query() is required', { statusCode: 400 });
    }
    if (!sock.ws || typeof sock.ws.on !== 'function') {
        throw new Boom('makeCallEngine: sock.ws (EventEmitter with CB:call) is required', { statusCode: 400 });
    }
    if (!sock.signalRepository || typeof sock.signalRepository.encryptMessage !== 'function') {
        throw new Boom('makeCallEngine: sock.signalRepository.encryptMessage is required', { statusCode: 400 });
    }
    const log = makeLog(opts.logger ?? sock.logger);
    const maxConcurrent = opts.maxConcurrentCalls ?? 4;
    const active = new Map();
    let engineEnded = false;
    const onCallStanza = (node) => {
        const child = getAllBinaryNodeChildren(node)[0];
        if (!child)
            return;
        const callId = child.attrs['call-id'];
        if (!callId)
            return;
        const session = active.get(callId);
        if (!session)
            return;
        void session.handleCallStanza(child, node.attrs['from'] || child.attrs['from'] || '').catch(err => {
            session.emitError(err instanceof Error ? err : new Error(String(err)));
        });
    };
    sock.ws.on('CB:call', onCallStanza);
    const call = async (phoneOrJid, mediaPath, resolution, options = {}) => {
        if (engineEnded)
            throw new Boom('call engine has ended', { statusCode: 400 });
        if (active.size >= maxConcurrent) {
            throw new Boom(`call: max concurrent calls reached (${maxConcurrent})`, { statusCode: 429 });
        }
        if (!mediaPath || typeof mediaPath !== 'string') {
            throw new Boom('call: mediaPath is required', { statusCode: 400 });
        }
        if (!existsSync(mediaPath)) {
            throw new Boom(`call: media file not found: ${mediaPath}`, { statusCode: 400 });
        }
        const me = sock.authState?.creds?.me;
        if (!me?.id) {
            throw new Boom('call: sock.authState.creds.me.id is required (socket not paired?)', { statusCode: 401 });
        }
        let callCreator;
        if (me.lid) {
            callCreator = deviceQualifiedLid(me.lid, jidDecode(me.id)?.device ?? 0);
        }
        else {
            log.warn('authState.creds.me.lid missing; deriving call-creator from me.id (may be rejected by server)');
            callCreator = deviceQualifiedLid(me.id);
        }
        let calleeJid = normalizeCalleeJid(phoneOrJid);
        log.info('call starting', {
            to: maskJid(calleeJid),
            ffmpegPath: opts.ffmpegPath || 'ffmpeg',
            ffprobePath: opts.ffprobePath || 'ffprobe'
        });
        // WhatsApp call offers are addressed to the peer's bare LID, not the
        // phone-number JID. Resolve PN -> LID when the socket can; a failed
        // lookup keeps the PN JID so the failure stays visible in ack logs.
        if (calleeJid.endsWith('@s.whatsapp.net') && sock.signalRepository.lidMapping?.getLIDForPN) {
            try {
                const lid = await sock.signalRepository.lidMapping.getLIDForPN(calleeJid);
                const decodedLid = lid ? jidDecode(lid) : undefined;
                if (decodedLid?.user) {
                    calleeJid = `${decodedLid.user}@lid`;
                    log.info('callee LID resolved for call offer', { to: maskJid(calleeJid) });
                }
                else {
                    log.warn('callee LID lookup returned no LID; using phone-number JID for call offer', {
                        to: maskJid(calleeJid)
                    });
                }
            }
            catch (err) {
                log.warn('callee LID lookup failed; using phone-number JID for call offer', {
                    to: maskJid(calleeJid),
                    err: err instanceof Error ? err.message : String(err)
                });
            }
        }
        const probe = await probeMedia(opts.ffprobePath || 'ffprobe', mediaPath);
        log.info('call media probed', {
            hasAudio: probe.hasAudio,
            hasVideo: probe.hasVideo,
            durationSec: probe.durationSec
        });
        const video = !!options.video || probe.hasVideo;
        if (video && !probe.hasVideo && options.video) {
            log.warn('video requested but media has no video stream; sending video offer anyway', { mediaPath });
        }
        // Resolve callee devices + assert Signal sessions.
        let deviceJids = [];
        if (sock.getUSyncDevices) {
            try {
                const devices = await sock.getUSyncDevices([calleeJid], true, false);
                deviceJids = devices.map(d => (typeof d === 'string' ? d : d.jid)).filter(Boolean);
            }
            catch (err) {
                log.warn('getUSyncDevices failed; falling back to callee JID', {
                    err: err instanceof Error ? err.message : String(err)
                });
            }
        }
        else {
            log.warn('sock.getUSyncDevices missing; addressing callee JID directly');
        }
        if (!deviceJids.length)
            deviceJids = [calleeJid];
        deviceJids = Array.from(new Set(deviceJids));
        // Hosted companion devices (hosted / hosted.lid) call offer par
        // foran reject bhej sakte hain (live 2026-12-08: reject
        // :99@hosted.lid se ~350ms mein) jis se asal phone ring hi
        // nahi hota. Inhein destination se hatao; primary + aam
        // companion devices rehte hain. Sirf hosted hon to sab rakho.
        const nonHosted = deviceJids.filter(jid => {
            const server = jidDecode(jid)?.server || '';
            return server !== 'hosted' && server !== 'hosted.lid';
        });
        if (nonHosted.length && nonHosted.length < deviceJids.length) {
            log.info('excluding hosted companion devices from call offer destinations', {
                excluded: deviceJids.length - nonHosted.length,
                remaining: nonHosted.length
            });
            deviceJids = nonHosted;
        }
        log.info('callee devices resolved for call', {
            to: maskJid(calleeJid),
            devices: deviceJids.length,
            deviceServers: deviceJids.map(jid => jidDecode(jid)?.server),
            deviceIds: deviceJids.map(jid => jidDecode(jid)?.device ?? 0)
        });
        if (sock.assertSessions) {
            log.info('asserting Signal sessions for call devices', { devices: deviceJids.length });
            await sock.assertSessions(deviceJids);
            log.info('Signal sessions asserted for call devices', { devices: deviceJids.length });
        }
        else {
            log.warn('sock.assertSessions missing; encrypting without session assertion');
        }
        const callId = randomBytes(16).toString('hex').toUpperCase();
        const callKey = randomBytes(32);
        // Call-key plaintext: WA Message protobuf { call: { callKey } } with the
        // standard random padding applied exactly once (encodeWAMessage).
        const plaintext = encodeWAMessage({ call: { callKey } });
        const destinations = [];
        for (const jid of deviceJids) {
            const { type, ciphertext } = await sock.signalRepository.encryptMessage({ jid, data: plaintext });
            destinations.push({ jid, type, ciphertext });
        }
        if (!destinations.length)
            throw new Boom('call: no callee devices to encrypt for', { statusCode: 502 });
        log.info('call key encrypted for callee devices', {
            destinations: destinations.length,
            types: destinations.map(destination => destination.type)
        });
        let deviceIdentity;
        if (destinations.some(d => d.type === 'pkmsg')) {
            const account = sock.authState.creds.account;
            if (account) {
                deviceIdentity = encodeSignedDeviceIdentity(account, true);
            }
            else {
                log.warn('pkmsg destination but authState.creds.account missing; omitting device-identity');
            }
        }
        const session = new CallSession({
            sock,
            opts,
            log,
            callId,
            callKey,
            calleeJid,
            callCreator,
            mediaPath,
            resolution,
            mediaOpts: options,
            video,
            onEnded: s => active.delete(s.callId)
        });
        active.set(callId, session);
        try {
            await session.sendOffer(destinations, deviceIdentity);
        }
        catch (err) {
            const error = err instanceof Error ? err : new Error(String(err));
            session.emitError(error);
            active.delete(callId);
            await session.finish('error', false, error.message).catch(() => undefined);
            throw err;
        }
        return session;
    };
    const hangup = async (callId) => {
        const session = active.get(callId);
        if (session)
            await session.hangup();
    };
    const end = async (force = false) => {
        engineEnded = true;
        const sessions = Array.from(active.values());
        await Promise.all(sessions.map(s => s.finish('engine-end', !force).catch(() => undefined)));
        active.clear();
        if (sock.ws.off)
            sock.ws.off('CB:call', onCallStanza);
        else if (sock.ws.removeListener)
            sock.ws.removeListener('CB:call', onCallStanza);
        log.info('call engine ended', { callsClosed: sessions.length });
    };
    return { call, hangup, end };
};
//# sourceMappingURL=call.js.map