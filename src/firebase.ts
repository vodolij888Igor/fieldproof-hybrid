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
 * Enables the official App Check debug provider on localhost only.
 * Must run before initializeAppCheck. Never commit a concrete debug token.
 * Never add localhost to reCAPTCHA allowed domains.
 */
function enableAppCheckDebugProviderForLocalhost(): void {
  if (!isLocalhost()) {
    return;
  }
  // Official pattern: true causes the SDK to print a debug token in the console.
  // Register that token in Firebase Console > App Check > Manage debug tokens.
  self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
}

export function initializeFirebaseServices(): FirebaseServices {
  if (services) {
    return services;
  }

  const config = loadSpikeConfig();
  const app = initializeApp(config.firebase);

  enableAppCheckDebugProviderForLocalhost();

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
