import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// base './' lets the same build run at any address, e.g. https://<user>.github.io/<repo>/
export default defineConfig(({ mode }) => {
  // The publish workflow sets VITE_APP_VERSION to the commit being published.
  const version = (loadEnv(mode, '.', 'VITE_').VITE_APP_VERSION || 'dev').slice(0, 7);
  return {
    base: './',
    define: { __APP_VERSION__: JSON.stringify(version) },
    plugins: [
      react(),
      {
        // version.json lets an open copy of the app notice that a newer one was published.
        name: 'version-file',
        apply: 'build',
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) + '\n' });
        },
      },
    ],
  };
});
