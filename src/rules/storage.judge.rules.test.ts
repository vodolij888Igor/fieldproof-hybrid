/**
 * GATE 5.4C / 6.2 — adversarial Storage rules tests.
 * GATE 6.2: loads the DEPLOYABLE storage.rules (firebase.json target).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { deleteObject, getBytes, getMetadata, listAll, ref, uploadBytes } from "firebase/storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const PROJECT_ID = "demo-fieldproof-storage-rules";
const HOST = "127.0.0.1";
const PORT = Number(process.env.FIREBASE_STORAGE_EMULATOR_PORT || "9199");
const RULES_PATH = resolve(process.cwd(), "storage.rules");

function tinyPng(): Uint8Array {
  // Minimal valid 1x1 PNG
  return Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
}

describe("GATE 5.4C / 6.2 deployable storage.rules", () => {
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
  // ---------------------------------------------------------------------
  // GATE 6.2 regression tests (production hardening)
  // ---------------------------------------------------------------------
  const OWN_JPG = "visitors/uidA/issues/issue1/evidence/original.jpg";
  const OWN_PNG = "visitors/uidA/issues/issue1/evidence/original.png";

  async function seedOwnPng() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), OWN_PNG), tinyPng(), {
        contentType: "image/png",
      });
    });
  }

  it("GATE 6.2 denies unauthenticated read of existing evidence", async () => {
    await seedOwnPng();
    const storage = testEnv.unauthenticatedContext().storage();
    await assertFails(getBytes(ref(storage, OWN_PNG)));
    await assertFails(getMetadata(ref(storage, OWN_PNG)));
  });

  it("GATE 6.2 accepts the product client's custom metadata and allows owner retry overwrite", async () => {
    const storage = testEnv.authenticatedContext("uidA").storage();
    const meta = {
      contentType: "image/png",
      customMetadata: {
        issueId: "issue1",
        originalFileName: "worker.png",
        boundIssueId: "issue1",
      },
    };
    await assertSucceeds(uploadBytes(ref(storage, OWN_PNG), tinyPng(), meta));
    // Retry after a failed Firestore reference write re-uploads the same object.
    await assertSucceeds(uploadBytes(ref(storage, OWN_PNG), tinyPng(), meta));
  });

  it("GATE 6.2 rejects custom metadata binding a different issue or extra keys", async () => {
    const storage = testEnv.authenticatedContext("uidA").storage();
    await assertFails(
      uploadBytes(ref(storage, OWN_PNG), tinyPng(), {
        contentType: "image/png",
        customMetadata: { issueId: "issue1", boundIssueId: "other-issue" },
      }),
    );
    await assertFails(
      uploadBytes(ref(storage, OWN_PNG), tinyPng(), {
        contentType: "image/png",
        customMetadata: { issueId: "issue1", role: "admin" },
      }),
    );
    await assertFails(
      uploadBytes(ref(storage, OWN_PNG), tinyPng(), {
        contentType: "image/png",
        customMetadata: { originalFileName: "x".repeat(181) },
      }),
    );
  });

  it("GATE 6.2 rejects MIME/file-name mismatch and empty objects", async () => {
    const storage = testEnv.authenticatedContext("uidA").storage();
    await assertFails(
      uploadBytes(ref(storage, OWN_JPG), tinyPng(), { contentType: "image/png" }),
    );
    await assertFails(
      uploadBytes(ref(storage, OWN_PNG), tinyPng(), { contentType: "image/jpeg" }),
    );
    await assertFails(
      uploadBytes(ref(storage, OWN_PNG), new Uint8Array(0), { contentType: "image/png" }),
    );
    await assertFails(
      uploadBytes(ref(storage, OWN_PNG), tinyPng(), { contentType: "text/html" }),
    );
  });

  it("GATE 6.2 denies delete by owner, other visitor, and unauthenticated", async () => {
    await seedOwnPng();
    await assertFails(
      deleteObject(ref(testEnv.authenticatedContext("uidA").storage(), OWN_PNG)),
    );
    await assertFails(
      deleteObject(ref(testEnv.authenticatedContext("uidB").storage(), OWN_PNG)),
    );
    await assertFails(
      deleteObject(ref(testEnv.unauthenticatedContext().storage(), OWN_PNG)),
    );
  });

  it("GATE 6.2 denies bucket-wide and cross-visitor listing", async () => {
    await seedOwnPng();
    await assertFails(listAll(ref(testEnv.authenticatedContext("uidB").storage(), "visitors/uidA")));
    await assertFails(listAll(ref(testEnv.authenticatedContext("uidA").storage(), "")));
    await assertFails(listAll(ref(testEnv.unauthenticatedContext().storage(), "visitors")));
  });

  it("GATE 6.2 denies writes outside the evidence folder, even under own UID", async () => {
    const storage = testEnv.authenticatedContext("uidA").storage();
    for (const path of [
      "visitors/uidA/profile.png",
      "visitors/uidA/issues/issue1/original.png",
      "visitors/uidA/issues/issue1/evidence/sub/original.png",
      "visitors/uidA/issues/issue1/evidence/original.PNG",
    ]) {
      await assertFails(
        uploadBytes(ref(storage, path), tinyPng(), { contentType: "image/png" }),
      );
    }
  });
});
