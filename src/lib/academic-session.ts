/** Fallback for new work; each school's saved current_session remains the primary setting. */
export const CURRENT_ACADEMIC_SESSION = "2026/2027";

export type TermName = "first" | "second" | "third";
export const TERMS: { value: TermName; label: string }[] = [
  { value: "first", label: "First Term" },
  { value: "second", label: "Second Term" },
  { value: "third", label: "Third Term" },
];
export const termLabel = (term?: string | null) => TERMS.find((t) => t.value === term)?.label ?? "No term chosen";

/** A session is two consecutive years, e.g. 2026/2027. */
export function sessionNameError(name: string): string | null {
  const m = /^(\d{4})\/(\d{4})$/.exec(name.trim());
  if (!m) return "Write the session as two years, for example 2027/2028.";
  if (Number(m[2]) !== Number(m[1]) + 1) return "The second year must follow the first, for example 2027/2028.";
  return null;
}

export function nextSessionName(name?: string | null): string {
  const m = /^(\d{4})\/(\d{4})$/.exec((name ?? "").trim());
  const start = m ? Number(m[1]) + 1 : Number(CURRENT_ACADEMIC_SESSION.slice(0, 4));
  return `${start}/${start + 1}`;
}

/** Newest session first. */
export const sortSessionsNewestFirst = (names: string[]) => [...new Set(names)].sort((a, b) => b.localeCompare(a));

/** Sessions that came before the given one, newest first: the ones pupils can be promoted from. */
export const earlierSessions = (names: string[], current?: string | null) =>
  current ? sortSessionsNewestFirst(names).filter((n) => n < current) : [];
