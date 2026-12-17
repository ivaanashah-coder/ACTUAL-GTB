import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Two pages: the start screen (index.html) and the new game (play.html).
// Ivaan's original game is served untouched from public/classic.
export default defineConfig({
  base: './',
  resolve: { alias: { '@': resolve(__dirname, 'src') } },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: { index: resolve(__dirname, 'index.html'), play: resolve(__dirname, 'play.html') } },
  },
  worker: { format: 'es' },
  server: { port: 8080 },
});
