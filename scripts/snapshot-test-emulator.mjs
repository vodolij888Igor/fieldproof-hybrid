/**
 * Durable JSON snapshot of the isolated test emulator (issues + audit).
 * Used when firebase emulators:export hits Windows rename EPERM.
 * Never targets port 8080.
 */

import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, deleteApp } from "firebase/app";
import {
  collection,
  connectFirestoreEmulator,
  getDocs,
  getFirestore,
} from "firebase/firestore";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOST = process.env.FIELDPROOF_TEST_EMULATOR_HOST || "127.0.0.1";
const PORT = Number(process.env.FIELDPROOF_TEST_EMULATOR_PORT || "8081");
const PROJECT = process.env.FIELDPROOF_TEST_PROJECT_ID || "fieldproof-hybrid-test";
const OUT = resolve(ROOT, ".emulator-test-snapshots", "gate47b-latest");

if (PORT === 8080) {
  throw new Error("Refusing snapshot of founder/dev emulator on port 8080");
}

const app = initializeApp({ projectId: PROJECT }, "gate47b-snapshot");
const db = getFirestore(app);
connectFirestoreEmulator(db, HOST, PORT);

const issuesSnap = await getDocs(collection(db, "issues"));
const issues = [];
for (const issueDoc of issuesSnap.docs) {
  const auditsSnap = await getDocs(collection(issueDoc.ref, "audit"));
  issues.push({
    id: issueDoc.id,
    data: issueDoc.data(),
    audit: auditsSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
  });
}

if (existsSync(OUT)) {
  rmSync(OUT, { recursive: true, force: true });
}
mkdirSync(OUT, { recursive: true });
writeFileSync(
  resolve(OUT, "manifest.json"),
  JSON.stringify(
    {
      format: "fieldproof-gate47b-json-v1",
      projectId: PROJECT,
      host: HOST,
      port: PORT,
      issueCount: issues.length,
      exportedAt: new Date().toISOString(),
      note: "Synthetic test snapshot — not AI inference evidence. Prefer firebase emulators:export when the host OS allows.",
    },
    null,
    2,
  ),
  "utf8",
);
writeFileSync(resolve(OUT, "issues.json"), JSON.stringify(issues, null, 2), "utf8");

await deleteApp(app);
console.log(`[gate47b] JSON snapshot wrote ${issues.length} issues to ${OUT}`);
