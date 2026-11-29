/**
 * GATE 6.3S — Issue Board UI write gate.
 *
 * Decides whether the client may *attempt* lifecycle/metadata persist calls.
 * Actual authorization remains the deployed Firestore Security Rules and the
 * persistence-layer guards (assertPersistenceAccessAllowed).
 */

export type BoardWritePersistenceStatus = {
  ready: boolean;
  message: string;
  usingEmulator: boolean;
};

export type BoardWriteGateResult =
  | { allowed: true; surface: "emulator" | "production-visitor" }
  | { allowed: false; error: string };

/**
 * Allow writes when:
 * - production visitor persistence is ready (Anonymous Auth + real Firestore), or
 * - local emulator persistence is ready (legacy founder emulator or visitor emulators).
 *
 * Never allow a ready=false context. Never treat a non-emulator, non-production-visitor
 * context as writable (blocks legacy flat production paths at the UI gate).
 */
export function evaluateBoardWriteGate(
  status: BoardWritePersistenceStatus,
  options: { isProductionVisitor: boolean },
): BoardWriteGateResult {
  if (!status.ready) {
    const fallback = options.isProductionVisitor
      ? "Write refused: production visitor Auth/Firestore is not ready."
      : "Write refused: Firestore is not ready. Connect the configured local emulator, or complete production visitor Auth.";
    return {
      allowed: false,
      error: status.message.trim() || fallback,
    };
  }

  if (options.isProductionVisitor) {
    return { allowed: true, surface: "production-visitor" };
  }

  if (!status.usingEmulator) {
    return {
      allowed: false,
      error:
        status.message.trim() ||
        "Write refused: legacy/non-emulator production writes are forbidden. Use visitor mode with Auth, or a local emulator.",
    };
  }

  return { allowed: true, surface: "emulator" };
}

export function boardWriteBusyMessage(
  kind: "lifecycle" | "metadata",
  surface: "emulator" | "production-visitor",
): string {
  const where =
    surface === "production-visitor"
      ? "production visitor Firestore"
      : "local emulator";
  return kind === "lifecycle"
    ? `Applying human transition (${where})…`
    : `Saving ownership/readiness (${where})…`;
}

export function boardWriteSuccessDetailMessage(
  issueStatus: string,
  surface: "emulator" | "production-visitor",
): string {
  const where =
    surface === "production-visitor"
      ? "production visitor Firestore"
      : "local emulator";
  return `Status now ${issueStatus} (via ${where}). Refreshing board + audit…`;
}
