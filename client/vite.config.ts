import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  css: {
    postcss: './postcss.config.cjs',
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-echarts-react',
              test: /node_modules[\\/]echarts-for-react/,
              priority: 3,
            },
            {
              name: 'vendor-zrender',
              test: /node_modules[\\/]zrender/,
              priority: 2,
            },
            {
              name: 'vendor-echarts',
              test: /node_modules[\\/]echarts/,
              priority: 1,
              maxSize: 400 * 1024,
            },
          ],
        },
      },
    },
  },
  server: {
    allowedHosts: ['lens.tagof.org'],
    proxy: {
      '/api': {
        target: process.env.LENS_API_PROXY_TARGET ?? 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})
