import { defineConfig } from 'vite';

// The engine answers no cross-origin request, so the page and /api share one
// address: here through this proxy, on a site through its web server (README).
const proxy = { '/api': { target: process.env.VOLCA_ENGINE ?? 'http://127.0.0.1:8080', changeOrigin: true } };

export default defineConfig({
  base: './',
  server: { proxy },
  preview: { proxy },
  build: { target: 'es2023', chunkSizeWarningLimit: 1200, license: { fileName: 'licenses.txt' } },
});
