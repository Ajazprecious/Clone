import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), '');
  const apiTarget = env.VITE_DEV_API_TARGET || 'http://127.0.0.1:8787';
  const apiProxy = { target: apiTarget, changeOrigin: true };

  return {
    plugins: [react()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      proxy: {
        '/api': apiProxy,
        '/media': apiProxy,
        '/catalog-media': apiProxy,
      },
    },
    build: { sourcemap: false },
  };
});
