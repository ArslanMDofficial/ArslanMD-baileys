<div align="center">

# 🌟 ArslanMD-Baileys

### *The premium WhatsApp Web library — native buttons, tap-to-select lists, carousels & article cards that actually render.*

[![npm version](https://img.shields.io/npm/v/arslanmd-baileys?style=for-the-badge&logo=npm&color=CB3837)](https://www.npmjs.com/package/arslanmd-baileys)
[![GitHub](https://img.shields.io/badge/GitHub-ArslanMD--Baileys-181717?style=for-the-badge&logo=github)](https://github.com/ArslanMDofficial/arslanmd-baileys)
[![License: Proprietary](https://img.shields.io/badge/License-Proprietary-red.svg?style=for-the-badge)](LICENSE)
[![Tests](https://img.shields.io/badge/Tests-445%2F445%20passing-brightgreen?style=for-the-badge)](https://github.com/ArslanMDofficial/arslanmd-baileys)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/Node-%3E%3D20-339933?style=for-the-badge&logo=node.js)](https://nodejs.org/)
[![Baileys base](https://img.shields.io/badge/Baileys-v7.0.0--rc14-25D366?style=for-the-badge)](https://github.com/WhiskeySockets/Baileys)

**Built on official Baileys `v7.0.0-rc14` — every stock feature works, plus the interactive
features WhatsApp bots actually need, written as original code by Arslan-MD.**

*Made with ❤️ by **Arslan-MD** — for the Arslan-MD bot and every developer building on it.*

</div>

---

## ✨ What is ArslanMD-Baileys?

**ArslanMD-Baileys** is a standalone TypeScript library for the WhatsApp Web protocol. It speaks
the binary Noise/protobuf protocol directly — no browser, no Selenium. It is built on the official
[Baileys](https://github.com/WhiskeySockets/Baileys) (`v7.0.0-rc14`) and adds the premium layer
on top, written as **original code** by Arslan-MD.

Stock Baileys gives you the protocol. ArslanMD-Baileys gives you the **premium experience**:

| Feature | What it does |
|---|---|
| 🔘 **Native Buttons** | Quick-reply buttons that render in **DM and groups** |
| 👆 **Tap-to-Select Lists** | `single_select` picker — tap a row, get the `id` back |
| 🎠 **Carousel** | Swipeable interactive cards with image + buttons |
| 📰 **Article Cards** | Rich link-preview cards that never throw |
| 📱 **Android Phone Identity** | `Browsers.androidPhone()` — the identity WhatsApp trusts |
| 👁️ **View-Once Support** | View-once media is delivered to the socket (via Android identity) |
| ✅ **Status Seen / React** | Stock Baileys paths, documented and working |
| 🎭 **Sticker React** | React to any message with a sticker — `reactWithSticker()` + auto mode |
| 🔒 **Everything in stock Baileys** | Messages, groups, newsletters, calls, auth — all included |

### ArslanMD-Baileys vs stock Baileys

| | Stock Baileys `rc14` | ArslanMD-Baileys |
|---|---|---|
| Send text / media / polls / reactions | ✅ | ✅ |
| Groups, newsletters, calls, auth | ✅ | ✅ |
| `sendButtons` (legacy, DM-safe) | ❌ | ✅ |
| `sendList` (tap-to-select) | ❌ | ✅ |
| `sendCarousel` | ❌ | ✅ |
| `sendArticleCard` (never throws) | ❌ | ✅ |
| `Browsers.androidPhone()` | ❌ | ✅ |
| View-once media delivery | ⚠️ Identity-dependent | ✅ With Android identity |
| Tests | — | ✅ 445/445 passing |

> **Standalone repository.** This is Arslan-MD's own repository — built independently, not copied
> from anyone else's Baileys. The ArslanMD features in this repo are original code, written for the
> Arslan-MD bot. No code was copied from any other Baileys variant.

---

## 🔍 Transparency — No Hidden Behavior

**This library does nothing on your account by itself.** It never follows any
WhatsApp channel, reacts to any post, or sends any message unless **your own
code** calls the method that does it.

- `sock.newsletterFollow(jid)` / `sock.newsletterReactMessage(...)` run **only**
  when you call them, with the channel/post **you** choose.
- The automatic helpers (`statusAutoSeen`, `statusAutoReact`,
  `stickerAutoReact`, `autoAndroidIdentity`, `viewOnceCache`) are all
  **opt-in and default OFF** — nothing turns on silently.
- There is no built-in channel, no default follow target, and no telemetry.

### Example — follow/react only when you ask

```ts
// Nothing happens until your code runs these lines:
await sock.newsletterFollow('120363000000000000@newsletter') // your chosen channel
await sock.newsletterReactMessage('120363000000000000@newsletter', postServerId, '❤️')
```

> **v1.1.0 note:** Earlier versions (1.0.1–1.0.9) contained an automatic
> channel follow/react behaviour that was not clearly documented. It has been
> **completely removed** in 1.1.0 — the code, its config option, and its
> default target are all gone.

### Console Banner

When your bot starts and creates its first socket, the ArslanMD-Baileys
banner is printed to the console once per process. It is only a startup
banner — it does not connect anywhere, send anything, or change any
WhatsApp behaviour.

```ts
import makeWASocket from 'arslanmd-baileys'

// Creating the socket prints the ArslanMD-Baileys banner in your console:
const sock = makeWASocket({ auth: state })
```

---

## 📦 Installation

### From npm

```bash
npm install arslanmd-baileys
```

### From GitHub

```bash
npm install github:ArslanMDofficial/arslanmd-baileys
```

### Requirements

- **Node.js ≥ 20**
- **TypeScript 5.x** (if you build from source)

### Build from source

```bash
git clone https://github.com/ArslanMDofficial/arslanmd-baileys.git
cd arslanmd-baileys
corepack enable
yarn install
yarn build
yarn test
```

---

## 🚀 Quick Start

Connect with a pairing code, send a message, listen for replies:

```ts
import makeWASocket, {
	Browsers,
	DisconnectReason,
	fetchLatestBaileysVersion,
	useMultiFileAuthState
} from 'arslanmd-baileys'
import { Boom } from '@hapi/boom'

async function start() {
	const { state, saveCreds } = await useMultiFileAuthState('baileys_auth_info')
	const { version } = await fetchLatestBaileysVersion()

	const sock = makeWASocket({
		version,
		auth: state,
		// 👇 Android Phone identity — WhatsApp delivers view-once media to it
		browser: Browsers.androidPhone('Chrome')
	})

	sock.ev.on('creds.update', saveCreds)

	// Link the number (run once, enter the code on the phone)
	if (!sock.authState.creds.registered) {
		const code = await sock.requestPairingCode('923001234567')
		console.log('Pairing code:', code)
	}

	sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
		if (connection === 'close') {
			const shouldReconnect =
				(lastDisconnect?.error as Boom)?.output?.statusCode !== DisconnectReason.loggedOut
			if (shouldReconnect) start()
		} else if (connection === 'open') {
			console.log('✅ Connected to WhatsApp')
		}
	})

	sock.ev.on('messages.upsert', async ({ messages }) => {
		const msg = messages[0]
		if (!msg.message || msg.key.fromMe) return
		const text = msg.message.conversation || msg.message.extendedTextMessage?.text || ''

		if (text === '.ping') {
			await sock.sendMessage(msg.key.remoteJid!, { text: '🏓 Pong!' })
		}

		if (text === '.menu') {
			await sock.sendButtons(msg.key.remoteJid!, {
				text: 'Choose an option below 👇',
				title: 'Arslan-MD',
				footer: 'Powered by Arslan-MD',
				buttons: [
					{ id: 'ping', text: '⚡ Ping' },
					{ id: 'owner', text: '👑 Owner' }
				]
			})
		}
	})
}

start()
```

---

## 🔘 Native Buttons — `sendButtons`

Quick-reply buttons using the **legacy `buttonsMessage` format** — the shape WhatsApp renders in
**DM and groups**. No media? The title, subtitle and thumbnail ride on a location header. Add an
image, video or document and the header switches to media automatically.

```ts
await sock.sendButtons('923001234567@s.whatsapp.net', {
	text: 'Choose an option below 👇',
	title: 'Arslan-MD',
	subtitle: 'Premium Bot',
	footer: 'Powered by Arslan-MD',
	buttons: [
		{ id: 'menu', text: '📋 Menu' },
		{ id: 'ping', text: '⚡ Ping' },
		{ id: 'owner', text: '👑 Owner' }
	]
})

// With an image header
await sock.sendButtons('1203630xxxx@g.us', {
	text: 'Pick one:',
	title: 'Arslan-MD',
	buttons: [{ id: 'yes', text: '✅ Yes' }, { id: 'no', text: '❌ No' }],
	image: { url: 'https://example.com/banner.jpg' }
})
```

**When a user taps a button**, you receive a `buttonsResponseMessage` with the `selectedButtonId`:

```ts
sock.ev.on('messages.upsert', async ({ messages }) => {
	const msg = messages[0]
	const selected = msg.message?.buttonsResponseMessage?.selectedButtonId
	if (selected === 'menu') {
		// ...send the menu
	}
})
```

### `ButtonsMessageOptions`

| Field | Type | Required | Description |
|---|---|---|---|
| `text` | `string` | ✅ | Main body text |
| `title` | `string` | — | Title in the header (no-media messages) |
| `subtitle` | `string` | — | Address line in the header (no-media messages) |
| `thumbnail` | `Buffer` | — | Thumbnail in the header (no-media messages) |
| `footer` | `string` | — | Footer text |
| `buttons` | `{ id: string; text: string }[]` | ✅ | At least 1 button (max 3 recommended) |
| `image` | `WAMediaUpload` | — | Header image (switches header to IMAGE) |
| `video` | `WAMediaUpload` | — | Header video (switches header to VIDEO) |
| `document` | `WAMediaUpload` | — | Header document (switches header to DOCUMENT) |
| `contextInfo` | `proto.IContextInfo` | — | Quoted message / mentions / forwarding info |

> **Rendering:** legacy `buttonsMessage` renders in **DM and groups**. This is the DM-safe path —
> if you need buttons in a 1:1 DM, use `sendButtons`.

---

## 👆 Tap-to-Select List — `sendList`

A tap-to-select picker: one button opens a list of sections and rows. The user taps a row and you
get its `id` back. Sent as a `single_select` native-flow button inside an `interactiveMessage`.

```ts
await sock.sendList('1203630xxxx@g.us', {
	text: 'Pick a category 👇',
	title: 'Arslan-MD Menu',
	buttonText: 'Open List',
	footer: 'Powered by Arslan-MD',
	sections: [
		{
			title: 'Downloads',
			rows: [
				{ title: '🎵 Song', description: 'Download audio', id: 'song' },
				{ title: '🎬 Video', description: 'Download video', id: 'video' }
			]
		},
		{
			title: 'Tools',
			rows: [
				{ title: '🖼️ Sticker', description: 'Make a sticker', id: 'sticker' },
				{ title: '🔤 Fonts', description: 'Stylish text', id: 'fonts' }
			]
		}
	]
})
```

**When a user taps a row**, you receive a `listResponseMessage` with the `singleSelectReply`:

```ts
sock.ev.on('messages.upsert', async ({ messages }) => {
	const msg = messages[0]
	const picked = msg.message?.listResponseMessage?.singleSelectReply?.selectedRowId
	if (picked === 'song') {
		// ...handle the song pick
	}
})
```

### `ListMessageOptions`

| Field | Type | Required | Description |
|---|---|---|---|
| `text` | `string` | ✅ | Main body text |
| `title` | `string` | — | Header title |
| `buttonText` | `string` | ✅ | Text on the picker button |
| `footer` | `string` | — | Footer text |
| `sections` | `{ title?: string; rows: { header?: string; title: string; description?: string; id: string }[] }[]` | ✅ | At least 1 section |
| `contextInfo` | `proto.IContextInfo` | — | Quoted message / mentions / forwarding info |

> **Rendering:** `sendList` uses the native-flow `single_select` button, which WhatsApp renders
> in **groups**. In plain 1:1 DM, native-flow lists are **not guaranteed to render** — use
> `sendButtons` for DM. There is no legacy list send path; the code sends the same payload to any
> JID and lets WhatsApp decide how to render it.

---

## 🎠 Carousel — `sendCarousel`

Swipeable interactive cards — each card has an optional image, title, body, footer and its own
buttons. Sent as an `interactiveMessage.carouselMessage`.

```ts
await sock.sendCarousel('1203630xxxx@g.us', {
	cards: [
		{
			image: { url: 'https://example.com/poster-1.jpg' },
			title: 'Jawan 2',
			body: 'Action • 2026 • 1080p',
			footer: 'Tap to download',
			buttons: [{ buttonId: 'dl-1', buttonText: { displayText: '⬇️ Download' } }]
		},
		{
			image: { url: 'https://example.com/poster-2.jpg' },
			title: 'Movie Two',
			body: 'Drama • 2025 • 720p',
			footer: 'Tap to download',
			buttons: [{ buttonId: 'dl-2', buttonText: { displayText: '⬇️ Download' } }]
		}
	]
})
```

**When a user taps a carousel button**, you receive an `interactiveResponseMessage` — the tapped
button's id is inside `nativeFlowResponseMessage.paramsJson`:

```ts
sock.ev.on('messages.upsert', async ({ messages }) => {
	const msg = messages[0]
	const params = msg.message?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson
	if (params) {
		const { id } = JSON.parse(params)
		// `id` is the buttonId you set on the card, e.g. 'dl-1'
	}
})
```

### `CarouselMessageOptions`

| Field | Type | Required | Description |
|---|---|---|---|
| `cards` | `CarouselCardOptions[]` | ✅ | At least 1 card |
| `card.image` | `WAMediaUpload` | — | Card image (uploaded before send) |
| `card.title` | `string` | — | Card title |
| `card.body` | `string` | ✅ | Card body text |
| `card.footer` | `string` | — | Card footer |
| `card.buttons` | `InteractiveButton[]` | — | Per-card buttons |

> **Rendering:** carousel uses the native-flow interactive path — same rendering rules as
> `sendList` (groups render it; DM is not guaranteed).

---

## 📰 Article Card — `sendArticleCard`

A rich link-preview card (bot name as the title, up to 120 characters of preview) — the same card
style bots use for menus, results and announcements. It **never throws**: if the link-preview
send fails it falls back to plain text, and if that fails it returns `undefined`.

```ts
await sock.sendArticleCard('923001234567@s.whatsapp.net', {
	title: 'Arslan-MD',
	body: 'Welcome to Arslan-MD — the premium WhatsApp bot. Type .menu to see everything.',
	botName: 'Arslan-MD',
	sourceUrl: 'https://example.com'
})
```

### `ArticleCardOptions`

| Field | Type | Required | Description |
|---|---|---|---|
| `title` | `string` | — | Card title (defaults to bot name) |
| `body` | `string` | ✅ | Card body / preview text |
| `thumbnail` | `Buffer` | — | Card thumbnail |
| `sourceUrl` | `string` | — | URL the preview links to (**no default link** — only set when you provide it; omitted otherwise) |
| `botName` | `string` | — | Name shown as the card title (defaults to `ᴀʀꜱʟᴀɴ-ᴍᴅ`) |

> **Rendering:** in `@lid` chats WhatsApp never renders interactive messages (live-verified), so
> the link-preview card is the whole reply there. In normal chats and groups the card renders as
> a link preview with the bot name as its title.

---

## 💻 Code Examples — Every Feature

A working snippet for **every feature** in this library — even the small ones. The interactive
features (`sendButtons`, `sendList`, `sendCarousel`, `sendArticleCard`) have their own sections
above; this section covers everything else.

### 💬 Text message

```ts
await sock.sendMessage('923001234567@s.whatsapp.net', { text: 'Hello from ArslanMD-Baileys!' })
```

### 🖼️ Image

```ts
// From a URL
await sock.sendMessage(jid, {
	image: { url: 'https://example.com/photo.jpg' },
	caption: 'Look at this!'
})

// From a file on disk
import { readFileSync } from 'fs'
await sock.sendMessage(jid, { image: readFileSync('./photo.jpg'), caption: 'From disk' })
```

### 🎬 Video

```ts
await sock.sendMessage(jid, {
	video: { url: 'https://example.com/clip.mp4' },
	caption: 'Watch this'
})

// Send as a GIF (looping, no sound)
await sock.sendMessage(jid, {
	video: { url: 'https://example.com/clip.mp4' },
	gifPlayback: true
})
```

### 🎵 Audio / voice note

```ts
// Normal audio file
await sock.sendMessage(jid, {
	audio: { url: 'https://example.com/song.mp3' },
	mimetype: 'audio/mp4'
})

// Voice note (plays in the voice-note player)
await sock.sendMessage(jid, {
	audio: readFileSync('./voice.ogg'),
	mimetype: 'audio/ogg; codecs=opus',
	ptt: true
})
```

### 📄 Document

```ts
await sock.sendMessage(jid, {
	document: { url: 'https://example.com/report.pdf' },
	fileName: 'report.pdf',
	mimetype: 'application/pdf'
})
```

### 😀 Sticker

```ts
await sock.sendMessage(jid, { sticker: readFileSync('./sticker.webp') })
```

### 📍 Location

```ts
await sock.sendMessage(jid, {
	location: {
		degreesLatitude: 24.8607,
		degreesLongitude: 67.0011,
		name: 'Karachi',
		address: 'Karachi, Pakistan'
	}
})
```

### 👤 Contact / vCard

```ts
const vcard = [
	'BEGIN:VCARD',
	'VERSION:3.0',
	'FN:Arslan-MD',
	'TEL;type=CELL;type=VOICE;waid=923237045919:+92 323 7045919',
	'END:VCARD'
].join('\n')

await sock.sendMessage(jid, {
	contacts: { displayName: 'Arslan-MD', contacts: [{ vcard }] }
})
```

### 📊 Poll

```ts
await sock.sendMessage(jid, {
	poll: {
		name: 'Best time for the match?',
		values: ['Today', 'Tomorrow', 'Weekend'],
		selectableCount: 1 // 1 = single choice, more = multiple choice
	}
})
```

### ❤️ Reaction

```ts
// React to a message
await sock.sendMessage(jid, { react: { text: '❤️', key: msg.key } })

// Remove your reaction
await sock.sendMessage(jid, { react: { text: '', key: msg.key } })
```

### ↩️ Reply / quote

```ts
await sock.sendMessage(jid, { text: 'This is a reply' }, { quoted: msg })
```

### ✏️ Edit a message

```ts
await sock.sendMessage(jid, { text: 'Edited text', edit: sentMsg.key })
```

### 🗑️ Delete a message

```ts
// Delete your own message for everyone (in a group, admins can delete anyone's)
await sock.sendMessage(jid, { delete: sentMsg.key })
```

### 👁️ Send a view-once message

```ts
await sock.sendMessage(jid, { image: { url: 'https://example.com/secret.jpg' }, viewOnce: true })
await sock.sendMessage(jid, { video: { url: 'https://example.com/secret.mp4' }, viewOnce: true })
```

> Receiving view-once media is covered in [View-Once Support](#️-view-once-support) — connect
> with `Browsers.androidPhone()` and cache the media on arrival.

### ➡️ Forward a message

```ts
await sock.sendMessage(jid, { forward: msg })
```

### ⏳ Disappearing messages

```ts
// Turn disappearing messages on for a chat (24 hours = 86400 seconds)
await sock.sendMessage(jid, { disappearingMessagesInChat: 86400 })

// Turn them off
await sock.sendMessage(jid, { disappearingMessagesInChat: false })
```

### ⌨️ Presence / typing

```ts
await sock.sendPresenceUpdate('composing', jid)   // typing…
await sock.sendPresenceUpdate('recording', jid)   // recording voice…
await sock.sendPresenceUpdate('paused', jid)      // stop the typing indicator
await sock.sendPresenceUpdate('available')        // mark yourself online
await sock.sendPresenceUpdate('unavailable')      // mark yourself offline
```

### ✅ Read receipts (mark seen)

```ts
await sock.readMessages([msg.key])
```

### 🖼️ Profile picture & name

```ts
// Your own picture (pass your own JID)
await sock.updateProfilePicture('923001234567@s.whatsapp.net', { url: 'https://example.com/dp.jpg' })

// Your display name
await sock.updateProfileName('Arslan-MD')
```

### 🚫 Block / unblock

```ts
await sock.updateBlockStatus('923001234567@s.whatsapp.net', 'block')
await sock.updateBlockStatus('923001234567@s.whatsapp.net', 'unblock')

const blocked = await sock.fetchBlocklist()
```

### 📶 Fetch someone's status

```ts
const statuses = await sock.fetchStatus('923001234567@s.whatsapp.net')
```

### 👥 Groups

```ts
// Create a group
const group = await sock.groupCreate('ArslanMD Fans', ['923001234567@s.whatsapp.net'])

// Add / remove / promote / demote members
await sock.groupParticipantsUpdate(groupJid, ['923001234567@s.whatsapp.net'], 'add')
await sock.groupParticipantsUpdate(groupJid, ['923001234567@s.whatsapp.net'], 'remove')
await sock.groupParticipantsUpdate(groupJid, ['923001234567@s.whatsapp.net'], 'promote')
await sock.groupParticipantsUpdate(groupJid, ['923001234567@s.whatsapp.net'], 'demote')

// Subject & description
await sock.groupUpdateSubject(groupJid, 'New Group Name')
await sock.groupUpdateDescription(groupJid, 'Welcome to the group!')

// Invite link
const code = await sock.groupInviteCode(groupJid) // link: https://chat.whatsapp.com/<code>
await sock.groupRevokeInvite(groupJid)
const joinedJid = await sock.groupAcceptInvite(code)

// Settings — who can send, who can edit info
await sock.groupSettingUpdate(groupJid, 'announcement')     // only admins can send
await sock.groupSettingUpdate(groupJid, 'not_announcement') // everyone can send
await sock.groupSettingUpdate(groupJid, 'locked')           // only admins can edit info
await sock.groupSettingUpdate(groupJid, 'unlocked')
await sock.groupToggleEphemeral(groupJid, 86400)            // disappearing messages, 24h
await sock.groupMemberAddMode(groupJid, 'admin_add')        // only admins can add members
await sock.groupJoinApprovalMode(groupJid, 'on')            // new members need approval

// Join requests
const requests = await sock.groupRequestParticipantsList(groupJid)
await sock.groupRequestParticipantsUpdate(groupJid, ['923001234567@s.whatsapp.net'], 'approve')

// Leave a group
await sock.groupLeave(groupJid)
```

### 📣 Newsletters (stock API)

```ts
// Create a newsletter
const meta = await sock.newsletterCreate('My Newsletter', 'Newsletter description')

// Follow / unfollow / mute
await sock.newsletterFollow('1203630xxxx@newsletter')
await sock.newsletterUnfollow('1203630xxxx@newsletter')
await sock.newsletterMute('1203630xxxx@newsletter')
await sock.newsletterUnmute('1203630xxxx@newsletter')

// React to a post (serverId comes from the post's message key)
await sock.newsletterReactMessage('1203630xxxx@newsletter', serverId, '❤️')

// Read posts
const posts = await sock.newsletterFetchMessages('1203630xxxx@newsletter', 10, 0, 0)

// Newsletter info & settings
const info = await sock.newsletterMetadata('jid', '1203630xxxx@newsletter')
await sock.newsletterUpdateName('1203630xxxx@newsletter', 'New Name')
await sock.newsletterUpdateDescription('1203630xxxx@newsletter', 'New description')
await sock.newsletterUpdatePicture('1203630xxxx@newsletter', { url: 'https://example.com/pic.jpg' })
await sock.newsletterDelete('1203630xxxx@newsletter')
```

### 🔐 Pairing code (link a number without QR)

```ts
const code = await sock.requestPairingCode('923001234567')
// Enter the 8-digit code on the phone: WhatsApp → Linked Devices → Link with phone number
```

### ⬇️ Download media

```ts
import { downloadMediaMessage } from 'arslanmd-baileys'

const buffer = await downloadMediaMessage(
	msg,
	'buffer',
	{},
	{ logger, reuploadRequest: sock.updateMediaMessage.bind(sock) }
)
```

### 📞 Calls

```ts
// Listen for incoming calls and reject them
sock.ev.on('call', async (calls) => {
	for (const call of calls) {
		if (call.status === 'offer') {
			await sock.rejectCall(call.id, call.from)
		}
	}
})
```

#### Outgoing calls — `makeCallEngine`

ArslanMD-Baileys ships its own outgoing 1:1 call engine. It sends the call
offer with a Signal-encrypted call key, allocates the WhatsApp relay over a
pre-negotiated WebRTC data channel (`werift`), and streams a media file
(decoded with `ffmpeg`) as WARP/SRTP audio — plus H.264 video when the media
has a video stream or `video: true` is passed.

```ts
import { makeCallEngine } from 'arslanmd-baileys'

const calls = makeCallEngine(sock, {
	ffmpegPath: 'ffmpeg', // optional, default 'ffmpeg'
	ffprobePath: 'ffprobe', // optional, default 'ffprobe'
	maxConcurrentCalls: 4 // optional
})

// call(phoneOrJid, mediaPath, resolution?, options?)
const handle = await calls.call('923001234567', '/path/to/song.mp3', undefined, {
	autoEndCall: true, // hang up when the media finishes
	loop: false, // restart the media instead of ending
	autoDowngrade: true, // drop to audio-only if video fails / is refused
	video: false // force a video offer
})

handle.on('ringing', () => console.log('ringing', handle.callId))
handle.on('connected', () => console.log('connected'))
handle.on('item', ({ index, kind }) => console.log('playing', index, kind))
handle.on('downgraded', () => console.log('video dropped, audio only'))
handle.on('ended', (reason) => console.log('ended:', reason))
handle.on('error', (err) => console.error(err))

await handle.silent() // toggle silence (silence frames + mute stanza)
await handle.hangup() // or: await calls.hangup(handle.callId)
await calls.end() // hang up everything and detach the engine
```

Requirements: a paired socket (its LID is the call creator identity),
`ffmpeg`/`ffprobe` on the host, and the `werift` dependency (installed with
this package; loaded lazily only when a call is placed).

> **Honest codec note:** WhatsApp's primary wire audio codec is **MLow**.
> The receiver routes each audio payload by the top two bits of its first
> byte: `11` goes to the stock Opus decoder, anything else is parsed as
> MLow. The engine therefore encodes standard Opus with TOC `0xfb`
> (48 kHz, low-delay, 60 ms packets) so frames reach the Opus decoder;
> wideband Opus (TOC `0xbb`) is read as MLow comfort noise and heard as
> silence. Audible playback is still being validated live. A few
> offer/transport constants (privacy blob, capability bitfield, relay
> DTLS fingerprint) come from public protocol documentation, and a
> warning is logged whenever they are used.

### 🔔 Events to listen for

```ts
sock.ev.on('messages.upsert', ({ messages, type }) => { /* new / notified messages */ })
sock.ev.on('messages.update', (updates) => { /* edits, deletes, reactions */ })
sock.ev.on('message-receipt.update', (updates) => { /* read / delivered receipts */ })
sock.ev.on('groups.update', (updates) => { /* group info changed */ })
sock.ev.on('group-participants.update', (update) => { /* members added / removed */ })
sock.ev.on('chats.upsert', (chats) => { /* new chats */ })
sock.ev.on('contacts.update', (contacts) => { /* contact changes */ })
sock.ev.on('connection.update', ({ connection }) => { /* open / close / connecting */ })
sock.ev.on('creds.update', saveCreds) // always save credentials
```

---

## 📱 Automatic Android Identity — `autoAndroidIdentity`

**The problem:** WhatsApp treats the companion identity as a trust signal. A web/Safari-class
companion is **not sent view-once media** — WhatsApp withholds it server-side, so no download
strategy can recover it. The Android Phone identity is the one WhatsApp delivers view-once media
to. But fresh pairing (pairing code *and* QR) under an Android identity fails with
"Couldn't link device".

**The fix:** pair as a browser, then reconnect the registered session as an Android phone.
`autoAndroidIdentity: true` does both halves automatically — unregistered sessions pair with a
browser identity (pairing code + QR keep working), and once `creds.me` exists the next
connection uses `['Chrome', 'Android', '15']`. It is **opt-in** (default `false`, existing
pairing behaviour unchanged), and an explicitly configured `browser` always wins over the shift.

```ts
import makeWASocket, { useMultiFileAuthState } from 'arslanmd-baileys'

const { state, saveCreds } = await useMultiFileAuthState('auth_info')

const sock = makeWASocket({
	auth: state,
	autoAndroidIdentity: true, // pair as browser → auto-shift to Android Phone
	viewOnceCache: true,       // capture view-once media on arrival (below)
	statusAutoSeen: true,      // mark status posts seen (below)
	statusAutoReact: '❤️'     // react to status posts (below)
})
sock.ev.on('creds.update', saveCreds)

// First run (unregistered): pairing code works as usual
if (!sock.authState.creds.registered) {
	const code = await sock.requestPairingCode('923001234567')
	console.log('Pairing code:', code)
}
// After pairing, reconnect (your normal restart/reconnect flow) —
// the registered session now connects as Android Phone automatically.
```

### Manual identity — `Browsers.androidPhone()`

Stock Baileys `rc14` has **no Android-phone browser entry**. ArslanMD-Baileys restores it for
anyone who wants to manage the identity themselves:

```ts
import { Browsers } from 'arslanmd-baileys'

Browsers.androidPhone('Chrome')   // → ['Chrome', 'Android', '15']
Browsers.androidPhone('Firefox')  // → ['Firefox', 'Android', '15']

const sock = makeWASocket({
	auth: state,
	browser: Browsers.androidPhone('Chrome') // explicit browser wins over autoAndroidIdentity
})
```

Other identities are available too:

```ts
Browsers.macOS('Chrome')    // → ['Mac OS', 'Chrome', '14.4.1']
Browsers.windows('Chrome')  // → ['Windows', 'Chrome', '10.0.22631']
Browsers.ubuntu('Chrome')   // → ['Ubuntu', 'Chrome', '22.04.4']
Browsers.baileys('Chrome')  // → ['Baileys', 'Chrome', '6.5.0']
Browsers.appropriate('Chrome') // → your OS & release, auto-detected
```

---

## 👁️ View-Once Cache — `viewOnceCache` + `getViewOnce()`

View-once is a **delivery + timing** problem: WhatsApp withholds the media from web-class
companions (fixed by `autoAndroidIdentity` above), and quoted copies arrive with the media key
stripped, so a reply-time download usually fails. The reliable path is downloading **on
arrival** — `viewOnceCache: true` does exactly that, into a bounded in-memory cache
(defaults: 5-minute TTL, 20 entries, 48 MiB total, 24 MiB per item, swept every minute).

```ts
const sock = makeWASocket({
	auth: state,
	autoAndroidIdentity: true,
	viewOnceCache: true // or { ttlMs: 10 * 60_000, maxEntries: 50 }
})

// Later — e.g. when someone replies to the view-once message with a command:
sock.ev.on('messages.upsert', async ({ messages }) => {
	for (const msg of messages) {
		const quotedId =
			msg.message?.extendedTextMessage?.contextInfo?.stanzaId
		if (!quotedId) continue

		const captured = sock.getViewOnce(quotedId)
		if (captured) {
			// captured.buffer, captured.mediaType ('image' | 'video' | ...),
			// captured.mimetype, captured.caption, captured.key
			await sock.sendMessage(msg.key.remoteJid!, {
				image: captured.buffer,
				caption: captured.caption
			})
		}
	}
})
```

You can also attach the cache yourself, or check a message directly:

```ts
import { attachViewOnceCache, isViewOnceMessage } from 'arslanmd-baileys'

const cache = attachViewOnceCache(sock, { ttlMs: 5 * 60_000 })
const entry = cache.get(messageId)

if (isViewOnceMessage(msg)) { /* view-once wrapper present */ }
```

> **Honest limits:** media sent before pairing, before the Android shift, while the socket was
> offline, or withheld server-side from a web identity never reaches the cache and **cannot be
> recovered**. Capture happens for messages the socket actually receives.

---

## ✅ Status Seen / React — `readStatus()` + `reactToStatus()`

A status "seen" is a read receipt addressed to `status@broadcast` with the **poster as
participant** — without the participant, WhatsApp drops it and the poster never sees your name.
A status reaction must go to `status@broadcast` with the poster in `statusJidList`. Both
helpers wire those shapes for you:

```ts
sock.ev.on('messages.upsert', async ({ messages }) => {
	for (const msg of messages) {
		if (msg.key.remoteJid !== 'status@broadcast' || msg.key.fromMe) continue

		await sock.readStatus([msg.key])          // mark seen (poster sees you)
		await sock.reactToStatus(msg.key, '❤️')   // react to the status
	}
})
```

Or let the socket do it automatically — both hooks are **off by default** and only run when
you explicitly opt in (auto-reacting to everyone's status is never a silent default):

```ts
const sock = makeWASocket({
	auth: state,
	autoAndroidIdentity: true,
	statusAutoSeen: true,     // every incoming status is marked seen
	statusAutoReact: '❤️'    // every incoming status gets this reaction
})
```

Pure helpers are exported too, for building/testing the stanza shapes yourself:

```ts
import {
	buildStatusReceiptTargets, // keys → [{ jid, participant, messageIds }]
	buildStatusReaction,       // (key, emoji) → { react: { text, key } }
	isStatusMessage,
	statusMessageFromStanza    // <status> stanza → status@broadcast message
} from 'arslanmd-baileys'
```

### 🆕 1.0.9 — top-level `<status>` stanza fix

WhatsApp now delivers some accounts' contact statuses as a top-level
`<status>` stanza instead of a `<message from="status@broadcast">`.
Sockets without a `CB:status` handler never ack them, so the server holds
the statuses back (seen/react never fire) and cuts the stream after
~50 minutes. Since **1.0.9** the socket acks the stanza
(`class=status`), decrypts its payload when possible, and surfaces it
through `messages.upsert` in the usual `status@broadcast` shape — the
poster is `key.participant` (often an `@lid`) with the phone-number jid
in `key.participantAlt`, and seen receipts/reactions are addressed to
that PN jid automatically. No code change needed:

```ts
const sock = makeWASocket({
	auth: state,
	statusAutoSeen: true,     // works for <status> stanzas too
	statusAutoReact: '❤️'
})

sock.ev.on('messages.upsert', ({ messages }) => {
	for (const msg of messages) {
		if (msg.key.remoteJid === 'status@broadcast') {
			console.log('status from', msg.key.participantAlt ?? msg.key.participant)
		}
	}
})
```

> **Note:** there is no `sendStatusMention` in Baileys `rc14` — it does not exist upstream, so this
> library does not invent one.

---

## 🎭 Sticker React — `reactWithSticker()`

Stock Baileys can only react with an emoji. ArslanMD-Baileys can react with a **sticker**:
a native sticker annotation attached to the original message bubble (not a sticker message
sent as a reply). One line does it:

```ts
import { readFileSync } from 'fs'

const sticker = readFileSync('./sticker.webp')

sock.ev.on('messages.upsert', async ({ messages }) => {
	for (const msg of messages) {
		if (msg.key.fromMe || !msg.message) continue

		// React to this message with the sticker, 5 times:
		await sock.reactWithSticker(msg.key, sticker, { count: 5 })
	}
})
```

The sticker can be raw WebP bytes, a remote URL, or an already-prepared `stickerMessage`
(e.g. captured from an incoming sticker). `count` is clamped to **1..30** and reactions to
the same chat are queued with pacing, so bursts do not flood the chat. Prepared sticker
uploads are cached per socket, so repeated reactions do not re-upload the sticker.

```ts
await sock.reactWithSticker(msg.key, { url: 'https://example.com/sticker.webp' })
await sock.reactWithSticker(msg.key, capturedStickerMessage, { count: 10, delayMs: 200 })
```

Or let the socket sticker-react automatically — **off by default**, explicit opt-in only.
Own messages, status, newsletters and protocol stubs are always skipped, and auto reactions
are rate-limited per chat while rotating through your stickers:

```ts
const sock = makeWASocket({
	auth: state,
	autoAndroidIdentity: true,
	stickerAutoReact: true, // every incoming DM/group message gets a sticker reaction
	stickerReactions: [sticker1, sticker2] // Buffer | { url } | prepared stickerMessage
})
```

Pure helpers are exported too, for building/testing the shape yourself:

```ts
import {
	buildStickerReactionMessage, // (key, stickerMessage) → sticker annotation content
	clampStickerReactionCount,   // count → 1..30
	isStickerAutoReactTarget     // msg → should auto-react target it?
} from 'arslanmd-baileys'
```

> **Credit:** the sticker-reaction concept comes from Rahman Ullah's RAHMAN-MD, used with his
> permission; the library implementation is original ArslanMD code.

---

## 🎨 Chat Themes — `setChatTheme` / `setChatWallpaperFromImage`

Set a preset colour theme (bubble colours + matching solid background), a custom
photo wallpaper, or clear the theme on any chat — DM or group — via WhatsApp's
own `CHAT_THEME_SETTING` protocol message (type 34, `ProtocolMessage` field 30).
The theme is relayed with `additionalAttributes: { type: 'media' }`, the same
shape WhatsApp Web sends.

```ts
// Preset theme by id — the paired solid background is applied automatically
await sock.setChatTheme('123456789@g.us', 'Emerald@Minimal')

// Full setting: custom colours, or a custom image already uploaded
await sock.setChatTheme('123456789@s.whatsapp.net', {
	colorSchemeId: 'Pink@Minimal',
	solidColor: { backgroundLightArgb: 0xff1e6e5c, backgroundDarkArgb: 0xff08231c, isDoodleEnabled: false }
})

// Photo wallpaper: encrypted + uploaded as 'chat-wallpaper-image' first,
// then only the reference is relayed
await sock.setChatWallpaperFromImage('123456789@g.us', imageBuffer)

// Back to default — bubbles and background
await sock.clearChatTheme('123456789@g.us')
```

The 9 preset ids are exported as `CHAT_THEMES`, with their paired backgrounds
in `CHAT_THEME_BACKGROUNDS`:

```ts
import { CHAT_THEMES, CHAT_THEME_BACKGROUNDS, buildChatThemeSetting } from 'arslanmd-baileys'

CHAT_THEMES
// ['Default-Blue@Minimal', 'Default-Blue@Tonal@Minimal', 'Emerald@Minimal',
//  'Emerald@Tonal@Minimal', 'Pink@Minimal', 'Red@Minimal', 'Royal-Blue@Minimal',
//  'Tyrian-Purple@Minimal', 'WhatsApp-Green@Minimal']
```

Using another socket (e.g. the official rc14 socket) instead of `makeWASocket`?
Attach the same methods to it — no socket swap needed:

```ts
import { attachChatTheme } from 'arslanmd-baileys'

const theme = attachChatTheme(sock) // needs sock.relayMessage + sock.waUploadToServer
await theme.setChatTheme('123456789@g.us', 'Royal-Blue@Minimal')
```

Pure helpers are exported too, for building/testing the shape yourself:

```ts
import {
	buildChatThemeSetting,         // (id | setting, timestampMs?) → proto ChatThemeSetting
	buildChatThemeProtocolMessage, // (id | setting, timestampMs?) → { protocolMessage: { type: 34, ... } }
	CHAT_THEME_SETTING_TYPE        // 34
} from 'arslanmd-baileys'
```

> **Credit:** the chat-theme mechanism is inspired by QadeerXTech's stablebail
> (`setChatTheme` / `setChatWallpaperFromImage`) and Syed-Meer's theme plugin,
> used with permission given 2026-12-11; the library implementation is original
> ArslanMD code.
>
> **Unproven:** whether the receiving client actually renders the theme/wallpaper
> still needs a live phone test — the wire shape is verified by unit tests only
> (proto encode/decode round-trip with exact field tags). `defaultWallpaper` is
> deliberately **not** in the proto: no field number for it could be verified
> against any available proto, so wallpaper reset goes through `clearTheme` only.
>
> **1.0.8 fix:** `setChatWallpaperFromImage` no longer hands the encrypted file
> to the socket's own uploader — on an official rc14 socket that built an
> `...undefined/...` upload URL (rc14 has no `chat-wallpaper-image` media-type
> map) and failed on every host. The upload now goes through this library's
> own uploader (from the socket's `refreshMediaConn`), falling back to the
> socket's uploader with mediaType `'image'` (`/mms/image`) when that is
> unavailable.

---

## 🗺️ Rendering Notes (live-verified)

WhatsApp renders interactive content differently per chat type. These are **client-side rules**,
verified live — not guesses:

| Message type | DM (1:1) | Group | `@lid` chat |
|---|---|---|---|
| `sendButtons` (legacy) | ✅ Renders | ✅ Renders | ✅ Renders |
| `sendList` (native-flow) | ⚠️ Not guaranteed | ✅ Renders | ❌ Never renders |
| `sendCarousel` (native-flow) | ⚠️ Not guaranteed | ✅ Renders | ❌ Never renders |
| `sendArticleCard` | ✅ Link-preview card | ✅ Link-preview card | ✅ Link-preview card |

**Rules of thumb:**
- Need buttons in a **DM**? Use `sendButtons` — the legacy format is the DM-safe path.
- Need a picker in a **group**? Use `sendList`.
- Need a rich card anywhere? Use `sendArticleCard` — it adapts per chat and never throws.
- Interactive (`native_flow`) messages are delivered with the `<biz>` native-flow stanza node
  WhatsApp Web sends, plus a `<bot biz_bot="1"/>` node in private chats.

---

## 📖 API Reference

### Socket methods (new in ArslanMD-Baileys)

| Method | Signature | Description |
|---|---|---|
| `sendButtons` | `sock.sendButtons(jid, opts, options?)` | Legacy quick-reply buttons — DM + groups |
| `sendList` | `sock.sendList(jid, opts, options?)` | Tap-to-select picker (`single_select`) |
| `sendCarousel` | `sock.sendCarousel(jid, opts, options?)` | Swipeable interactive cards |
| `sendArticleCard` | `sock.sendArticleCard(jid, opts, options?)` | Link-preview article card, never throws |
| `readStatus` | `sock.readStatus(keys)` | Mark status posts seen (receipt to `status@broadcast` + poster participant) |
| `reactToStatus` | `sock.reactToStatus(key, emoji)` | React to a status post (poster in `statusJidList`) |
| `getViewOnce` | `sock.getViewOnce(messageId)` | Captured view-once media (needs `viewOnceCache: true`) |
| `reactWithSticker` | `sock.reactWithSticker(key, sticker, { count?, delayMs? })` | Native sticker reaction (count clamped 1..30) |
| `setChatTheme` | `sock.setChatTheme(jid, themeId \| setting)` | Preset/custom chat theme (type 34) |
| `clearChatTheme` | `sock.clearChatTheme(jid)` | Clear chat theme (bubbles + background to default) |
| `setChatWallpaperFromImage` | `sock.setChatWallpaperFromImage(jid, imageBuffer)` | Photo wallpaper (upload + relay reference) |

Socket config also accepts `autoAndroidIdentity`, `viewOnceCache`, `statusAutoSeen`,
`statusAutoReact`, `stickerAutoReact` and `stickerReactions` (all opt-in, default off —
see the sections above).

The send helpers return the sent `WAMessage` (or `undefined` for `sendArticleCard` if every fallback
failed). All accept the standard `MiscMessageGenerationOptions` as the last argument
(`quoted`, `ephemeralExpiration`, etc.).

### Content builders (pure, unit-testable)

| Builder | Returns | Description |
|---|---|---|
| `buildButtonsMessageContent(opts)` | `{ buttonsMessage }` | Legacy buttons content |
| `buildListMessageContent(opts)` | `{ interactiveMessage }` | Native-flow list content |
| `buildCarouselCardContent(card, imageMessage?)` | `IInteractiveMessage` | One carousel card |
| `buildCarouselMessageContent(cards)` | `{ carouselMessage }` | Carousel wrapper |
| `buildArticleCardContent(opts)` | `{ text, contextInfo }` | Link-preview card content |

### Browser helpers

| Helper | Returns | Description |
|---|---|---|
| `Browsers.androidPhone(browser)` | `[browser, 'Android', '15']` | Android Phone identity (missing in stock rc14) |
| `Browsers.macOS(browser)` | `['Mac OS', browser, '14.4.1']` | macOS identity |
| `Browsers.windows(browser)` | `['Windows', browser, '10.0.22631']` | Windows identity |
| `Browsers.ubuntu(browser)` | `['Ubuntu', browser, '22.04.4']` | Ubuntu identity |
| `Browsers.baileys(browser)` | `['Baileys', browser, '6.5.0']` | Baileys identity |
| `Browsers.appropriate(browser)` | auto-detected | Your OS & release |

### Response events

| Incoming message | Field to read |
|---|---|
| Button tap | `msg.message.buttonsResponseMessage.selectedButtonId` |
| List row tap | `msg.message.listResponseMessage.singleSelectReply.selectedRowId` |
| Carousel button tap | `msg.message.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson` |

### Stock socket methods (all included)

Messages: `sendMessage`, `readMessages`, `sendPresenceUpdate`, `downloadMediaMessage`,
`updateMediaMessage`, `rejectCall`. Groups: `groupCreate`, `groupParticipantsUpdate`,
`groupUpdateSubject`, `groupUpdateDescription`, `groupInviteCode`, `groupRevokeInvite`,
`groupAcceptInvite`, `groupSettingUpdate`, `groupToggleEphemeral`, `groupMemberAddMode`,
`groupJoinApprovalMode`, `groupRequestParticipantsList`, `groupRequestParticipantsUpdate`,
`groupLeave`. Newsletters: `newsletterCreate`, `newsletterFollow`, `newsletterUnfollow`,
`newsletterMute`, `newsletterUnmute`, `newsletterReactMessage`, `newsletterFetchMessages`,
`newsletterMetadata`, `newsletterUpdateName`, `newsletterUpdateDescription`,
`newsletterUpdatePicture`, `newsletterDelete`. Chats: `updateProfilePicture`,
`updateProfileName`, `updateBlockStatus`, `fetchBlocklist`, `fetchStatus`. Auth:
`requestPairingCode`, `useMultiFileAuthState`, `fetchLatestBaileysVersion`.

---

## 🧪 Tests

```bash
yarn test        # unit + integration (Jest)
yarn lint        # tsc + ESLint — must be 0 errors
yarn build       # compile to lib/
```

**490/490 tests pass.** New ArslanMD features are covered by unit tests in `src/__tests__/` —
button/list/carousel/article content builders, `Browsers.androidPhone`, automatic Android identity,
view-once cache, status seen/react helpers, sticker react, and the socket helpers.

---

## 🙏 Credits

- **Baileys** — the official library this project is based on
  ([WhiskeySockets/Baileys](https://github.com/WhiskeySockets/Baileys), `v7.0.0-rc14`, MIT).
  All protocol work, Signal integration and core socket code is theirs.
- **Arslan-MD** — author of ArslanMD-Baileys. All ArslanMD features in this repo (buttons, lists,
  carousel, article cards, `androidPhone`) are **original code**, written for the Arslan-MD bot.
  No code was copied from any other Baileys variant.

---

## 📜 License

**Proprietary — All Rights Reserved.** See [LICENSE](LICENSE).

Copyright (c) 2026 Arslan-MD. All rights reserved. No part of this software may be copied,
modified, redistributed, sublicensed, or used in any form without explicit written permission
from Arslan-MD. Unauthorized copying will be reported via GitHub DMCA takedown.

> **Disclaimer:** ArslanMD-Baileys is an unofficial library. It is not affiliated with, endorsed
> by, or connected to WhatsApp Inc. / Meta. Use it responsibly and in line with WhatsApp's Terms
> of Service. The authors are not responsible for accounts restricted for automation.

---

<div align="center">

**🌟 ArslanMD-Baileys — premium, secure, and built to render. 🌟**

*Powered by Arslan-MD*

</div>
