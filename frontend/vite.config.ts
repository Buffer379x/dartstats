import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

const version = process.env.APP_VERSION ?? 'dev'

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
        background_color: '#10141C',
        theme_color: '#10141C',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Only the app shell. API responses are personal and never cached here.
        globPatterns: ['assets/**/*.{js,css,woff2}', 'icons/*.{png,svg}'],
        // Laravel serves the shell at "/", there is no public index.html.
        additionalManifestEntries: [{ url: '/', revision: version === 'dev' ? String(Date.now()) : version }],
        navigateFallback: '/',
        navigateFallbackDenylist: [/^\/api\//, /\/[^/]+\.[^/]+$/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], setupFiles: ['src/test/setup.ts'] },
})
