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
} from "firebase/ai";
import { isLocalhost, loadSpikeConfig, type SpikeConfig } from "./config";

export { InferenceMode, SDK_VERSION };

export interface FirebaseServices {
  app: FirebaseApp;
  appCheck: AppCheck;
  config: SpikeConfig;
  createModel: (mode: InferenceMode) => GenerativeModel;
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

  services = {
    app,
    appCheck,
    config,
    createModel(mode: InferenceMode) {
      // Override retired default gemini-2.5-flash-lite for cloud / hybrid fallback.
      return getGenerativeModel(ai, {
        mode,
        inCloudParams: { model: "gemini-3.5-flash-lite" },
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
