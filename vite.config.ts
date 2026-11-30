import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  worker: { format:'es' },
  build: {
    rollupOptions: {
      input:{app:'index.html',lab:'model-lab.html'},
      output:{manualChunks(id){if(id.includes('@tensorflow'))return 'ai-tensorflow';}},
    },
  },
  plugins: [VitePWA({
    registerType: 'prompt',
    includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
    manifest: {
      name: 'Note Follower · 나의 속도로 연주하기',
      short_name: 'Note Follower',
      description: 'MusicXML 악보를 피아노 연주에 맞춰 따라가는 연습 앱',
      lang: 'ko',
      theme_color: '#123e39',
      background_color: '#f3f5f6',
      display: 'standalone',
      start_url: './',
      icons: [
        { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
    },
    workbox: {
      globPatterns: ['**/*.{js,css,html,svg,webmanifest,musicxml}'],
      globIgnores:['**/ai-*.js','**/models/**','**/ai-runtime/**'],
      maximumFileSizeToCacheInBytes: 8000000,
      runtimeCaching:[{urlPattern:({url})=>url.origin===self.location.origin&&(/\/(models|ai-runtime|lab)\//.test(url.pathname)||/\/assets\/ai-/.test(url.pathname)),handler:'CacheFirst',options:{cacheName:'note-follower-ai-v0.3.0',expiration:{maxEntries:30,maxAgeSeconds:2592000},cacheableResponse:{statuses:[200]}}}],
    },
  })],
});
