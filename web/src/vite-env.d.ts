/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  readonly VITE_DEV_LOGIN?: string;
}

/** The published commit (7 characters), or 'dev' for local builds. */
declare const __APP_VERSION__: string;
