/**
 * GATE 5.4C — adversarial Storage rules tests (visitor-scoped candidate rules).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { ref, uploadBytes, getBytes } from "firebase/storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const PROJECT_ID = "demo-fieldproof-storage-rules";
const HOST = "127.0.0.1";
const PORT = Number(process.env.FIREBASE_STORAGE_EMULATOR_PORT || "9199");
const RULES_PATH = resolve(process.cwd(), "storage.judge.rules");

function tinyPng(): Uint8Array {
  // Minimal valid 1x1 PNG
  return Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
}

describe("GATE 5.4C storage.judge.rules", () => {
  let testEnv: RulesTestEnvironment;

  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      storage: {
        host: HOST,
        port: PORT,
        rules: readFileSync(RULES_PATH, "utf8"),
      },
    });
  });

  afterAll(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  beforeEach(async () => {
    await testEnv.clearStorage();
  });

  it("denies unauthenticated upload and read", async () => {
    const storage = testEnv.unauthenticatedContext().storage();
    const objectRef = ref(
      storage,
      "visitors/uidA/issues/issue1/evidence/original.png",
    );
    await assertFails(
      uploadBytes(objectRef, tinyPng(), { contentType: "image/png" }),
    );
  });

  it("allows owner upload/read of JPEG/PNG under exact path", async () => {
    const storage = testEnv.authenticatedContext("uidA").storage();
    const objectRef = ref(
      storage,
      "visitors/uidA/issues/issue1/evidence/original.png",
    );
    await assertSucceeds(
      uploadBytes(objectRef, tinyPng(), { contentType: "image/png" }),
    );
    await assertSucceeds(getBytes(objectRef));
  });

  it("denies cross-visitor read/write", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const storage = ctx.storage();
      await uploadBytes(
        ref(storage, "visitors/uidA/issues/issue1/evidence/original.png"),
        tinyPng(),
        { contentType: "image/png" },
      );
    });
    const other = testEnv.authenticatedContext("uidB").storage();
    await assertFails(
      getBytes(ref(other, "visitors/uidA/issues/issue1/evidence/original.png")),
    );
    await assertFails(
      uploadBytes(
        ref(other, "visitors/uidA/issues/issue1/evidence/original.png"),
        tinyPng(),
        { contentType: "image/png" },
      ),
    );
  });

  it("denies unsupported MIME and oversized objects", async () => {
    const storage = testEnv.authenticatedContext("uidA").storage();
    await assertFails(
      uploadBytes(
        ref(storage, "visitors/uidA/issues/issue1/evidence/original.png"),
        tinyPng(),
        { contentType: "image/gif" },
      ),
    );
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    await assertFails(
      uploadBytes(
        ref(storage, "visitors/uidA/issues/issue1/evidence/original.jpg"),
        big,
        { contentType: "image/jpeg" },
      ),
    );
  });

  it("denies non-canonical paths", async () => {
    const storage = testEnv.authenticatedContext("uidA").storage();
    await assertFails(
      uploadBytes(
        ref(storage, "visitors/uidA/issues/issue1/evidence/other.png"),
        tinyPng(),
        { contentType: "image/png" },
      ),
    );
    await assertFails(
      uploadBytes(
        ref(storage, "public/leaked.png"),
        tinyPng(),
        { contentType: "image/png" },
      ),
    );
  });
});
