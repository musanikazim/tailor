import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the API runs on port 3000. The web app is served on 8080,
// the same address users open in Docker, and passes API and sign-in calls on.
const api = process.env.API_ORIGIN ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 8080,
    strictPort: true,
    proxy: {
      '/api': { target: api, xfwd: true },
      '/oidc': { target: api, xfwd: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
