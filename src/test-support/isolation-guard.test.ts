import { describe, expect, it } from "vitest";
import { assertTestEmulatorIsolation } from "./isolated-firestore";
import { FOUNDER_EMULATOR_PORT, TEST_EMULATOR_PORT } from "./three-issue-fixtures";

describe("GATE 4.7b emulator isolation guard", () => {
  it("allows the dedicated test emulator port", () => {
    expect(() =>
      assertTestEmulatorIsolation("127.0.0.1", TEST_EMULATOR_PORT),
    ).not.toThrow();
  });

  it("fails closed against the founder/dev emulator port", () => {
    expect(() =>
      assertTestEmulatorIsolation("127.0.0.1", FOUNDER_EMULATOR_PORT),
    ).toThrow(/refusing writes to founder\/dev emulator/);
  });

  it("fails closed against non-localhost hosts", () => {
    expect(() =>
      assertTestEmulatorIsolation("8.8.8.8", TEST_EMULATOR_PORT),
    ).toThrow(/must be localhost/);
  });
});
