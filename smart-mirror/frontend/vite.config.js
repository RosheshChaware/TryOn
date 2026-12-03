import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = process.env.VITE_API_PROXY_TARGET || env.VITE_API_PROXY_TARGET || 'http://localhost:4000';

  return {
    plugins: [react(), tailwindcss()],
    optimizeDeps: {
      include: [
        'three',
        'three/examples/jsm/loaders/GLTFLoader.js',
        'three/examples/jsm/environments/RoomEnvironment.js',
        'three/examples/jsm/utils/SkeletonUtils.js',
        '@mediapipe/tasks-vision',
      ],
    },
    server: {
      port: 5173,
      strictPort: true,
      // Local-only origin in development: no CORS.
      proxy: {
        '/api': { target: apiTarget, changeOrigin: false },
        // Trailing slash: must not catch /mediapipe/ (local body-detection WASM files).
        '/media/': { target: apiTarget, changeOrigin: false },
      },
    },
    build: {
      // Three.js (~150 KB gzip) and MediaPipe Tasks Vision (~45 KB gzip) are lazy-loaded.
      chunkSizeWarningLimit: 1200,
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.{js,jsx}'],
    },
  };
});
