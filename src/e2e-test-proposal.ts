/**
 * GATE 4.8d — development-only synthetic proposal injection for browser E2E.
 *
 * NEVER available in production builds.
 * NEVER claims on_device / in_cloud SDK inference.
 * NEVER bypasses human Confirm.
 */

import { JUDGE_DEMO_PROJECT_ID, resolvePersistenceMode } from "./persistence-mode";

/** Explicit non-SDK marker stored as inferenceSource for test proposals only. */
export const TEST_PROPOSAL_INFERENCE_SOURCE =
  "TEST PROPOSAL — NOT AI INFERENCE";

function readEnv(key: string): string {
  const value = import.meta.env[key];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Fail closed unless every gate is met:
 * - Vite DEV (not production build)
 * - Explicit VITE_E2E_TEST_PROPOSAL=true
 * - Visitor persistence mode
 * - demo- judge project id
 */
export function isE2ETestProposalEnabled(): boolean {
  // Hard deny in any production build — never ship test proposal injection.
  if (import.meta.env.PROD || !import.meta.env.DEV) {
    return false;
  }
  if (readEnv("VITE_E2E_TEST_PROPOSAL") !== "true") {
    return false;
  }
  if (resolvePersistenceMode() !== "visitor") {
    return false;
  }
  const projectId = readEnv("VITE_JUDGE_PROJECT_ID") || JUDGE_DEMO_PROJECT_ID;
  if (!projectId.startsWith("demo-")) {
    return false;
  }
  return true;
}

export function redactUidFingerprint(uid: string): string {
  const trimmed = uid.trim();
  if (trimmed.length < 8) {
    return "uid:***";
  }
  return `uid:${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}
