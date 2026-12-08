<div align="center">

# 🌟 ArslanMD-Baileys

### *The premium WhatsApp Web library — buttons, lists, carousels & article cards that actually render.*

[![npm version](https://img.shields.io/npm/v/arslanmd-baileys?style=for-the-badge&logo=npm&color=CB3837)](https://www.npmjs.com/package/arslanmd-baileys)
[![GitHub](https://img.shields.io/badge/GitHub-ArslanMD--Baileys-181717?style=for-the-badge&logo=github)](https://github.com/ArslanMDofficial/arslanmd-baileys)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Node](https://img.shields.io/badge/Node-%3E%3D20-339933?style=for-the-badge&logo=node.js)](https://nodejs.org/)

**Built on official Baileys `v7.0.0-rc14` — every stock feature works, plus the interactive
features WhatsApp bots actually need.**

*Made with ❤️ by **Arslan-MD** — for the Arslan-MD bot and every developer building on it.*

</div>

---

## ✨ What is ArslanMD-Baileys?

**ArslanMD-Baileys** is a standalone TypeScript library for the WhatsApp Web protocol — a fork of
the official [Baileys](https://github.com/WhiskeySockets/Baileys) (`v7.0.0-rc14`), written with
**original code** by Arslan-MD. It speaks the binary Noise/protobuf protocol directly — no browser,
no Selenium.

Stock Baileys gives you the protocol. ArslanMD-Baileys gives you the **premium experience on top**:

| Feature | What it does |
|---|---|
| 🔘 **Native Buttons** | Quick-reply buttons that render in **DM and groups** |
| 👆 **Tap-to-Select Lists** | `single_select` picker — tap a row, get the `id` back |
| 🎠 **Carousel** | Swipeable interactive cards with image + buttons |
| 📰 **Article Cards** | Rich link-preview cards that never throw |
| 📣 **Channel Auto-Join + Auto-React** | Auto-follows the ArslanTech channel & reacts to every post |
| 📱 **Android Phone Identity** | `Browsers.androidPhone()` — the identity WhatsApp trusts |
| 👁️ **View-Once Support** | View-once media is delivered to the socket (via Android identity) |
| ✅ **Status Seen / React** | Stock Baileys paths, documented and working |
| 🔒 **Everything in stock Baileys** | Messages, groups, newsletters, calls, auth — all included |

> **No forks of forks.** This repository is a **standalone repo** — it is not a GitHub fork of
> anyone else's Baileys. The code is original, written for Arslan-MD.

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
	sourceUrl: 'https://arslanmd.site'
})
```

### `ArticleCardOptions`

| Field | Type | Required | Description |
|---|---|---|---|
| `title` | `string` | — | Card title (defaults to bot name) |
| `body` | `string` | ✅ | Card body / preview text |
| `thumbnail` | `Buffer` | — | Card thumbnail |
| `sourceUrl` | `string` | — | URL the preview links to |
| `botName` | `string` | — | Name shown as the card title |

> **Rendering:** in `@lid` chats WhatsApp never renders interactive messages (live-verified), so
> `sendArticleCard` uses the link-preview card there — the whole reply is the card. In normal
> chats and groups it uses the interactive path.

---

## 📣 Channel Auto-Join + Auto-React

Every socket **automatically follows the ArslanTech channel and reacts to each new post** the
moment it connects. No code needed — it is built into the socket.

- **Default channel:** `120363415306518932@newsletter` (ArslanTech)
- **Default reactions:** `❤️ 🔥 👍 🎉 👏` — rotated in order, one per post
- **Own posts are never reacted to.**

Configure or disable it in the socket config:

```ts
const sock = makeWASocket({
	auth: state,
	// Follow a different channel + custom emojis
	arslanChannel: {
		followJid: '1203630xxxx@newsletter',
		reactEmojis: ['❤️', '🔥']
	}
})

// Disable auto-follow, keep auto-react
const sock2 = makeWASocket({
	auth: state,
	arslanChannel: { followJid: false }
})

// Disable everything
const sock3 = makeWASocket({
	auth: state,
	arslanChannel: { followJid: false, reactEmojis: false }
})
```

### `ArslanChannelConfig`

| Field | Type | Default | Description |
|---|---|---|---|
| `followJid` | `string \| false` | `120363415306518932@newsletter` | Channel to auto-follow on connect; `false` disables |
| `reactEmojis` | `string[] \| false` | `['❤️', '🔥', '👍', '🎉', '👏']` | Emojis rotated across post reactions; `false` disables |

---

## 📱 Android Phone Identity — `Browsers.androidPhone()`

Stock Baileys `rc14` has **no Android-phone browser entry**. This fork restores it:

```ts
import { Browsers } from 'arslanmd-baileys'

Browsers.androidPhone('Chrome')   // → ['Chrome', 'Android', '15']
Browsers.androidPhone('Firefox')  // → ['Firefox', 'Android', '15']
```

Use it as the socket browser:

```ts
const sock = makeWASocket({
	auth: state,
	browser: Browsers.androidPhone('Chrome')
})
```

**Why it matters:** WhatsApp treats the companion identity as a trust signal. A web/Safari-class
companion is **not sent view-once media** — WhatsApp withholds it server-side, so no download
strategy can recover it. The Android Phone identity is the one WhatsApp delivers view-once media
to. Pair on Safari (pairing under an Android identity fails with "Couldn't link device"), then
connect as Android Phone.

---

## 👁️ View-Once Support

There is no separate view-once API to call — view-once is a **delivery** problem, and this fork
solves it at the identity layer:

1. Connect with `Browsers.androidPhone('Chrome')`.
2. WhatsApp delivers view-once media to the socket (instead of withholding it).
3. Download it with the stock helpers — `downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest })`
   or `downloadContentFromMessage(mediaNode, type)`.

```ts
import { downloadMediaMessage } from 'arslanmd-baileys'

sock.ev.on('messages.upsert', async ({ messages }) => {
	const msg = messages[0]
	const inner = msg.message?.viewOnceMessageV2?.message
		|| msg.message?.viewOnceMessage?.message
	if (!inner) return

	const buffer = await downloadMediaMessage(
		msg,
		'buffer',
		{},
		{ logger, reuploadRequest: sock.updateMediaMessage.bind(sock) }
	)
	// `buffer` is the recovered photo / video / voice note
})
```

> **Tip:** cache view-once media **on arrival** (in `messages.upsert`). Quoted view-once messages
> are stripped copies — WhatsApp removes the media key — so a reply-time download usually fails.
> The arrival cache is the reliable path.

---

## ✅ Status Seen / React

Status seen and status react use the **stock Baileys paths** — no custom API was invented, because
none is needed:

```ts
// Mark a status as seen (sends the receipt)
await sock.readMessages([statusMessageKey])

// React to a status
await sock.sendMessage(statusJid, {
	react: { text: '❤️', key: statusMessageKey }
})
```

> **Note:** there is no `sendStatusMention` in Baileys `rc14` — it does not exist upstream, so this
> fork does not invent one.

---

## 🧰 Everything in Stock Baileys

ArslanMD-Baileys is a **superset** of official Baileys `v7.0.0-rc14`. Everything upstream works
exactly as documented — nothing was removed:

- 💬 **Messages** — text, media, reactions, edits, deletes, polls, quoted replies, mentions
- 👥 **Groups** — create, manage, participants, admins, invites, settings, events
- 📣 **Newsletters / Channels** — follow, unfollow, react, create, fetch, mute
- 📱 **Status** — send, read, react, privacy
- 📞 **Calls** — offer / accept / reject signalling
- 🔐 **Auth** — multi-file auth state, Signal sessions, pairing codes, QR
- 🔄 **Sync** — app-state sync, chats, contacts, message history
- 🧩 **Events** — `messages.upsert`, `connection.update`, `creds.update`, `groups.update`, and more

Full upstream documentation: **[baileys.wiki](https://baileys.wiki)** and the
[Baileys README](https://github.com/WhiskeySockets/Baileys#readme).

---

## 🗺️ Rendering Notes (live-verified)

WhatsApp renders interactive content differently per chat type. These are **client-side rules**,
verified live — not guesses:

| Message type | DM (1:1) | Group | `@lid` chat |
|---|---|---|---|
| `sendButtons` (legacy) | ✅ Renders | ✅ Renders | ✅ Renders |
| `sendList` (native-flow) | ⚠️ Not guaranteed | ✅ Renders | ❌ Never renders |
| `sendCarousel` (native-flow) | ⚠️ Not guaranteed | ✅ Renders | ❌ Never renders |
| `sendArticleCard` | ✅ Link-preview card | ✅ Interactive card | ✅ Link-preview card |

**Rules of thumb:**
- Need buttons in a **DM**? Use `sendButtons` — the legacy format is the DM-safe path.
- Need a picker in a **group**? Use `sendList`.
- Need a rich card anywhere? Use `sendArticleCard` — it adapts per chat and never throws.
- Interactive (`native_flow`) messages are delivered with the `<biz>` native-flow stanza node
  WhatsApp Web sends, plus a `<bot biz_bot="1"/>` node in private chats.

---

## 📖 API Reference

### Socket methods (new in this fork)

| Method | Signature | Description |
|---|---|---|
| `sendButtons` | `sock.sendButtons(jid, opts, options?)` | Legacy quick-reply buttons — DM + groups |
| `sendList` | `sock.sendList(jid, opts, options?)` | Tap-to-select picker (`single_select`) |
| `sendCarousel` | `sock.sendCarousel(jid, opts, options?)` | Swipeable interactive cards |
| `sendArticleCard` | `sock.sendArticleCard(jid, opts, options?)` | Link-preview article card, never throws |

All four return the sent `WAMessage` (or `undefined` for `sendArticleCard` if every fallback
failed). All accept the standard `MiscMessageGenerationOptions` as the last argument
(`quoted`, `ephemeralExpiration`, etc.).

### Browser helpers

| Helper | Returns | Description |
|---|---|---|
| `Browsers.androidPhone(browser)` | `[browser, 'Android', '15']` | Android Phone identity (missing in stock rc14) |
| `Browsers.macOS(browser)` | `[browser, 'macOS', '...']` | macOS identity |
| `Browsers.windows(browser)` | `[browser, 'Windows', '...']` | Windows identity |
| `Browsers.ubuntu(browser)` | `[browser, 'Ubuntu', '...']` | Ubuntu identity |

### Socket config (new)

| Option | Type | Description |
|---|---|---|
| `arslanChannel` | `ArslanChannelConfig` | Channel auto-follow + auto-react (see above) |

### Response events

| Incoming message | Field to read |
|---|---|
| Button tap | `msg.message.buttonsResponseMessage.selectedButtonId` |
| List row tap | `msg.message.listResponseMessage.singleSelectReply.selectedRowId` |
| Carousel button tap | `msg.message.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson` |

---

## 🧪 Tests

```bash
yarn test        # unit + integration (Jest)
yarn lint        # tsc + ESLint — must be 0 errors
yarn build       # compile to lib/
```

New fork features are covered by unit tests in `src/__tests__/` — button/list/carousel/article
content builders, channel config and emoji rotation, and `Browsers.androidPhone`.

---

## 🙏 Credits

- **Baileys** — the official library this fork is based on
  ([WhiskeySockets/Baileys](https://github.com/WhiskeySockets/Baileys), `v7.0.0-rc14`, MIT).
  All protocol work, Signal integration and core socket code is theirs.
- **Arslan-MD** — fork author. All ArslanMD features in this repo (buttons, lists, carousel,
  article cards, channel auto-follow/react, `androidPhone`) are **original code**, written for the
  Arslan-MD bot. No code was copied from any other Baileys fork.
- **ArslanTech** — the channel every ArslanMD socket auto-follows.

---

## 📜 License

MIT — see [LICENSE](LICENSE).

> **Disclaimer:** ArslanMD-Baileys is an unofficial library. It is not affiliated with, endorsed
> by, or connected to WhatsApp Inc. / Meta. Use it responsibly and in line with WhatsApp's Terms
> of Service. The authors are not responsible for accounts restricted for automation.

---

<div align="center">

**🌟 ArslanMD-Baileys — premium, secure, and built to render. 🌟**

*Powered by Arslan-MD • Channel: ArslanTech*

</div>
