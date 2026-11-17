/**
 * GATE 4.7b — verify an imported emulator snapshot retains the three fixtures.
 * Activated when FIELDPROOF_RESTORE_CHECK=1 after scripts/run-emulator-integration.mjs
 * restarts the isolated emulator with --import.
 */

import { describe, expect, it, beforeAll, afterAll } from "vitest";
import {
  connectIsolatedTestFirestore,
  disposeIsolatedTestFirestore,
  listAuditsFromEmulator,
  listIssuesFromEmulator,
  type IsolatedEmulatorHandle,
} from "../test-support/isolated-firestore";
import {
  FIXTURE_IDS,
  FOUNDER_EMULATOR_PORT,
} from "../test-support/three-issue-fixtures";

const runRestore = process.env.FIELDPROOF_RESTORE_CHECK === "1";

describe.runIf(runRestore)(
  "GATE 4.7b emulator export/import restore check",
  () => {
    let handle: IsolatedEmulatorHandle;

    beforeAll(async () => {
      handle = await connectIsolatedTestFirestore("gate47b-restore");
      expect(handle.port).not.toBe(FOUNDER_EMULATOR_PORT);
    });

    afterAll(async () => {
      if (handle) {
        await disposeIsolatedTestFirestore(handle);
      }
    });

    it("restores the same three issue IDs without duplicates", async () => {
      const issues = await listIssuesFromEmulator(handle.db);
      const ids = issues.map((i) => i.id).sort();
      expect(ids).toEqual(
        [
          FIXTURE_IDS.areaInaccessible,
          FIXTURE_IDS.damagedFitting,
          FIXTURE_IDS.missingPipe,
        ].sort(),
      );
      expect(new Set(ids).size).toBe(3);
    });

    it("restores per-issue audit history without cross-mixing", async () => {
      for (const id of Object.values(FIXTURE_IDS)) {
        const audits = await listAuditsFromEmulator(handle.db, id);
        expect(audits.length).toBeGreaterThanOrEqual(1);
        const blob = JSON.stringify(audits);
        for (const other of Object.values(FIXTURE_IDS)) {
          if (other !== id) {
            expect(blob).not.toContain(other);
          }
        }
      }
    });
  },
);

describe.skipIf(runRestore)(
  "GATE 4.7b emulator restore check (skipped unless FIELDPROOF_RESTORE_CHECK=1)",
  () => {
    it("placeholder so the file loads cleanly in the main integration run", () => {
      expect(true).toBe(true);
    });
  },
);
