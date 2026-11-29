import { describe, expect, it } from "vitest";
import { changedEntries, coverageBySubject, isEditable, weekEnding, weekOfTerm } from "./weekly-record";

describe("weekly record of work", () => {
  it("ends each school week on Friday", () => {
    expect(weekEnding("2026-09-07", 1)).toBe("2026-09-11"); // Monday start
    expect(weekEnding("2026-09-09", 1)).toBe("2026-09-11"); // Wednesday start
    expect(weekEnding("2026-09-07", 3)).toBe("2026-09-25");
    expect(weekOfTerm("2026-09-07", "2026-09-14")).toBe(2);
    expect(weekOfTerm("2026-09-07", "2026-09-01")).toBeNull();
  });

  it("freezes submitted and approved weeks, reopens returned ones", () => {
    expect(isEditable("draft")).toBe(true);
    expect(isEditable("returned")).toBe(true);
    expect(isEditable("submitted")).toBe(false);
    expect(isEditable("resubmitted")).toBe(false);
    expect(isEditable("approved")).toBe(false);
  });

  it("never invents work: a blank untouched subject is not saved", () => {
    const blank = { subject_id: "eng", work: "", progress: null, remarks: "" };
    const typed = { subject_id: "mth", work: "Fractions: addition", progress: null, remarks: "" };
    expect(changedEntries([], [blank, typed])).toEqual([typed]);
    expect(changedEntries([typed], [typed])).toEqual([]);
  });

  it("counts a week as written only when the teacher typed something", () => {
    const cov = coverageBySubject(["mth"], [
      { subject_id: "mth", work: "Fractions", progress: "completed" },
      { subject_id: "mth", work: "  ", progress: "not_taught" },
    ]);
    expect(cov[0]).toMatchObject({ weeksWritten: 1, completed: 1, notTaught: 1 });
  });
});
