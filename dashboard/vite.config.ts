import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Le navigateur appelle uniquement /api/... sur le port 5173 :
// Vite relaie ces requêtes vers l'AutoScaler Spring Boot (port 8085).
// Prometheus (9090) et Docker ne sont jamais exposés au navigateur.
const AUTOSCALER_URL = process.env.AUTOSCALER_URL ?? 'http://localhost:8085';

const proxy = {
  '/api': { target: AUTOSCALER_URL, changeOrigin: false },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 5173, strictPort: true, proxy },
});
