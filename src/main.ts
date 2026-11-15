import "./style.css";
import { getMissingConfigKeys, isLocalhost } from "./config";
import {
  InferenceMode,
  SDK_VERSION,
  initializeFirebaseServices,
} from "./firebase";
import {
  initializeDeviceModelWithProgress,
  runInferenceTest,
  type DeviceModelInitResult,
  type InferenceTestResult,
} from "./ai-test";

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

const buttons = [
  btnInit,
  btnOnlyOnDevice,
  btnOnlyInCloud,
  btnPreferOnDevice,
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
    `requestedMode: ${result.requestedMode}`,
    `inferenceSource: ${result.inferenceSource ?? "n/a"}`,
    `elapsedMs: ${result.elapsedMs}`,
  ];
  if (result.responseText != null) {
    lines.push(`responseText: ${result.responseText}`);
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

async function onInferenceTest(
  label: string,
  mode: InferenceMode,
): Promise<void> {
  lastRequestedMode = label;
  renderDiagnostics({ inferenceSource: "pending…" });
  setBusy(true);
  appendResults(`Running ${label}…`);

  try {
    const result = await runInferenceTest(mode);
    // Replace the trailing "Running…" line with the full result block.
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
    });
  } finally {
    setBusy(false);
  }
}

function showConfigError(missing: string[]): void {
  if (!configStatusEl) {
    return;
  }
  configStatusEl.classList.add("error");
  configStatusEl.innerHTML = `
    <p><strong>Firebase configuration missing</strong></p>
    <p>Copy <code>.env.example</code> to <code>.env.local</code> and set founder-provided values.</p>
    <p>Missing keys: <code>${missing.join(", ")}</code></p>
    <p>Tests are disabled until configuration is present. No mock responses will be returned.</p>
  `;
}

function showConfigOk(projectId: string): void {
  if (!configStatusEl) {
    return;
  }
  configStatusEl.classList.add("ok");
  const debugNote = isLocalhost()
    ? "App Check debug provider enabled for localhost. Register the console debug token in Firebase Console before cloud tests."
    : "Production App Check path (reCAPTCHA Enterprise). Debug token is not enabled.";
  configStatusEl.innerHTML = `
    <p><strong>Firebase configured</strong> for project <code>${projectId}</code>.</p>
    <p>${debugNote}</p>
  `;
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

  try {
    const { config } = initializeFirebaseServices();
    firebaseReady = true;
    showConfigOk(config.firebase.projectId);
    setBusy(false);
    writeResults(
      "Ready. Use A to initialize the on-device model from a user click, then run B/C/D.",
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (configStatusEl) {
      configStatusEl.classList.add("error");
      configStatusEl.innerHTML = `<p><strong>Initialization failed</strong></p><p>${message}</p>`;
    }
    writeResults(`Initialization failed: ${message}`);
    setBusy(true);
    return;
  }

  btnInit?.addEventListener("click", () => {
    void onInitDeviceModel();
  });
  btnOnlyOnDevice?.addEventListener("click", () => {
    void onInferenceTest("B. ONLY_ON_DEVICE", InferenceMode.ONLY_ON_DEVICE);
  });
  btnOnlyInCloud?.addEventListener("click", () => {
    void onInferenceTest("C. ONLY_IN_CLOUD", InferenceMode.ONLY_IN_CLOUD);
  });
  btnPreferOnDevice?.addEventListener("click", () => {
    void onInferenceTest(
      "D. PREFER_ON_DEVICE",
      InferenceMode.PREFER_ON_DEVICE,
    );
  });
}

bootstrap();
