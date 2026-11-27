/**
 * GATE 5.5E-A — clean-install guard: the rules-testing package must accept the
 * installed Firebase JS SDK major without peer-dependency overrides.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const readJson = (path: string) =>
  JSON.parse(readFileSync(resolve(ROOT, path), "utf8")) as Record<string, any>;

function caretMajor(range: string): number {
  const match = /^\^(\d+)\./.exec(range.trim());
  if (!match) throw new Error(`Unsupported peer range "${range}"`);
  return Number(match[1]);
}

describe("GATE 5.5E-A dependency compatibility", () => {
  it("locks @firebase/rules-unit-testing with a firebase peer matching the locked firebase major", () => {
    const lock = readJson("package-lock.json");
    const firebaseVersion: string = lock.packages["node_modules/firebase"].version;
    const rut = lock.packages["node_modules/@firebase/rules-unit-testing"];
    expect(rut, "rules-unit-testing locked").toBeTruthy();
    const peer: string = rut.peerDependencies.firebase;
    expect(caretMajor(peer)).toBe(Number(firebaseVersion.split(".")[0]));
  });

  it("does not rely on legacy-peer-deps / force overrides", () => {
    const npmrc = resolve(ROOT, ".npmrc");
    if (existsSync(npmrc)) {
      const text = readFileSync(npmrc, "utf8");
      expect(text).not.toMatch(/legacy-peer-deps\s*=\s*true/);
      expect(text).not.toMatch(/^\s*force\s*=\s*true/m);
    }
    const pkg = readJson("package.json");
    expect(pkg.overrides).toBeUndefined();
  });
});
