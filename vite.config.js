import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig({
    define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
    plugins: [
        preact(),
        VitePWA({
            registerType: 'prompt',
            // The site sits behind Cloudflare Access. Browsers fetch the manifest
            // without cookies unless told otherwise, so Access would answer with its
            // login page and Chrome would refuse to install the app.
            useCredentials: true,
            includeAssets: ['icons/icon.svg'],
            manifest: {
                name: 'Health Dashboard',
                short_name: 'Health',
                description: 'Personal health dashboard backed by your own Google Sheet.',
                start_url: '/',
                scope: '/',
                display: 'standalone',
                orientation: 'any',
                background_color: '#F5F6F8',
                theme_color: '#2457C5',
                icons: [
                    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
                    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
                    { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
                ],
                // Long-press the app icon on Android for these.
                shortcuts: [
                    { name: 'Start fast', short_name: 'Start fast', url: '/#/quick/fast-start', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
                    { name: 'End fast', short_name: 'End fast', url: '/#/quick/fast-end', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
                    { name: 'Log strength', short_name: 'Strength', url: '/#/quick/strength', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
                    { name: 'Meal note', short_name: 'Meal', url: '/#/quick/meal', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
                    { name: 'Morning check-in', short_name: 'Check-in', url: '/#/quick/checkin', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
                    { name: 'Add water', short_name: 'Water', url: '/#/quick/water', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
                    { name: 'Add coffee', short_name: 'Coffee', url: '/#/quick/coffee', icons: [{ src: 'icons/icon-192.png', sizes: '192x192' }] },
                ],
            },
            workbox: {
                // Only the app's own code is cached by the service worker.
                // Google API responses are never cached here; sheet data is cached
                // separately in IndexedDB on the device.
                globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
                navigateFallback: '/index.html',
                // Opening /api/... as a page (the Access login round trip) must reach
                // the network, not the cached app.
                navigateFallbackDenylist: [/^\/api\//, /^\/cdn-cgi\//],
                runtimeCaching: [],
            },
        }),
    ],
});
