/**
 * @vitest-environment node
 */
import { describe, expect, it } from "vitest";
import {
  boardWriteBusyMessage,
  boardWriteSuccessDetailMessage,
  evaluateBoardWriteGate,
} from "./board-write-gate";

describe("GATE 6.3S board write gate", () => {
  it("allows production visitor mode when persistence is ready (no emulator required)", () => {
    const gate = evaluateBoardWriteGate(
      {
        ready: true,
        usingEmulator: false,
        message: "Production visitor Auth ready.",
      },
      { isProductionVisitor: true },
    );
    expect(gate).toEqual({ allowed: true, surface: "production-visitor" });
  });

  it("fails closed when production visitor Auth/Firestore is not ready", () => {
    const gate = evaluateBoardWriteGate(
      {
        ready: false,
        usingEmulator: false,
        message: "Waiting for Anonymous Auth.",
      },
      { isProductionVisitor: true },
    );
    expect(gate.allowed).toBe(false);
    if (!gate.allowed) {
      expect(gate.error).toMatch(/Waiting for Anonymous Auth|not ready/i);
    }
  });

  it("allows local emulator workflows when ready", () => {
    const gate = evaluateBoardWriteGate(
      {
        ready: true,
        usingEmulator: true,
        message: "Connected to Firestore emulator.",
      },
      { isProductionVisitor: false },
    );
    expect(gate).toEqual({ allowed: true, surface: "emulator" });
  });

  it("rejects legacy/non-emulator production-shaped contexts", () => {
    const gate = evaluateBoardWriteGate(
      {
        ready: true,
        usingEmulator: false,
        message: "",
      },
      { isProductionVisitor: false },
    );
    expect(gate.allowed).toBe(false);
    if (!gate.allowed) {
      expect(gate.error).toMatch(/legacy|forbidden|emulator/i);
    }
  });

  it("rejects unready emulator contexts", () => {
    const gate = evaluateBoardWriteGate(
      {
        ready: false,
        usingEmulator: false,
        message: "Firestore emulator configuration is absent.",
      },
      { isProductionVisitor: false },
    );
    expect(gate.allowed).toBe(false);
    if (!gate.allowed) {
      expect(gate.error).toMatch(/emulator|not ready|Firestore/i);
    }
  });

  it("uses environment-correct busy and success copy", () => {
    expect(boardWriteBusyMessage("lifecycle", "production-visitor")).toMatch(
      /production visitor Firestore/,
    );
    expect(boardWriteBusyMessage("metadata", "emulator")).toMatch(/local emulator/);
    expect(boardWriteSuccessDetailMessage("BLOCKED", "production-visitor")).toMatch(
      /BLOCKED.*production visitor Firestore/,
    );
    expect(boardWriteSuccessDetailMessage("OPEN", "emulator")).toMatch(
      /OPEN.*local emulator/,
    );
  });
});
