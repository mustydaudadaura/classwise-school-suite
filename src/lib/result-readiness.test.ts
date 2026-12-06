import { describe, expect, it } from "./test-compat";
import { buildClassResultProgress, type ResultAssessment } from "./result-readiness";

const classes = [{ id: "c1", name: "Primary 2", arm: "A" }];
const students = [{ id: "p1", class_id: "c1" }, { id: "p2", class_id: "c1" }];
const subjects = [{ id: "s1", class_id: "c1" }, { id: "s2", class_id: "c1" }];

function scores(missing?: string): ResultAssessment[] {
  return students.flatMap((pupil) => subjects.map((subject) => ({
    class_id: "c1", student_id: pupil.id, subject_id: subject.id,
    total: `${pupil.id}:${subject.id}` === missing ? null : 60,
  }))).filter((score) => `${score.student_id}:${score.subject_id}` !== missing || score.total === null);
}

describe("class result publication readiness", () => {
  it("marks a class ready only after all pupils have scores in all registered subjects", () => {
    const [row] = buildClassResultProgress({ classes, students, subjects, assessments: scores(), reportCards: [] });
    expect(row?.className).toBe("Primary 2 A");
    expect(row?.expectedScores).toBe(4);
    expect(row?.savedScores).toBe(4);
    expect(row?.missingScores).toBe(0);
    expect(row?.complete).toBe(true);
    expect(row?.awaitingPublication).toBe(true);
  });

  it("does not call a class complete when one pupil-subject score is missing", () => {
    const [row] = buildClassResultProgress({ classes, students, subjects, assessments: scores("p2:s2"), reportCards: [] });
    expect(row?.savedScores).toBe(3);
    expect(row?.missingScores).toBe(1);
    expect(row?.complete).toBe(false);
    expect(row?.awaitingPublication).toBe(false);
  });

  it("keeps a completed class in the alert until every active pupil is posted", () => {
    const [row] = buildClassResultProgress({ classes, students, subjects, assessments: scores(), reportCards: [{ student_id: "p1", class_id: "c1", published: true }] });
    expect(row?.publishedPupils).toBe(1);
    expect(row?.awaitingPublication).toBe(true);
  });

  it("removes fully posted classes and counts duplicate score rows only once", () => {
    const [row] = buildClassResultProgress({
      classes, students, subjects, assessments: [...scores(), ...scores()],
      reportCards: students.map((pupil) => ({ student_id: pupil.id, class_id: "c1", published: true })),
    });
    expect(row?.savedScores).toBe(4);
    expect(row?.publishedPupils).toBe(2);
    expect(row?.complete).toBe(true);
    expect(row?.awaitingPublication).toBe(false);
  });

  it("accepts a saved zero as a real score", () => {
    const [row] = buildClassResultProgress({ classes, students, subjects, assessments: scores().map((score) => ({ ...score, total: 0 })), reportCards: [] });
    expect(row?.savedScores).toBe(4);
    expect(row?.complete).toBe(true);
    expect(row?.awaitingPublication).toBe(true);
  });
});
