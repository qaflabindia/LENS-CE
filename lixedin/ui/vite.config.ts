import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.LIXEDIN_API_PROXY_TARGET ?? 'http://localhost:4001';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 4002,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
});
