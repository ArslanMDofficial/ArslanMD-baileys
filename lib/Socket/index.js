/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 */
import { DEFAULT_CONNECTION_CONFIG } from '../Defaults/index.js';
import { resolveAutoAndroidBrowser } from '../Utils/auto-android-identity.js';
import { isStatusMessage } from '../Utils/status-helpers.js';
import { attachViewOnceCache } from '../Utils/view-once-cache.js';
import { makeCommunitiesSocket } from './communities.js';
// export the last socket layer
const makeWASocket = (config) => {
    const browser = resolveAutoAndroidBrowser({
        autoAndroidIdentity: config.autoAndroidIdentity,
        explicitBrowser: config.browser,
        registered: !!config.auth?.creds?.me
    });
    const newConfig = {
        ...DEFAULT_CONNECTION_CONFIG,
        ...config,
        ...(browser ? { browser } : {})
    };
    const sock = makeCommunitiesSocket(newConfig);
    let viewOnceCache;
    if (config.viewOnceCache) {
        viewOnceCache = attachViewOnceCache(sock, config.viewOnceCache === true ? {} : config.viewOnceCache, newConfig.logger);
    }
    if (config.statusAutoSeen || config.statusAutoReact) {
        sock.ev.on('messages.upsert', ({ messages }) => {
            const statusMessages = messages.filter(isStatusMessage);
            if (!statusMessages.length) {
                return;
            }
            if (config.statusAutoSeen) {
                sock.readStatus(statusMessages.map((msg) => msg.key)).catch((err) => {
                    newConfig.logger.debug({ err }, 'status auto-seen failed');
                });
            }
            if (config.statusAutoReact) {
                for (const msg of statusMessages) {
                    sock.reactToStatus(msg.key, config.statusAutoReact).catch((err) => {
                        newConfig.logger.debug({ err }, 'status auto-react failed');
                    });
                }
            }
        });
    }
    return {
        ...sock,
        viewOnceCache,
        /** Captured view-once media by message id (needs `viewOnceCache` enabled). */
        getViewOnce: (messageId) => viewOnceCache?.get(messageId)
    };
};
export default makeWASocket;
//# sourceMappingURL=index.js.map