import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const packagingIndex = new URL('./public/assets/packaging/index.html', import.meta.url);
const packagingEntry = existsSync(packagingIndex)
  ? '/assets/packaging/index.html?v=' + createHash('sha256').update(readFileSync(packagingIndex)).digest('hex').slice(0, 16)
  : null;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __PACKAGING_ENTRY__: JSON.stringify(packagingEntry),
  },
  server: { proxy: { '/api': process.env.STANDARD_TIME_API_TARGET || 'http://127.0.0.1:8000' } },
  build: { chunkSizeWarningLimit: 600 },
});

