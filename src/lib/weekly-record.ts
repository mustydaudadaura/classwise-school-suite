/** Weekly Record of Work: shared labels and rules for the teacher's notebook, review and termly summary. */

export const WEEKLY_STATUSES = ["draft", "submitted", "resubmitted", "approved", "returned"] as const;
export type WeeklyStatus = (typeof WEEKLY_STATUSES)[number];
export const WEEKLY_STATUS_LABELS: Record<WeeklyStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  resubmitted: "Resubmitted",
  approved: "Approved",
  returned: "Returned for correction",
};

export const PROGRESS = ["completed", "partial", "not_taught", "rescheduled"] as const;
export type Progress = (typeof PROGRESS)[number];
export const PROGRESS_LABELS: Record<Progress, string> = {
  completed: "Completed",
  partial: "Partially completed",
  not_taught: "Not taught",
  rescheduled: "Rescheduled",
};

export const TERM_LABELS = { first: "First Term", second: "Second Term", third: "Third Term" } as const;
export type TermName = keyof typeof TERM_LABELS;
export const MAX_WEEKS = 16;

/** Only a draft or a week returned for correction can be typed in; submitted and approved weeks are frozen. */
export const isEditable = (status: string | null | undefined) => !status || status === "draft" || status === "returned";
export const awaitingReview = (status: string | null | undefined) => status === "submitted" || status === "resubmitted";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The Friday that ends a given school week, counting week 1 as the week the term starts in. */
export function weekEnding(termStart: string, week: number): string {
  const d = new Date(`${termStart}T12:00:00Z`);
  const day = d.getUTCDay(); // 0 Sun .. 6 Sat
  const toFriday = day === 6 ? 6 : 5 - day; // a Saturday start rolls to next Friday
  d.setUTCDate(d.getUTCDate() + (day === 0 ? 5 : toFriday) + (Math.max(1, Math.floor(week)) - 1) * 7);
  return iso(d);
}

/** Which week of term a date falls in (1-based), or null before the term starts. */
export function weekOfTerm(termStart: string, date: string): number | null {
  if (date < termStart) return null;
  for (let w = 1; w <= MAX_WEEKS; w++) if (date <= weekEnding(termStart, w)) return w;
  return MAX_WEEKS;
}

export type CoverageEntry = { subject_id: string; work: string | null; progress: string | null };

export type SubjectCoverage = {
  subject_id: string;
  weeksWritten: number;
  completed: number;
  partial: number;
  notTaught: number;
  rescheduled: number;
};

/** Per-subject termly coverage from the teachers' own entries: a week counts as written only when text was typed. */
export function coverageBySubject(subjectIds: string[], entries: CoverageEntry[]): SubjectCoverage[] {
  return subjectIds.map((subject_id) => {
    const mine = entries.filter((e) => e.subject_id === subject_id);
    return {
      subject_id,
      weeksWritten: mine.filter((e) => (e.work ?? "").trim().length > 0).length,
      completed: mine.filter((e) => e.progress === "completed").length,
      partial: mine.filter((e) => e.progress === "partial").length,
      notTaught: mine.filter((e) => e.progress === "not_taught").length,
      rescheduled: mine.filter((e) => e.progress === "rescheduled").length,
    };
  });
}

/** Only entries the teacher actually changed are saved; a blank, untouched subject stays blank. */
export function changedEntries<T extends { subject_id: string; work: string; progress: string | null; remarks: string }>(
  saved: T[],
  draft: T[],
): T[] {
  const bySubject = new Map(saved.map((s) => [s.subject_id, s]));
  return draft.filter((d) => {
    const s = bySubject.get(d.subject_id);
    if (!s) return d.work.trim() !== "" || d.progress !== null || d.remarks.trim() !== "";
    return s.work !== d.work || (s.progress ?? null) !== (d.progress ?? null) || (s.remarks ?? "") !== d.remarks;
  });
}
