import "./style.css";
import { getMissingConfigKeys, isLocalhost } from "./config";
import {
  InferenceMode,
  SDK_VERSION,
  ensureFirebasePersistenceReady,
  initializeFirebaseServices,
} from "./firebase";
import {
  initializeDeviceModelWithProgress,
  runCombinedJpegStructuredTest,
  runImageInferenceTest,
  runInferenceTest,
  runStructuredJsonTest,
  type DeviceModelInitResult,
  type InferenceTestResult,
} from "./ai-test";
import { isProductionVisitorPersistence } from "./issue-persistence";
import { confirmDiagnosticRun, type CloudCapableMode } from "./domain/cloud-consent";
import { ensureDemoSampleIssues } from "./demo-sample-init";
import { formatConfiguredProjectLabel } from "./domain/firestore-load-honesty";
import { initializeGate41Ui } from "./gate41-ui";
import { initializeGate42Ui } from "./gate42-ui";
import { initializeHomeUi } from "./home-ui";
import { initializeProductShell } from "./shell";
import { initializeShellChromeUi } from "./shell-chrome-ui";

const resultsEl = document.querySelector<HTMLPreElement>("#results");
const diagnosticsEl = document.querySelector<HTMLDListElement>("#diagnostics");
const configStatusEl = document.querySelector<HTMLElement>("#config-status");

const btnInit = document.querySelector<HTMLButtonElement>("#btn-init-device");
const btnOnlyOnDevice = document.querySelector<HTMLButtonElement>(
  "#btn-only-on-device",
);
const btnOnlyInCloud = document.querySelector<HTMLButtonElement>(
  "#btn-only-in-cloud",
);
const btnPreferOnDevice = document.querySelector<HTMLButtonElement>(
  "#btn-prefer-on-device",
);
const btnJpegOnDevice = document.querySelector<HTMLButtonElement>(
  "#btn-jpeg-on-device",
);
const btnPngOnDevice = document.querySelector<HTMLButtonElement>(
  "#btn-png-on-device",
);
const btnJpegInCloud = document.querySelector<HTMLButtonElement>(
  "#btn-jpeg-in-cloud",
);
const btnJsonOnDevice = document.querySelector<HTMLButtonElement>(
  "#btn-json-on-device",
);
const btnJsonInCloud = document.querySelector<HTMLButtonElement>(
  "#btn-json-in-cloud",
);
const btnCombinedOnDevice = document.querySelector<HTMLButtonElement>(
  "#btn-combined-on-device",
);
const btnCombinedInCloud = document.querySelector<HTMLButtonElement>(
  "#btn-combined-in-cloud",
);

const buttons = [
  btnInit,
  btnOnlyOnDevice,
  btnOnlyInCloud,
  btnPreferOnDevice,
  btnJpegOnDevice,
  btnPngOnDevice,
  btnJpegInCloud,
  btnJsonOnDevice,
  btnJsonInCloud,
  btnCombinedOnDevice,
  btnCombinedInCloud,
].filter((b): b is HTMLButtonElement => b != null);

function setBusy(busy: boolean): void {
  for (const button of buttons) {
    button.disabled = busy || !firebaseReady;
  }
}

let firebaseReady = false;
let lastRequestedMode = "—";

function writeResults(text: string): void {
  if (resultsEl) {
    resultsEl.textContent = text;
  }
}

function appendResults(text: string): void {
  if (resultsEl) {
    const current = resultsEl.textContent?.trim() ?? "";
    resultsEl.textContent =
      current && current !== "No tests run yet."
        ? `${current}\n\n${text}`
        : text;
  }
}

function renderDiagnostics(extra?: Record<string, string>): void {
  if (!diagnosticsEl) {
    return;
  }

  const rows: Array<[string, string]> = [
    ["Firebase SDK", SDK_VERSION],
    ["User agent", navigator.userAgent],
    ["Hostname", window.location.hostname],
    ["App Check debug mode", isLocalhost() ? "enabled (localhost)" : "off"],
    ["Requested mode", lastRequestedMode],
    ["Actual inference source", extra?.inferenceSource ?? "—"],
  ];

  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (key === "inferenceSource") {
        continue;
      }
      rows.push([key, value]);
    }
  }

  diagnosticsEl.replaceChildren();
  for (const [term, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = term;
    const dd = document.createElement("dd");
    dd.textContent = value;
    diagnosticsEl.append(dt, dd);
  }
}

function formatInitResult(result: DeviceModelInitResult): string {
  const lines = [
    "=== A. Initialize device model ===",
    `ok: ${result.ok}`,
    `elapsedMs: ${result.elapsedMs}`,
    `finalProgressPercent: ${result.finalProgressPercent ?? "n/a"}`,
  ];
  if (result.error) {
    lines.push(`error: ${result.error}`);
  }
  return lines.join("\n");
}

function formatInferenceResult(label: string, result: InferenceTestResult): string {
  const lines = [
    `=== ${label} ===`,
    `ok: ${result.ok}`,
    `gate: ${result.gate ?? "n/a"}`,
    `requestedMode: ${result.requestedMode}`,
    `inferenceSource: ${result.inferenceSource ?? "n/a"}`,
    `elapsedMs: ${result.elapsedMs}`,
  ];
  if (result.imageMimeType) {
    lines.push(`imageMimeType: ${result.imageMimeType}`);
  }
  if (result.structured != null) {
    lines.push(`structuredRequested: ${result.structured}`);
  }
  if (result.responseText != null) {
    lines.push(`responseText: ${result.responseText}`);
  }
  if (result.jsonValidation) {
    const v = result.jsonValidation;
    lines.push(`jsonParsed: ${v.parsed}`);
    lines.push(`jsonSchemaValid: ${v.schemaValid}`);
    lines.push(`missingFields: ${v.missingFields.join(", ") || "(none)"}`);
    lines.push(`typeErrors: ${v.typeErrors.join(", ") || "(none)"}`);
    lines.push(`proposalNote: ${v.note}`);
  }
  if (result.error) {
    lines.push(`error: ${result.error}`);
  }
  if (result.ok && result.inferenceSource == null) {
    lines.push(
      "note: SDK returned ok but inferenceSource was absent; treat as incomplete evidence.",
    );
  }
  return lines.join("\n");
}

async function onInitDeviceModel(): Promise<void> {
  lastRequestedMode = "initializeDeviceModel()";
  renderDiagnostics();
  setBusy(true);
  writeResults("Initializing device model… progress: 0%");

  try {
    const result = await initializeDeviceModelWithProgress((percent) => {
      writeResults(`Initializing device model… progress: ${percent}%`);
    });
    writeResults(formatInitResult(result));
    renderDiagnostics({
      inferenceSource: "—",
      "Last action": result.ok
        ? "device model initialized"
        : `init failed: ${result.error ?? "unknown"}`,
    });
  } finally {
    setBusy(false);
  }
}

function diagnosticModeKey(mode: InferenceMode): CloudCapableMode {
  switch (mode) {
    case InferenceMode.ONLY_ON_DEVICE:
      return "only_on_device";
    case InferenceMode.ONLY_IN_CLOUD:
      return "only_in_cloud";
    case InferenceMode.PREFER_IN_CLOUD:
      return "prefer_in_cloud";
    default:
      return "prefer_on_device";
  }
}

async function runLabeledTest(
  label: string,
  mode: InferenceMode,
  runner: () => Promise<InferenceTestResult>,
): Promise<void> {
  // GATE 6.2: cloud-capable diagnostics (C, D, G, I, K) are real, billable cloud
  // requests — require explicit confirmation on every click. On-device-only never prompts.
  if (
    !confirmDiagnosticRun(label, diagnosticModeKey(mode), (message) =>
      window.confirm(message),
    )
  ) {
    appendResults(`${label} cancelled — no cloud request was sent.`);
    return;
  }
  lastRequestedMode = label;
  renderDiagnostics({ inferenceSource: "pending…" });
  setBusy(true);
  appendResults(`Running ${label}…`);

  try {
    const result = await runner();
    if (resultsEl) {
      const body = resultsEl.textContent ?? "";
      const cleaned = body.replace(new RegExp(`\\n?Running ${label}…\\s*$`), "");
      resultsEl.textContent = cleaned.trim().length
        ? `${cleaned.trim()}\n\n${formatInferenceResult(label, result)}`
        : formatInferenceResult(label, result);
    }
    renderDiagnostics({
      inferenceSource: result.inferenceSource ?? "n/a",
      "Last action": result.ok ? `${label} succeeded` : `${label} failed`,
      ...(result.error ? { "Last error": result.error } : {}),
      ...(result.jsonValidation
        ? {
            "JSON valid": String(result.jsonValidation.schemaValid),
          }
        : {}),
    });
  } finally {
    setBusy(false);
  }
}

function showConfigError(missing: string[]): void {
  if (!configStatusEl) {
    return;
  }
  configStatusEl.className = "error topbar-system";
  configStatusEl.innerHTML = `
    <p><strong>Configuration missing</strong></p>
    <p>Missing keys: <code>${missing.join(", ")}</code></p>
  `;
}

function showConfigOk(projectId: string): void {
  if (!configStatusEl) {
    return;
  }
  configStatusEl.className = "ok config-status-compact topbar-system";
  const debugNote = isLocalhost()
    ? "App Check debug provider enabled for localhost. Project id is configuration only — not a live Firestore health check."
    : "Production App Check (reCAPTCHA Enterprise). Project id is configuration only — not a live Firestore health check.";
  configStatusEl.replaceChildren();
  const details = document.createElement("details");
  details.className = "tech-details";
  const summary = document.createElement("summary");
  // GATE 5.4C-R2: never present projectId as proof of an active backend connection.
  summary.textContent = formatConfiguredProjectLabel(projectId);
  const note = document.createElement("p");
  note.textContent = debugNote;
  details.append(summary, note);
  configStatusEl.append(details);
}

function bootstrap(): void {
  renderDiagnostics();

  const missing = getMissingConfigKeys();
  if (missing.length > 0) {
    showConfigError(missing);
    writeResults(
      "Configuration incomplete. Fill .env.local from .env.example, then restart npm run dev.",
    );
    setBusy(true);
    return;
  }

  void (async () => {
    try {
      const { config, persistence } = initializeFirebaseServices();
      try {
        await ensureFirebasePersistenceReady();
      } catch (persistErr) {
        const persistMessage =
          persistErr instanceof Error ? persistErr.message : String(persistErr);
        // Visitor mode fails closed; legacy mode is already ready after sync init.
        if (persistence.mode === "visitor") {
          throw new Error(persistMessage);
        }
      }
      firebaseReady = true;
      showConfigOk(config.firebase.projectId);
      setBusy(false);
      const persistNote =
        persistence.mode === "visitor"
          ? isProductionVisitorPersistence()
            ? " Persistence: production visitor-scoped Firestore (Anonymous Auth; access enforced by deployed Security Rules)."
            : " Persistence: visitor-scoped judge emulators (Anonymous Auth)."
          : " Persistence: legacy Firestore emulator (flat issues/).";
      // Mount UI listeners before demo sample ensure so issues-changed refreshes apply.
      initializeProductShell();
      initializeGate41Ui();
      initializeGate42Ui();
      initializeHomeUi();
      initializeShellChromeUi();
      const demoInit = await ensureDemoSampleIssues();
      const demoNote = demoInit.ok
        ? demoInit.skipped
          ? ` Demo samples: skipped (${demoInit.reason}).`
          : ` Demo samples: ensured ${demoInit.createdOrEnsured.length} synthetic records.`
        : ` Demo samples: failed (${demoInit.error}).`;
      writeResults(
        `Ready. Product workspaces: Capture Issue and Issue Board.${persistNote}${demoNote} Hybrid SDK Diagnostics A–K available when expanded. No automatic inference.`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (configStatusEl) {
        configStatusEl.className = "error topbar-system";
        configStatusEl.innerHTML = `<p><strong>Initialization failed</strong></p><p>${message}</p>`;
      }
      writeResults(`Initialization failed: ${message}`);
      setBusy(true);
      // Still paint truthful chrome where possible (status may show not-ready).
      try {
        initializeShellChromeUi();
      } catch {
        // ignore secondary chrome init failures
      }
    }
  })();

  btnInit?.addEventListener("click", () => {
    void onInitDeviceModel();
  });
  btnOnlyOnDevice?.addEventListener("click", () => {
    void runLabeledTest("B. ONLY_ON_DEVICE", InferenceMode.ONLY_ON_DEVICE, () =>
      runInferenceTest(InferenceMode.ONLY_ON_DEVICE),
    );
  });
  btnOnlyInCloud?.addEventListener("click", () => {
    void runLabeledTest("C. ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD, () =>
      runInferenceTest(InferenceMode.ONLY_IN_CLOUD),
    );
  });
  btnPreferOnDevice?.addEventListener("click", () => {
    void runLabeledTest("D. PREFER_ON_DEVICE", InferenceMode.PREFER_ON_DEVICE, () =>
      runInferenceTest(InferenceMode.PREFER_ON_DEVICE),
    );
  });

  btnJpegOnDevice?.addEventListener("click", () => {
    void runLabeledTest("E. JPEG ONLY_ON_DEVICE", InferenceMode.ONLY_ON_DEVICE, () =>
      runImageInferenceTest(InferenceMode.ONLY_ON_DEVICE, "image/jpeg"),
    );
  });
  btnPngOnDevice?.addEventListener("click", () => {
    void runLabeledTest("F. PNG ONLY_ON_DEVICE", InferenceMode.ONLY_ON_DEVICE, () =>
      runImageInferenceTest(InferenceMode.ONLY_ON_DEVICE, "image/png"),
    );
  });
  btnJpegInCloud?.addEventListener("click", () => {
    void runLabeledTest("G. JPEG ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD, () =>
      runImageInferenceTest(InferenceMode.ONLY_IN_CLOUD, "image/jpeg"),
    );
  });
  btnJsonOnDevice?.addEventListener("click", () => {
    void runLabeledTest("H. Structured JSON ONLY_ON_DEVICE", InferenceMode.ONLY_ON_DEVICE, () =>
      runStructuredJsonTest(InferenceMode.ONLY_ON_DEVICE),
    );
  });
  btnJsonInCloud?.addEventListener("click", () => {
    void runLabeledTest("I. Structured JSON ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD, () =>
      runStructuredJsonTest(InferenceMode.ONLY_IN_CLOUD),
    );
  });
  btnCombinedOnDevice?.addEventListener("click", () => {
    void runLabeledTest("J. Combined JPEG + JSON ONLY_ON_DEVICE", InferenceMode.ONLY_ON_DEVICE, () =>
      runCombinedJpegStructuredTest(InferenceMode.ONLY_ON_DEVICE),
    );
  });
  btnCombinedInCloud?.addEventListener("click", () => {
    void runLabeledTest("K. Combined JPEG + JSON ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD, () =>
      runCombinedJpegStructuredTest(InferenceMode.ONLY_IN_CLOUD),
    );
  });
}

bootstrap();
