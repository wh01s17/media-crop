import tailwindcss from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';
import vercel from './vercel.json' with { type: 'json' };

// Las pruebas usan las mismas cabeceras que producción, incluida la CSP.
const headers = Object.fromEntries(vercel.headers.flatMap(({ headers }) => headers.map(({ key, value }) => [key, value])));

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  worker: { format: 'es' },
  build: { target: 'es2022' },
  preview: { headers },
  test: { include: ['tests/unit/**/*.test.ts'] },
});
