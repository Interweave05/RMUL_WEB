import { defineConfig } from 'vite';
export default defineConfig({
  build: { target: 'es2022', assetsDir: 'bundle', chunkSizeWarningLimit: 1600 },
  server: { port: 5173, proxy: { '/ws': { target: 'ws://localhost:5180', ws: true }, '/stats': 'http://localhost:5180', '/leaderboard': 'http://localhost:5180' } },
});
