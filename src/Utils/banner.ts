/*
 * Copyright (c) 2026 Arslan-MD. All rights reserved.
 * Unauthorized copying is prohibited.
 */

let bannerShown = false

/**
 * Prints the ArslanMD-Baileys banner to the console.
 * Shown once per process, the first time a socket is created.
 */
export const showArslanMDBanner = () => {
	if (bannerShown) {
		return
	}

	bannerShown = true
	// eslint-disable-next-line no-console
	console.log(`
╔══════════════════════════════════════════════════════════╗
║                                                          ║
║        █████╗ ██████╗ ███████╗██╗      █████╗ ███╗   ██╗ ║
║       ██╔══██╗██╔══██╗██╔════╝██║     ██╔══██╗████╗  ██║ ║
║       ███████║██████╔╝███████╗██║     ███████║██╔██╗ ██║ ║
║       ██╔══██║██╔══██╗╚════██║██║     ██╔══██║██║╚██╗██║ ║
║       ██║  ██║██║  ██║███████║███████╗██║  ██║██║ ╚████║ ║
║       ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚══════╝╚═╝  ╚═╝╚═╝  ╚═══╝ ║
║                                                          ║
║                 A R S L A N M D - B A I L E Y S          ║
║                                                          ║
║        WhatsApp Baileys Library by Arslan-MD             ║
║        Buttons • Lists • Carousel • Article Cards        ║
║                                                          ║
║        GitHub: github.com/ArslanMDofficial               ║
║        Channel: ArslanTech                               ║
║                                                          ║
║                 ρσω∂єяє∂ ву αяѕℓαηм∂                     ║
║                                                          ║
╚══════════════════════════════════════════════════════════╝
`)
}
