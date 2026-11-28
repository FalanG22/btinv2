import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  // Sin esto Vite sube de carpeta y toma el postcss.config.mjs de la web (tailwind), que la APK no usa.
  css: { postcss: { plugins: [] } },
  build: { outDir: 'dist', target: 'es2019' }, // WebView viejo de las TC20: se compila a JS conservador
  server: { fs: { allow: ['..'] } }, // deja importar src/lib/label.ts de la web
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
