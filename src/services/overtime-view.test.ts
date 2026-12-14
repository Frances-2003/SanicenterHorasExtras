import { expect, it } from "vitest";
import { matchesOvertimeCode } from "./overtime-view";
it.each(["HE-000123", "he-000123", "123", "23", "0123", "HE-123", "he-12", " 123 ", ""])(
  "matches complete and partial code %s",
  (search) => {
    expect(matchesOvertimeCode("HE-000123", search)).toBe(true);
  },
);
it("does not confuse padding, unrelated codes or larger full codes", () => {
  expect(matchesOvertimeCode("HE-000123", "HE-000124")).toBe(false);
  expect(matchesOvertimeCode("HE-001234", "HE-000123")).toBe(false);
  expect(matchesOvertimeCode("HE-000001", "0")).toBe(false);
  expect(matchesOvertimeCode("HE-000010", "0")).toBe(true);
  expect(matchesOvertimeCode("HE-000123", "CP-123")).toBe(false);
});
