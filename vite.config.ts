import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(({mode}) => {
  return {
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          ci: path.resolve(__dirname, 'ci.html'),
        },
      },
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // Live reload is OFF by default. This app runs long in-browser renders, and with HMR on,
      // any change to a watched file (a saved script/description, an .env edit, a code edit,
      // a server restart) makes Vite reload the page and kills every render in the batch.
      // Developers can opt in with ENABLE_HMR=true.
      hmr: process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true',
      watch: {
        ignored: [
          '**/youtube_channels.json',
          '**/*.json',
          '**/.env*',
          '**/*.{txt,md,srt,vtt,csv,log,py,pyc,mp4,webm,mov,mp3,wav,m4a,png,jpg,jpeg,webp,gif,bin}',
          '**/uploads/**',
          '**/output/**',
          '**/outputs/**',
          '**/videos/**',
          '**/channel_assets/**',
          '**/data/**',
          '**/test_output/**',
          '**/scripts/**',
          '**/fixtures/**',
          '**/docs/**',
          '**/temp/**',
          '**/tmp/**',
          '**/dist/**',
          '**/.git/**',
          '**/.claude/**',
          '**/.agents/**',
          '**/.kiro/**',
        ],
      },
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    },
    preview: {
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    },
  };
});
