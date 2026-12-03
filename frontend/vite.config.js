import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/apple-touch-icon-180x180.png'],
      manifest: {
        id: '/',
        name: 'ACADOVA',
        short_name: 'ACADOVA',
        description: 'Your Personal Academic Intelligence Assistant — track attendance, timetables, calendars, exams, and study plans.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        theme_color: '#12282b',
        background_color: '#12282b',
        icons: [
          {
            src: '/icons/icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,svg,webp,woff2}'],
        cleanupOutdatedCaches: true,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Never cache API calls, auth sessions, PDF/image uploads, or private academic data.
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/api/') ||
              url.origin === 'https://acadova-backend.onrender.com',
            handler: 'NetworkOnly',
            method: 'GET',
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/api/') ||
              url.origin === 'https://acadova-backend.onrender.com',
            handler: 'NetworkOnly',
            method: 'POST',
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/api/') ||
              url.origin === 'https://acadova-backend.onrender.com',
            handler: 'NetworkOnly',
            method: 'PUT',
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/api/') ||
              url.origin === 'https://acadova-backend.onrender.com',
            handler: 'NetworkOnly',
            method: 'DELETE',
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        secure: false,
        timeout: 180000,
        proxyTimeout: 180000,
      },
    },
  },
});
