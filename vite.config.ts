import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const pythonApiTarget = process.env.PYTHON_API_URL ?? 'http://127.0.0.1:8765';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/python-api': {
        target: pythonApiTarget,
        rewrite: path => path.replace(/^\/python-api/, ''),
      },
    },
  },
  preview: {
    proxy: {
      '/python-api': {
        target: pythonApiTarget,
        rewrite: path => path.replace(/^\/python-api/, ''),
      },
    },
  },
});
