/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_POSTHOG_KEY?: string;
  readonly VITE_POSTHOG_REGION?: "us" | "eu";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
