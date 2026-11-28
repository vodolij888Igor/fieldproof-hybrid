/**
 * GATE 6.2 — release verifier policy: deployable rules must be the verified
 * visitor-scoped rules; unsafe variants must fail. Pure / offline.
 *
 * Behavior is proven by the isolated emulator suites (test:rules,
 * test:storage-rules); this file covers the verifier's structural guard and
 * the attestation drift check.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeRules,
  evaluateBundlePublicConfig,
  evaluateDeployableRules,
  evaluateRulesAttestation,
  findAppCheckDebugBypass,
  parseRulesAllows,
  sha256,
  stripRulesComments,
} from "../scripts/release-policy.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const read = (name: string) => readFileSync(resolve(ROOT, name), "utf8");

const firestoreRules = read("firestore.rules");
const storageRules = read("storage.rules");

const DENY_ALL_FIRESTORE = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }
  }
}`;

const DENY_ALL_STORAGE = `rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /{allPaths=**} {
      allow read, write: if false;
    }
  }
}`;

const OPEN_FIRESTORE = DENY_ALL_FIRESTORE.replace("if false", "if true");
const OPEN_STORAGE = DENY_ALL_STORAGE.replace("if false", "if true");

describe("GATE 6.2 deployable rules files", () => {
  it("firebase.json deploys the same files the rules tests load", () => {
    const fb = JSON.parse(read("firebase.json"));
    expect(fb.firestore.rules).toBe("firestore.rules");
    expect(fb.storage.rules).toBe("storage.rules");
    for (const cfg of ["firebase.emulator.rules-test.json", "firebase.emulator.judge-integration.json"]) {
      const emu = JSON.parse(read(cfg));
      if (emu.firestore) expect(emu.firestore.rules, cfg).toBe("firestore.rules");
      if (emu.storage) expect(emu.storage.rules, cfg).toBe("storage.rules");
    }
    expect(read("src/rules/firestore.judge.rules.test.ts")).toMatch(
      /resolve\(process\.cwd\(\), "firestore\.rules"\)/,
    );
    expect(read("src/rules/storage.judge.rules.test.ts")).toMatch(
      /resolve\(process\.cwd\(\), "storage\.rules"\)/,
    );
  });

  it("judge rules files are byte-identical mirrors (no drift)", () => {
    expect(read("firestore.judge.rules")).toBe(firestoreRules);
    expect(read("storage.judge.rules")).toBe(storageRules);
  });

  it("deployable rules pass the structural policy and are not deny-all", () => {
    const result = evaluateDeployableRules({
      firestoreRules,
      storageRules,
      firestoreMirror: read("firestore.judge.rules"),
      storageMirror: read("storage.judge.rules"),
      functionalRelease: true,
    });
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.firestore.denyAll).toBe(false);
    expect(result.storage.denyAll).toBe(false);
  });

  it("deployable rules keep the required production controls", () => {
    const fs = stripRulesComments(firestoreRules);
    expect(fs).toMatch(/match \/visitors\/\{uid\}\/issues\/\{issueId\}/);
    expect(fs).toMatch(/allow delete: if false;/);
    expect(fs).toMatch(/allow update, delete: if false;/);
    expect(fs).toMatch(/!exists\(auditPath\(uid, issueId, eventId\)\)/);
    expect(fs).toMatch(/before\.photoEvidenceStatus != 'ready'/);
    expect(fs).toMatch(/match \/issues\/\{issueId\} \{\s*allow read, write: if false;/);
    const st = stripRulesComments(storageRules);
    expect(st).toMatch(/match \/visitors\/\{uid\}\/issues\/\{issueId\}\/evidence\/\{fileName\}/);
    expect(st).toMatch(/allow delete: if false;/);
    expect(st).not.toMatch(/allow write:/);
  });
});

describe("GATE 6.2 verifier rejects unsafe rules", () => {
  it("rejects deny-all rules for a functional release (warning otherwise)", () => {
    const functional = evaluateDeployableRules({
      firestoreRules: DENY_ALL_FIRESTORE,
      storageRules: DENY_ALL_STORAGE,
      functionalRelease: true,
    });
    expect(functional.ok).toBe(false);
    expect(functional.errors.join(" ")).toMatch(/deny-all/);

    const nonRelease = evaluateDeployableRules({
      firestoreRules: DENY_ALL_FIRESTORE,
      storageRules: DENY_ALL_STORAGE,
      functionalRelease: false,
    });
    expect(nonRelease.ok).toBe(true);
    expect(nonRelease.warnings.join(" ")).toMatch(/deny-all/);
  });

  it("rejects broad allow read, write: if true", () => {
    expect(analyzeRules(OPEN_FIRESTORE, "firestore").ok).toBe(false);
    expect(analyzeRules(OPEN_STORAGE, "storage").ok).toBe(false);
    expect(analyzeRules(OPEN_FIRESTORE, "firestore").errors.join(" ")).toMatch(
      /effectively public|recursive wildcard/,
    );
  });

  it("rejects unconditional, unauthenticated, time-bomb and wildcard allows", () => {
    const variants: Array<[string, string]> = [
      ["unconditional", firestoreRules.replace("allow read: if isVisitor(uid);", "allow read;")],
      [
        "auth == null",
        firestoreRules.replace(
          "allow read: if isVisitor(uid);",
          "allow read: if request.auth == null || isVisitor(uid);",
        ),
      ],
      [
        "or true",
        firestoreRules.replace("allow read: if isVisitor(uid);", "allow read: if isVisitor(uid) || true;"),
      ],
      [
        "test mode",
        firestoreRules.replace(
          "allow read: if isVisitor(uid);",
          "allow read: if request.time < timestamp.date(2027, 1, 1);",
        ),
      ],
      [
        "recursive wildcard",
        firestoreRules.replace(
          "match /issues/{issueId} {",
          "match /{document=**} {\n      allow read: if request.auth != null;\n    }\n    match /issues/{issueId} {",
        ),
      ],
      [
        "signed-in only (no uid binding)",
        firestoreRules.replace("allow read: if isVisitor(uid);", "allow read: if signedIn();"),
      ],
      [
        "issue delete",
        firestoreRules.replace("allow delete: if false;", "allow delete: if isVisitor(uid);"),
      ],
      [
        "audit mutable",
        firestoreRules.replace("allow update, delete: if false;", "allow update: if isVisitor(uid);"),
      ],
    ];
    for (const [name, text] of variants) {
      expect(text, name).not.toBe(firestoreRules);
      expect(analyzeRules(text, "firestore").ok, name).toBe(false);
    }

    const storageVariants: Array<[string, string]> = [
      ["public read", storageRules.replace("allow read: if isOwner(uid) && isEvidenceFile(fileName);", "allow read: if true;")],
      ["owner delete", storageRules.replace("allow delete: if false;", "allow delete: if isOwner(uid);")],
      [
        "bucket-wide signed-in",
        storageRules.replace(
          "match /{allPaths=**} {\n      allow read, write: if false;",
          "match /{allPaths=**} {\n      allow read, write: if request.auth != null;",
        ),
      ],
      ["no size limit", storageRules.replace("request.resource.size <= 5 * 1024 * 1024", "true")],
    ];
    for (const [name, text] of storageVariants) {
      expect(text, name).not.toBe(storageRules);
      expect(analyzeRules(text, "storage").ok, name).toBe(false);
    }
  });

  it("ignores permissive text that only appears in comments", () => {
    const commented = `${firestoreRules}\n// allow read, write: if true;\n/* allow read; */\n`;
    expect(analyzeRules(commented, "firestore").ok).toBe(true);
  });

  it("detects drift between deployable rules and judge mirrors", () => {
    const result = evaluateDeployableRules({
      firestoreRules,
      storageRules,
      firestoreMirror: `${firestoreRules}\n`,
      storageMirror: storageRules,
      functionalRelease: true,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/drifted/);
  });

  it("parses allows with their enclosing match paths", () => {
    const { allows, parseErrors } = parseRulesAllows(storageRules);
    expect(parseErrors).toEqual([]);
    const create = allows.find((a: { methods: string[] }) => a.methods.includes("create"));
    expect(create?.paths.join(" ")).toContain("/visitors/{uid}/issues/{issueId}/evidence/{fileName}");
  });
});

describe("GATE 6.2 rules-test attestation", () => {
  it("accepts only a passing attestation of the exact rules text", () => {
    const good = { rulesFile: "firestore.rules", sha256: sha256(firestoreRules), result: "pass" };
    expect(evaluateRulesAttestation(good, "firestore.rules", firestoreRules).ok).toBe(true);
    expect(evaluateRulesAttestation(null, "firestore.rules", firestoreRules).ok).toBe(false);
    expect(
      evaluateRulesAttestation(good, "firestore.rules", `${firestoreRules} `).ok,
    ).toBe(false);
    expect(
      evaluateRulesAttestation({ ...good, result: "fail" }, "firestore.rules", firestoreRules).ok,
    ).toBe(false);
    expect(evaluateRulesAttestation(good, "storage.rules", firestoreRules).ok).toBe(false);
  });
});

describe("GATE 6.2 release bundle config / App Check", () => {
  const full =
    'VITE_FIREBASE_API_KEY:"k",VITE_FIREBASE_AUTH_DOMAIN:"fieldproof-hybrid.firebaseapp.com",' +
    'VITE_FIREBASE_PROJECT_ID:"fieldproof-hybrid",VITE_FIREBASE_STORAGE_BUCKET:"b",' +
    'VITE_FIREBASE_MESSAGING_SENDER_ID:"1",VITE_FIREBASE_APP_ID:"a",VITE_RECAPTCHA_ENTERPRISE_SITE_KEY:"r"';

  it("requires every public Firebase config value in a release bundle", () => {
    expect(evaluateBundlePublicConfig(full).ok).toBe(true);
    expect(evaluateBundlePublicConfig(full.replace('VITE_FIREBASE_API_KEY:"k"', 'VITE_FIREBASE_API_KEY:""')).ok).toBe(false);
    expect(
      evaluateBundlePublicConfig(full.replace('VITE_RECAPTCHA_ENTERPRISE_SITE_KEY:"r"', "")).ok,
    ).toBe(false);
    expect(
      evaluateBundlePublicConfig(full.replace('"fieldproof-hybrid",', '"demo-x",')).ok,
    ).toBe(false);
  });

  it("flags App Check debug-token assignments but not SDK reads", () => {
    expect(findAppCheckDebugBypass("self.FIREBASE_APPCHECK_DEBUG_TOKEN=!0")).not.toEqual([]);
    expect(findAppCheckDebugBypass("self.FIREBASE_APPCHECK_DEBUG_TOKEN = true")).not.toEqual([]);
    expect(
      findAppCheckDebugBypass('self.FIREBASE_APPCHECK_DEBUG_TOKEN="123e4567-e89b-12d3-a456-426614174000"'),
    ).not.toEqual([]);
    expect(findAppCheckDebugBypass('VITE_APPCHECK_DEBUG_TOKEN:"abc"')).not.toEqual([]);
    expect(
      findAppCheckDebugBypass(
        'typeof e.FIREBASE_APPCHECK_DEBUG_TOKEN!="string"&&e.FIREBASE_APPCHECK_DEBUG_TOKEN!==!0;x=e.FIREBASE_APPCHECK_DEBUG_TOKEN=="string"',
      ),
    ).toEqual([]);
  });
});
