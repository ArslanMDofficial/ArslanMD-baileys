/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 */
import type { WABrowserDescription } from '../Types/Socket'
import { Browsers } from './browser-utils'

export type AutoAndroidIdentityInput = {
	/** opt-in flag from SocketConfig; anything but `true` keeps legacy behaviour */
	autoAndroidIdentity?: boolean
	/** browser explicitly set by the caller — always wins over the auto-shift */
	explicitBrowser?: WABrowserDescription
	/** true when the auth state already holds a registered companion (`creds.me`) */
	registered: boolean
}

/**
 * WhatsApp withholds view-once media from web-class companions, but fresh
 * pairing (code and QR) is rejected under an Android identity. The working
 * order is: pair as a browser, then reconnect the registered session as an
 * Android phone. This resolver picks that identity per connection attempt;
 * the caller recreates the socket after pairing, as with any reconnect.
 */
export const resolveAutoAndroidBrowser = ({
	autoAndroidIdentity,
	explicitBrowser,
	registered
}: AutoAndroidIdentityInput): WABrowserDescription | undefined => {
	if (explicitBrowser) {
		return explicitBrowser
	}

	if (!autoAndroidIdentity) {
		return undefined
	}

	return registered ? Browsers.androidPhone('Chrome') : Browsers.macOS('Chrome')
}
