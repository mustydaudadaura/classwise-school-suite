import { describe, it, expect } from "vitest";
import { cardCodeFromScan, monthRange, openingDays, pupilRegister, schoolWeek, summariseRegister } from "./attendance-register";

describe("attendance register", () => {
  it("skips weekends, holidays, breaks and closures but not events or exams", () => {
    // Mon 2 Mar 2026 – Sun 15 Mar 2026: 10 weekdays
    const days = openingDays("2026-03-02", "2026-03-15", [
      { kind: "holiday", start_date: "2026-03-04", end_date: "2026-03-04" },
      { kind: "midterm", start_date: "2026-03-12", end_date: "2026-03-13" },
      { kind: "event", start_date: "2026-03-05", end_date: "2026-03-05" },
      { kind: "exam", start_date: "2026-03-09", end_date: "2026-03-10" },
    ]);
    expect(days).toEqual(["2026-03-02", "2026-03-03", "2026-03-05", "2026-03-06", "2026-03-09", "2026-03-10", "2026-03-11"]);
  });

  it("does not count days after today", () => {
    expect(openingDays("2026-03-02", "2026-03-06", [], "2026-03-03")).toEqual(["2026-03-02", "2026-03-03"]);
  });

  it("uses total attendance ÷ (enrolment × opening days) with a boys/girls split", () => {
    const students = [{ id: "a", gender: "male" }, { id: "b", gender: "male" }, { id: "c", gender: "female" }, { id: "d", gender: "female" }];
    const days = ["2026-03-02", "2026-03-03"];
    const marks = [
      { student_id: "a", date: "2026-03-02", status: "present" },
      { student_id: "a", date: "2026-03-03", status: "late" },
      { student_id: "b", date: "2026-03-02", status: "absent" },
      { student_id: "c", date: "2026-03-02", status: "present" },
      { student_id: "c", date: "2026-03-03", status: "present" },
      { student_id: "d", date: "2026-03-07", status: "present" }, // Saturday: not an opening day
    ];
    const s = summariseRegister(students, marks, days);
    expect(s.total).toEqual({ enrolment: 4, attendance: 4, averageDaily: 2, percent: 50 });
    expect(s.boys).toEqual({ enrolment: 2, attendance: 2, averageDaily: 1, percent: 50 });
    expect(s.girls).toEqual({ enrolment: 2, attendance: 2, averageDaily: 1, percent: 50 });
    expect(summariseRegister(students, marks, []).total.percent).toBeNull();
  });

  it("never turns an unmarked pupil into an absence", () => {
    const row = pupilRegister("a", [{ student_id: "a", date: "2026-03-02", status: "present" }], ["2026-03-02", "2026-03-03"]);
    expect(row).toMatchObject({ present: 1, absent: 0, unmarked: 1, percent: 50 });
  });

  it("finds month and Monday–Friday week ranges", () => {
    expect(monthRange("2026-02-14")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(schoolWeek("2026-03-08")).toEqual({ start: "2026-03-02", end: "2026-03-06" });
  });

  it("reads the card code from a scanned ID card link only", () => {
    expect(cardCodeFromScan("https://alegacyng.com.ng/verify-id/ABCD2345EFGH")).toBe("ABCD2345EFGH");
    expect(cardCodeFromScan(" abcd2345efgh ")).toBe("ABCD2345EFGH");
    expect(cardCodeFromScan("Aisha Bello, JSS1")).toBeNull();
  });
});

import { reportAttendance } from "./attendance-register";
describe("report card attendance from the register", () => {
  const reg = { student_id: "a", present: 40, late: 5, absent: 10, excused: 2, unmarked: 3, percent: null };
  it("fills days present (present + late) and absent from the register", () => {
    expect(reportAttendance({ manualOpened: null, manualPresent: null, openingDays: 60, register: reg }))
      .toEqual({ days_total: 60, days_present: 45, days_absent: 15 });
  });
  it("typed term-record figures win over the register", () => {
    expect(reportAttendance({ manualOpened: 62, manualPresent: 50, openingDays: 60, register: reg }))
      .toEqual({ days_total: 62, days_present: 50, days_absent: 12 });
  });
  it("gives no figure for a pupil never marked, instead of 0", () => {
    const none = { ...reg, present: 0, late: 0, absent: 0, excused: 0, unmarked: 60 };
    expect(reportAttendance({ manualOpened: null, manualPresent: null, openingDays: 60, register: none }).days_present).toBeNull();
  });
});
