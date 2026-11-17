/**
 * Seed the three GATE 4.7b fixtures into the isolated test emulator only.
 */

import { initializeApp, deleteApp } from "firebase/app";
import {
  connectFirestoreEmulator,
  doc,
  getFirestore,
  setDoc,
} from "firebase/firestore";

const HOST = process.env.FIELDPROOF_TEST_EMULATOR_HOST || "127.0.0.1";
const PORT = Number(process.env.FIELDPROOF_TEST_EMULATOR_PORT || "8081");
const PROJECT = process.env.FIELDPROOF_TEST_PROJECT_ID || "fieldproof-hybrid-test";

if (PORT === 8080) {
  throw new Error("Refusing to seed founder/dev emulator on port 8080");
}

const CREATED = "2026-11-16T18:00:00.000Z";

const fixtures = [
  {
    id: "gate47b-missing-pipe-coupling",
    title: "Missing Pipe Coupling",
    description: "Synthetic test: two pipe ends lack a coupling (demo diagram only).",
    originalNote: "Coupling missing between segments — synthetic fixture seed.",
    locationLabel: "Mechanical room A",
    status: "BLOCKED",
    blocker: true,
    responsiblePerson: "Demo Foreman A",
    suggestedNextAction: "Install correct coupling and re-check fit",
    syntheticFixtureId: "synthetic-jpeg-missing-coupling",
    readinessCondition: "Awaiting coupling delivery",
  },
  {
    id: "gate47b-area-inaccessible",
    title: "Area Inaccessible",
    description: "Synthetic test: scaffold/barrier blocks access (demo diagram only).",
    originalNote: "Cannot enter zone — synthetic fixture seed.",
    locationLabel: "Corridor B",
    status: "OPEN",
    blocker: true,
    responsiblePerson: null,
    suggestedNextAction: "Clear access path and reassess",
    syntheticFixtureId: "synthetic-jpeg-area-inaccessible",
    readinessCondition: null,
  },
  {
    id: "gate47b-damaged-fitting",
    title: "Damaged Fitting",
    description: "Synthetic test: cracked fitting on a pipe run (demo diagram only).",
    originalNote: "Fitting appears damaged — synthetic fixture seed.",
    locationLabel: "Pipe run Level 2",
    status: "PENDING_VERIFICATION",
    blocker: false,
    responsiblePerson: "Demo Verifier B",
    suggestedNextAction: "Verifier inspect and close or reopen",
    syntheticFixtureId: "synthetic-jpeg-damaged-fitting",
    readinessCondition: "Repair reported complete — pending verification",
  },
];

const app = initializeApp({ projectId: PROJECT }, "gate47b-seed");
const db = getFirestore(app);
connectFirestoreEmulator(db, HOST, PORT);

for (const fixture of fixtures) {
  const issue = {
    ...fixture,
    category: "general",
    createdAt: CREATED,
    updatedAt: CREATED,
    inferenceSource: "synthetic_test_seed",
    humanConfirmed: true,
    imageProvenance: "synthetic_fixture",
    userImageFileName: null,
    userImageMimeType: null,
    aiSuggestedLocation: null,
    clientSubmissionId: fixture.id,
  };
  const ref = doc(db, "issues", fixture.id);
  await setDoc(ref, issue);
  await setDoc(doc(ref, "audit", "seed-created"), {
    type: "issue_created",
    at: CREATED,
    inferenceSource: "synthetic_test_seed",
    humanConfirmed: true,
    clientSubmissionId: fixture.id,
    note: "Synthetic GATE 4.7b seed — not an AI inference result.",
  });
}

await deleteApp(app);
console.log(`[gate47b] Seeded ${fixtures.length} fixtures into ${HOST}:${PORT} (${PROJECT})`);
