/**
 * Restore gate47b JSON snapshot into the isolated test emulator only.
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp, deleteApp } from "firebase/app";
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  setDoc,
} from "firebase/firestore";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOST = process.env.FIELDPROOF_TEST_EMULATOR_HOST || "127.0.0.1";
const PORT = Number(process.env.FIELDPROOF_TEST_EMULATOR_PORT || "8081");
const PROJECT = process.env.FIELDPROOF_TEST_PROJECT_ID || "fieldproof-hybrid-test";
const SNAPSHOT = resolve(ROOT, ".emulator-test-snapshots", "gate47b-latest", "issues.json");

if (PORT === 8080) {
  throw new Error("Refusing restore into founder/dev emulator on port 8080");
}

const issues = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
const app = initializeApp({ projectId: PROJECT }, "gate47b-restore-seed");
const db = getFirestore(app);
connectFirestoreEmulator(db, HOST, PORT);

const existing = await getDocs(collection(db, "issues"));
for (const issueDoc of existing.docs) {
  const audits = await getDocs(collection(issueDoc.ref, "audit"));
  for (const auditDoc of audits.docs) {
    await deleteDoc(auditDoc.ref);
  }
  await deleteDoc(issueDoc.ref);
}

for (const issue of issues) {
  const ref = doc(db, "issues", issue.id);
  await setDoc(ref, issue.data);
  for (const event of issue.audit) {
    await setDoc(doc(ref, "audit", event.id), event.data);
  }
}

await deleteApp(app);
console.log(`[gate47b] Restored ${issues.length} issues from JSON snapshot into ${HOST}:${PORT}`);
