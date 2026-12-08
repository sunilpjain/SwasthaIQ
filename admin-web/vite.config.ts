import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from CloudFront at /admin (see infra/lib/web-stack.ts).
export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  // The shared package is CommonJS; pre-bundle it so the dev server can import it (the build
  // already converts it).
  optimizeDeps: { include: ['@swasthyaiq/shared'] },
  build: { outDir: 'dist/admin', emptyOutDir: true },
});
