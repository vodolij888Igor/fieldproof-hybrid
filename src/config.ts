export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export interface SpikeConfig {
  firebase: FirebaseWebConfig;
  recaptchaEnterpriseSiteKey: string;
}

const REQUIRED_ENV_KEYS = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_STORAGE_BUCKET",
  "VITE_FIREBASE_MESSAGING_SENDER_ID",
  "VITE_FIREBASE_APP_ID",
  "VITE_RECAPTCHA_ENTERPRISE_SITE_KEY",
] as const;

function readEnv(key: (typeof REQUIRED_ENV_KEYS)[number]): string {
  const value = import.meta.env[key];
  return typeof value === "string" ? value.trim() : "";
}

export function getMissingConfigKeys(): string[] {
  return REQUIRED_ENV_KEYS.filter((key) => readEnv(key).length === 0);
}

export function loadSpikeConfig(): SpikeConfig {
  const missing = getMissingConfigKeys();
  if (missing.length > 0) {
    throw new Error(
      `Missing Firebase configuration. Create .env.local from .env.example and set: ${missing.join(", ")}`,
    );
  }

  return {
    firebase: {
      apiKey: readEnv("VITE_FIREBASE_API_KEY"),
      authDomain: readEnv("VITE_FIREBASE_AUTH_DOMAIN"),
      projectId: readEnv("VITE_FIREBASE_PROJECT_ID"),
      storageBucket: readEnv("VITE_FIREBASE_STORAGE_BUCKET"),
      messagingSenderId: readEnv("VITE_FIREBASE_MESSAGING_SENDER_ID"),
      appId: readEnv("VITE_FIREBASE_APP_ID"),
    },
    recaptchaEnterpriseSiteKey: readEnv("VITE_RECAPTCHA_ENTERPRISE_SITE_KEY"),
  };
}

export function isLocalhost(): boolean {
  if (typeof window !== "undefined" && window.location?.hostname) {
    const host = window.location.hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  }
  // Node / Vitest: only treat as local when an emulator harness is explicitly configured.
  const emulatorHost =
    (typeof process !== "undefined" && process.env.FIRESTORE_EMULATOR_HOST) ||
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_FIRESTORE_EMULATOR_HOST) ||
    "";
  const mode =
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_PERSISTENCE_MODE) ||
    (typeof process !== "undefined" && process.env.VITE_PERSISTENCE_MODE) ||
    "";
  return (
    String(emulatorHost).length > 0 ||
    mode === "visitor" ||
    mode === "judge"
  );
}
