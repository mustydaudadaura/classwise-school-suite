/**
 * Browser-safe maths for the student attendance register (owner's formula):
 *   attendance % = total attendance ÷ (enrolment × opening days) × 100
 *   average daily attendance = total attendance ÷ opening days
 * Opening days are weekdays that are not holidays, mid-term breaks or closures.
 * "Late" counts as attended; an unmarked pupil is never counted as absent.
 */

export const CALENDAR_KINDS = ["term", "holiday", "midterm", "closure", "exam", "event"] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];
export const CALENDAR_KIND_LABELS: Record<CalendarKind, string> = {
  term: "Term dates",
  holiday: "Public holiday",
  midterm: "Mid-term break",
  closure: "School closed",
  exam: "Examination",
  event: "School event",
};
/** Kinds that stop a day being an opening day. */
export const NON_OPENING_KINDS: readonly CalendarKind[] = ["holiday", "midterm", "closure"];

export type CalendarSpan = { kind: string; start_date: string; end_date: string };
export type RegisterStudent = { id: string; gender: string | null };
export type RegisterMark = { student_id: string; date: string; status: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toUtc(iso: string): Date {
  if (!DATE_RE.test(iso)) throw new Error("Pick a valid date");
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error("Pick a valid date");
  return d;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Every date from `from` to `to` inclusive (max ~1 year). */
export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  const d = toUtc(from);
  const end = toUtc(to);
  while (d <= end && out.length < 400) {
    out.push(iso(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export const isWeekend = (date: string) => {
  const day = toUtc(date).getUTCDay();
  return day === 0 || day === 6;
};

/** Weekdays in the range (never past `today`) that no holiday, break or closure covers. */
export function openingDays(from: string, to: string, events: CalendarSpan[], today?: string): string[] {
  const last = today && today < to ? today : to;
  if (last < from) return [];
  const closed = events.filter((e) => (NON_OPENING_KINDS as readonly string[]).includes(e.kind));
  return eachDate(from, last).filter(
    (d) => !isWeekend(d) && !closed.some((e) => e.start_date <= d && d <= e.end_date),
  );
}

/** Used only while a school has no calendar yet: days on which a register was taken. */
export function markedDays(marks: RegisterMark[], from: string, to: string): string[] {
  return [...new Set(marks.map((m) => m.date).filter((d) => d >= from && d <= to))].sort();
}

export const attended = (status: string) => status === "present" || status === "late";

const genderOf = (g: string | null | undefined): "boys" | "girls" | null =>
  g === "male" ? "boys" : g === "female" ? "girls" : null;

export type GroupFigures = {
  enrolment: number;
  attendance: number;
  /** Average daily attendance, 1 decimal place; null with no opening days. */
  averageDaily: number | null;
  /** Attendance %, 1 decimal place; null when enrolment × opening days is 0. */
  percent: number | null;
};

export type RegisterSummary = {
  openingDays: number;
  boys: GroupFigures;
  girls: GroupFigures;
  total: GroupFigures;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

function figures(enrolment: number, attendance: number, days: number): GroupFigures {
  return {
    enrolment,
    attendance,
    averageDaily: days ? round1(attendance / days) : null,
    percent: enrolment && days ? round1((attendance / (enrolment * days)) * 100) : null,
  };
}

/** Boys/girls/total register figures for the pupils and opening days given. */
export function summariseRegister(students: RegisterStudent[], marks: RegisterMark[], days: string[]): RegisterSummary {
  const open = new Set(days);
  const gender = new Map(students.map((s) => [s.id, genderOf(s.gender)]));
  const count = { boys: 0, girls: 0, total: 0 };
  const enrol = { boys: 0, girls: 0, total: students.length };
  for (const s of students) {
    const g = genderOf(s.gender);
    if (g) enrol[g] += 1;
  }
  const seen = new Set<string>();
  for (const m of marks) {
    const key = `${m.student_id}|${m.date}`;
    if (!open.has(m.date) || !gender.has(m.student_id) || !attended(m.status) || seen.has(key)) continue;
    seen.add(key);
    count.total += 1;
    const g = gender.get(m.student_id);
    if (g) count[g] += 1;
  }
  return {
    openingDays: days.length,
    boys: figures(enrol.boys, count.boys, days.length),
    girls: figures(enrol.girls, count.girls, days.length),
    total: figures(enrol.total, count.total, days.length),
  };
}

export type PupilRow = { student_id: string; present: number; late: number; absent: number; excused: number; unmarked: number; percent: number | null };

/** Per-pupil register line: attended days (present + late) ÷ opening days. */
export function pupilRegister(studentId: string, marks: RegisterMark[], days: string[]): PupilRow {
  const open = new Set(days);
  const byDate = new Map<string, string>();
  for (const m of marks) if (m.student_id === studentId && open.has(m.date)) byDate.set(m.date, m.status);
  const c = (s: string) => [...byDate.values()].filter((v) => v === s).length;
  const present = c("present");
  const late = c("late");
  return {
    student_id: studentId,
    present,
    late,
    absent: c("absent"),
    excused: c("excused"),
    unmarked: days.length - byDate.size,
    percent: days.length ? round1(((present + late) / days.length) * 100) : null,
  };
}

/** First and last day of the calendar month containing `ref`. */
export function monthRange(ref: string): { start: string; end: string } {
  const d = toUtc(ref);
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return { start: iso(start), end: iso(end) };
}

/** Monday to Friday of the week containing `ref`. */
export function schoolWeek(ref: string): { start: string; end: string } {
  const d = toUtc(ref);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const start = iso(d);
  d.setUTCDate(d.getUTCDate() + 4);
  return { start, end: iso(d) };
}

/** Pulls the random card code out of a scanned QR (a /verify-id/<code> link) or typed text. */
export function cardCodeFromScan(text: string): string | null {
  const t = text.trim();
  const m = t.match(/verify-id\/([A-Za-z0-9]{8,32})/) ?? t.match(/^([A-Za-z0-9]{8,32})$/);
  return m?.[1] ? m[1].toUpperCase() : null;
}

export type ReportAttendance = { days_total: number | null; days_present: number | null; days_absent: number | null };

/**
 * Attendance figures for a report card. Typed term-record values win; otherwise the daily
 * register fills them. A pupil with no register marks in the term gets no figure (never 0).
 */
export function reportAttendance(input: {
  manualOpened: number | null;
  manualPresent: number | null;
  openingDays: number;
  register: PupilRow | null;
}): ReportAttendance {
  const reg = input.register && input.register.unmarked < input.openingDays ? input.register : null;
  const days_total = input.manualOpened ?? (input.openingDays > 0 ? input.openingDays : null);
  const days_present = input.manualPresent ?? (reg ? reg.present + reg.late : null);
  const days_absent =
    days_present == null ? null
      : days_total != null ? Math.max(0, days_total - days_present)
        : reg && input.manualPresent == null ? reg.absent : null;
  return { days_total, days_present, days_absent };
}
