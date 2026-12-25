import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  resolve: {
    preserveSymlinks: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 750,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 20 },
            { name: 'react-three', test: /@react-three[\\/]fiber/, priority: 18 },
            { name: 'drei', test: /@react-three[\\/]drei|node_modules[\\/]three-stdlib|troika/, priority: 16 },
            {
              name: 'charts',
              test: /recharts|node_modules[\\/]d3-|victory-vendor/,
              priority: 10,
            },
            {
              name: 'motion',
              test: /framer-motion|motion-dom|motion-utils/,
              priority: 10,
            },
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 10,
            },
            { name: 'ui-vendor', test: /zustand|lucide-react/, priority: 10 },
          ],
        },
      },
    },
  },
})
