import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

const version = process.env.APP_VERSION ?? 'dev'

const contentSecurityPolicy =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'DartStats',
        short_name: 'DartStats',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#151716',
        theme_color: '#151716',
        // Never below /icons/: Apache's default configuration maps that path to its own folder.
        icons: [
          { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/brand/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // One missing file stops the whole service worker, so it takes only what the app needs offline.
      includeManifestIcons: false,
      workbox: {
        // Only the app shell. API responses are personal and never cached here.
        globPatterns: ['assets/**/*.{js,css,woff2}', 'theme.js'],
        // Laravel serves the shell at "/", there is no public index.html.
        additionalManifestEntries: [{ url: '/', revision: version === 'dev' ? String(Date.now()) : version }],
        navigateFallback: '/',
        navigateFallbackDenylist: [/^\/api\//, /\/[^/]+\.[^/]+$/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { proxy: { '/api': `http://127.0.0.1:${process.env.API_PORT ?? 8000}` } },
  // Same policy as App\Http\Headers, so the browser tests notice what production would block.
  preview: { headers: { 'Content-Security-Policy': contentSecurityPolicy } },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], setupFiles: ['src/test/setup.ts'] },
})
