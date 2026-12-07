import { describe, expect, it } from "vitest";
import { buildMoves, passesPromotion, planMove, DEFAULT_PASS_MARK } from "./promotion";
import { earlierSessions, nextSessionName, sessionNameError } from "./academic-session";

const p1 = { id: "p1", promote_to_class_id: "p2", demote_to_class_id: null, is_final_class: false };
const p2 = { id: "p2", promote_to_class_id: "p3", demote_to_class_id: "p1", is_final_class: false };
const p6 = { id: "p6", promote_to_class_id: null, demote_to_class_id: null, is_final_class: true };

describe("promotion rules", () => {
  it("promotes an average of 50 and above, and keeps back anything below", () => {
    expect(DEFAULT_PASS_MARK).toBe(50);
    expect(passesPromotion(50, 50, false)).toBe(true);
    expect(passesPromotion(72.4, 50, false)).toBe(true);
    expect(passesPromotion(49.99, 50, false)).toBe(false);
  });

  it("does not pass a pupil with no saved scores unless everyone is promoted", () => {
    expect(passesPromotion(undefined, 50, false)).toBe(false);
    expect(passesPromotion(undefined, 50, true)).toBe(true);
    expect(passesPromotion(12, 50, true)).toBe(true);
  });

  it("sends passers to the promoting class and others to the demoting class or a repeat", () => {
    expect(planMove(p1, "a", true)).toMatchObject({ outcome: "promoted", to_class_id: "p2" });
    expect(planMove(p1, "a", false)).toMatchObject({ outcome: "repeated", to_class_id: "p1" });
    expect(planMove(p2, "a", false)).toMatchObject({ outcome: "demoted", to_class_id: "p1" });
    expect(planMove(p6, "a", true)).toMatchObject({ outcome: "graduated", to_class_id: null });
  });

  it("builds moves from the old classes only, skipping pupils already handled", () => {
    const pupils = [{ id: "a", class_id: "p1" }, { id: "b", class_id: "p1" }, { id: "c", class_id: "p2" }, { id: "d", class_id: "p2" }];
    const averages = new Map([["a", 80], ["b", 30], ["c", 55]]);
    const { moves, missingTarget } = buildMoves(pupils, [p1, p2], { averages, passMark: 50, promoteAll: false, picked: { b: true }, done: new Set(["d"]) });
    expect(missingTarget).toEqual([]);
    expect(moves.map((m) => `${m.student_id}:${m.outcome}:${m.to_class_id}`)).toEqual(["a:promoted:p2", "b:promoted:p2", "c:promoted:p3"]);
  });

  it("reports a class whose promoting class is not set instead of guessing one", () => {
    const blank = { id: "x", promote_to_class_id: null, demote_to_class_id: null, is_final_class: false };
    const r = buildMoves([{ id: "a", class_id: "x" }], [blank], { averages: new Map([["a", 90]]), passMark: 50, promoteAll: false });
    expect(r.moves).toEqual([]);
    expect(r.missingTarget).toEqual(["x"]);
  });
});

describe("session names", () => {
  it("accepts two consecutive years only", () => {
    expect(sessionNameError("2027/2028")).toBeNull();
    expect(sessionNameError("2027/2029")).not.toBeNull();
    expect(sessionNameError("2027")).not.toBeNull();
  });
  it("suggests the following session and lists earlier ones newest first", () => {
    expect(nextSessionName("2026/2027")).toBe("2027/2028");
    expect(earlierSessions(["2025/2026", "2027/2028", "2026/2027"], "2027/2028")).toEqual(["2026/2027", "2025/2026"]);
  });
});
