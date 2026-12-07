/** Promotion rules: pupils with a session average of the pass mark or above move up; others repeat or go to the demoting class. */
export const DEFAULT_PASS_MARK = 50;

export type PromotionOutcome = "promoted" | "repeated" | "demoted" | "graduated";

export interface ProgressionClass {
  id: string;
  promote_to_class_id: string | null;
  demote_to_class_id: string | null;
  is_final_class: boolean;
}

export interface PromotionMove {
  student_id: string;
  from_class_id: string;
  to_class_id: string | null;
  outcome: PromotionOutcome;
}

/** A pupil passes with an average at or above the pass mark. No saved scores is not a pass unless everyone is promoted. */
export function passesPromotion(average: number | null | undefined, passMark: number, promoteAll: boolean): boolean {
  if (promoteAll) return true;
  return typeof average === "number" && Number.isFinite(average) && average >= passMark;
}

/** Whether passing pupils of this class have somewhere to go. */
export const hasPromotionTarget = (cls: ProgressionClass) => cls.is_final_class || Boolean(cls.promote_to_class_id);

/** Where one pupil goes. Returns null when the class has no promoting class set yet. */
export function planMove(cls: ProgressionClass, studentId: string, pass: boolean): PromotionMove | null {
  const base = { student_id: studentId, from_class_id: cls.id };
  if (pass) {
    if (cls.is_final_class) return { ...base, to_class_id: null, outcome: "graduated" };
    if (!cls.promote_to_class_id) return null;
    return { ...base, to_class_id: cls.promote_to_class_id, outcome: "promoted" };
  }
  if (cls.demote_to_class_id) return { ...base, to_class_id: cls.demote_to_class_id, outcome: "demoted" };
  return { ...base, to_class_id: cls.id, outcome: "repeated" };
}

export interface PromotionPupil { id: string; class_id: string }

/**
 * The full list of moves for the given pupils. `picked` holds the administrator's own ticks,
 * which win over the automatic pass-mark choice. Pupils already handled this session are left out.
 */
export function buildMoves(
  pupils: PromotionPupil[],
  classes: ProgressionClass[],
  opts: { averages: Map<string, number>; passMark: number; promoteAll: boolean; picked?: Record<string, boolean>; done?: Set<string> },
): { moves: PromotionMove[]; missingTarget: string[] } {
  const byId = new Map(classes.map((c) => [c.id, c]));
  const moves: PromotionMove[] = [];
  const missing = new Set<string>();
  for (const p of pupils) {
    if (opts.done?.has(p.id)) continue;
    const cls = byId.get(p.class_id);
    if (!cls) continue;
    const pass = opts.picked?.[p.id] ?? passesPromotion(opts.averages.get(p.id), opts.passMark, opts.promoteAll);
    const move = planMove(cls, p.id, pass);
    if (move) moves.push(move); else missing.add(cls.id);
  }
  return { moves, missingTarget: [...missing] };
}
