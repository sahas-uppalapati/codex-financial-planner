import { describe, expect, it } from "vitest";
import { defaultState, fieldError, isValidState, scenarioErrors } from "./model";

describe("editable field validation", () => {
  it.each(["", " ", "NaN", "Infinity", "1e999", "abc", "-1"])(
    "rejects invalid money %s",
    (value) => expect(fieldError(value, "base")).toBeTruthy(),
  );
  it("accepts decimal and zero values without reformatting them", () => {
    expect(fieldError("0", "base")).toBeUndefined();
    expect(fieldError("100.123", "base")).toBeUndefined();
    expect(fieldError("-99.9", "returns")).toBeUndefined();
    expect(fieldError("-99.999", "returns")).toBeUndefined();
    expect(fieldError("40", "returns")).toBeUndefined();
    expect(fieldError("100", "returns")).toBeUndefined();
    expect(fieldError("101", "returns")).toBeDefined();
  });
  it("rejects category totals above the expense limit", () => {
    const s = defaultState().scenarios[0];
    s.expenses.housing = "1000000";
    expect(scenarioErrors(s).expenses).toBeTruthy();
  });
  it("ignores a hidden comparison for results, and validates it when revealed", () => {
    const s = defaultState();
    s.scenarios[1].base = "";
    expect(isValidState(s)).toBe(true);
    s.comparison = true;
    expect(isValidState(s)).toBe(false);
  });
});
