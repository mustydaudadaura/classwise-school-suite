import { classDisplayName } from "./class-label";

export type ResultClass = { id: string; name: string; arm?: string | null };
export type ResultStudent = { id: string; class_id: string | null };
export type ResultSubject = { id: string; class_id: string | null };
export type ResultAssessment = {
  class_id: string | null;
  student_id: string;
  subject_id: string;
  total: number | string | null;
};
export type ResultReportCard = { student_id: string; class_id: string | null; published: boolean | null };

export interface ClassResultProgress {
  classId: string;
  className: string;
  pupilCount: number;
  subjectCount: number;
  expectedScores: number;
  savedScores: number;
  missingScores: number;
  publishedPupils: number;
  complete: boolean;
  awaitingPublication: boolean;
}

/** A class is complete only when every active pupil has a numeric saved score in every registered subject. */
export function buildClassResultProgress(input: {
  classes: ResultClass[];
  students: ResultStudent[];
  subjects: ResultSubject[];
  assessments: ResultAssessment[];
  reportCards: ResultReportCard[];
}): ClassResultProgress[] {
  const studentClass = new Map(input.students.map((student) => [student.id, student.class_id]));
  const savedPairs = new Set<string>();
  for (const score of input.assessments) {
    if (score.total === null || score.total === "" || !Number.isFinite(Number(score.total))) continue;
    if (!studentClass.has(score.student_id)) continue;
    savedPairs.add(`${score.class_id}:${score.student_id}:${score.subject_id}`);
  }

  const published = new Set<string>();
  for (const card of input.reportCards) {
    if (!card.published || !studentClass.has(card.student_id)) continue;
    const classId = card.class_id ?? studentClass.get(card.student_id);
    if (classId) published.add(`${classId}:${card.student_id}`);
  }

  return input.classes.map((cls) => {
    const pupils = input.students.filter((student) => student.class_id === cls.id);
    const subjects = input.subjects.filter((subject) => subject.class_id === cls.id);
    let savedScores = 0;
    for (const pupil of pupils) {
      for (const subject of subjects) {
        if (savedPairs.has(`${cls.id}:${pupil.id}:${subject.id}`)) savedScores += 1;
      }
    }
    const expectedScores = pupils.length * subjects.length;
    const publishedPupils = pupils.filter((pupil) => published.has(`${cls.id}:${pupil.id}`)).length;
    const complete = expectedScores > 0 && savedScores === expectedScores;
    return {
      classId: cls.id,
      className: classDisplayName(cls) || "Unnamed class",
      pupilCount: pupils.length,
      subjectCount: subjects.length,
      expectedScores,
      savedScores,
      missingScores: Math.max(0, expectedScores - savedScores),
      publishedPupils,
      complete,
      awaitingPublication: complete && publishedPupils < pupils.length,
    };
  }).sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true, sensitivity: "base" }));
}
