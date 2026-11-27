import { initializeApp, type FirebaseApp, SDK_VERSION } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from "firebase/app-check";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  type GenerativeModel,
  type ModelParams,
  type OnDeviceParams,
} from "firebase/ai";
import { isLocalhost, loadSpikeConfig, type SpikeConfig } from "./config";
import { ISSUE_JSON_SCHEMA } from "./issue-schema";
import {
  ensurePersistenceReady,
  initializeIssuePersistence,
  type FirestorePersistenceStatus,
} from "./issue-persistence";
import { isViteProductionBuild } from "./persistence-mode";
import { validateProductionBuildEnv } from "./production-config";

export { InferenceMode, SDK_VERSION };

export interface CreateModelOptions {
  /** Configure hybrid structured JSON (cloud schema + on-device responseConstraint). */
  structuredIssueJson?: boolean;
  /** Declare text+image expectedInputs for on-device multimodal requests. */
  multimodalImage?: boolean;
}

export interface FirebaseServices {
  app: FirebaseApp;
  appCheck: AppCheck;
  config: SpikeConfig;
  persistence: FirestorePersistenceStatus;
  createModel: (
    mode: InferenceMode,
    options?: CreateModelOptions,
  ) => GenerativeModel;
}

let services: FirebaseServices | null = null;

/**
 * Enables the official App Check debug provider on localhost DEV only.
 * Must run before initializeAppCheck. Never commit a concrete debug token.
 * Never enable in production builds. Never add localhost to production
 * reCAPTCHA allowed domains.
 */
function enableAppCheckDebugProviderForLocalhost(): void {
  if (isViteProductionBuild() || import.meta.env.PROD) {
    return;
  }
  if (!isLocalhost()) {
    return;
  }
  // Official pattern: true causes the SDK to print a debug token in the console.
  // Register that token in Firebase Console > App Check > Manage debug tokens.
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
}

function assertProductionInitSafe(config: SpikeConfig): void {
  if (!isViteProductionBuild() && !import.meta.env.PROD) {
    return;
  }
  const validation = validateProductionBuildEnv({
    VITE_FIREBASE_API_KEY: config.firebase.apiKey,
    VITE_FIREBASE_AUTH_DOMAIN: config.firebase.authDomain,
    VITE_FIREBASE_PROJECT_ID: config.firebase.projectId,
    VITE_FIREBASE_STORAGE_BUCKET: config.firebase.storageBucket,
    VITE_FIREBASE_MESSAGING_SENDER_ID: config.firebase.messagingSenderId,
    VITE_FIREBASE_APP_ID: config.firebase.appId,
    VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: config.recaptchaEnterpriseSiteKey,
    VITE_PERSISTENCE_MODE: import.meta.env.VITE_PERSISTENCE_MODE,
    VITE_USE_FIRESTORE_EMULATOR: import.meta.env.VITE_USE_FIRESTORE_EMULATOR,
    VITE_FIRESTORE_EMULATOR_HOST: import.meta.env.VITE_FIRESTORE_EMULATOR_HOST,
    VITE_FIRESTORE_EMULATOR_PORT: import.meta.env.VITE_FIRESTORE_EMULATOR_PORT,
    VITE_AUTH_EMULATOR_HOST: import.meta.env.VITE_AUTH_EMULATOR_HOST,
    VITE_AUTH_EMULATOR_PORT: import.meta.env.VITE_AUTH_EMULATOR_PORT,
    VITE_STORAGE_EMULATOR_HOST: import.meta.env.VITE_STORAGE_EMULATOR_HOST,
    VITE_STORAGE_EMULATOR_PORT: import.meta.env.VITE_STORAGE_EMULATOR_PORT,
    VITE_JUDGE_PROJECT_ID: import.meta.env.VITE_JUDGE_PROJECT_ID,
    VITE_E2E_TEST_PROPOSAL: import.meta.env.VITE_E2E_TEST_PROPOSAL,
  });
  if (!validation.ok) {
    throw new Error(
      `GATE 5.1 refused Firebase init: ${validation.errors.join(" ")}`,
    );
  }
}

export function initializeFirebaseServices(): FirebaseServices {
  if (services) {
    return services;
  }

  const config = loadSpikeConfig();
  assertProductionInitSafe(config);
  const app = initializeApp(config.firebase);

  enableAppCheckDebugProviderForLocalhost();

  // Production and DEV both use genuine reCAPTCHA Enterprise attestation provider.
  // Debug token is DEV/localhost-only (never production).
  const appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(
      config.recaptchaEnterpriseSiteKey,
    ),
    isTokenAutoRefreshEnabled: true,
  });

  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const persistence = initializeIssuePersistence(app);

  services = {
    app,
    appCheck,
    config,
    persistence,
    createModel(mode: InferenceMode, options: CreateModelOptions = {}) {
      const inCloudParams: ModelParams = {
        // Override retired default gemini-2.5-flash-lite for cloud / hybrid fallback.
        model: "gemini-3.5-flash-lite",
      };
      const onDeviceParams: OnDeviceParams = {};

      if (options.structuredIssueJson) {
        inCloudParams.generationConfig = {
          responseMimeType: "application/json",
          responseSchema: ISSUE_JSON_SCHEMA,
        };
        onDeviceParams.promptOptions = {
          responseConstraint: ISSUE_JSON_SCHEMA,
        };
      }

      if (options.multimodalImage) {
        onDeviceParams.createOptions = {
          expectedInputs: [
            { type: "text", languages: ["en"] },
            { type: "image" },
          ],
          expectedOutputs: [{ type: "text", languages: ["en"] }],
        };
      }

      const hasOnDeviceParams =
        onDeviceParams.promptOptions != null ||
        onDeviceParams.createOptions != null;

      return getGenerativeModel(ai, {
        mode,
        inCloudParams,
        ...(hasOnDeviceParams ? { onDeviceParams } : {}),
      });
    },
  };

  return services;
}

export function getFirebaseServices(): FirebaseServices {
  if (!services) {
    throw new Error("Firebase services are not initialized.");
  }
  return services;
}

/**
 * Completes visitor Anonymous Auth when VITE_PERSISTENCE_MODE=visitor.
 * Legacy founder emulator mode is unchanged.
 */
export async function ensureFirebasePersistenceReady(): Promise<FirestorePersistenceStatus> {
  getFirebaseServices();
  const persistence = await ensurePersistenceReady();
  if (services) {
    services.persistence = persistence;
  }
  return persistence;
}
