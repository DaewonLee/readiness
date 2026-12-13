import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' lets the same build run at any address, e.g. https://<user>.github.io/<repo>/
export default defineConfig({
  base: './',
  plugins: [react()],
});
