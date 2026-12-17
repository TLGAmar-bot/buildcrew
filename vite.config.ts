import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Deployed under a sub-path (GitHub Pages project site) by setting BASE_PATH,
// e.g. BASE_PATH=/buildcrew/. Defaults to '/' for local dev and root hosting.
const base = (() => {
  const raw = (process.env.BASE_PATH || '/').trim()
  return raw.endsWith('/') ? raw : `${raw}/`
})()

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'BuildCrew — Team projects, tasks & chat',
        short_name: 'BuildCrew',
        description:
          'Plan projects with your crew, assign tasks, confirm work together, and stay in sync with real-time chat.',
        theme_color: '#17151f',
        background_color: '#f4f2ed',
        display: 'standalone',
        orientation: 'any',
        // Relative to the manifest URL so the PWA works at any base path.
        start_url: '.',
        scope: '.',
        categories: ['productivity', 'business'],
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'My Work', short_name: 'My Work', url: '.', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'Chat', short_name: 'Chat', url: 'chat', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: `${base}index.html`,
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { port: 5173 },
})
