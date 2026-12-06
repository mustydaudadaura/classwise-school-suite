# Roadmap

## Integrated platform (approved plan)
- [x] Phase 2: departmental dashboard, 15 department pages, grouped side menu (desktop + phone verified)
- [x] Phase 3: school calendar, attendance register reports (boys/girls, weekly/monthly/termly, print/Excel), ID-card QR scan attendance, Replace QR (QR stays on card front)
- [x] Phase 4: Weekly Record of Work (teacher free text per subject, optional progress/remarks, submit, approve/return with comments, resubmission count, notebook print, termly coverage summary)
- [ ] Phase 4 follow-up: per-lesson delivery records — scope to agree with owner
- [ ] Phase 5: Submissions & School Records
- [ ] Phase 6: Supervision & Inspection Centre
- [ ] Phase 7: remaining department registers (one at a time, agreed first)
- [ ] Phase 8: full role/mobile/security testing

- [x] Add confirmed bulk report-card deletion; Demo School UI deletion verified with unchanged saved scores, original reports restored, and phone confirmation checked.
- [x] Check repeated root-page and mobile-hook diagnostics: current build passes, React is imported, and the quoted instruction is absent from source.
- [ ] Add admin/Super Admin completed-class publication alerts and move current-session defaults to 2026/2027 without rewriting historical results.
- [ ] Add Term Planner with AI calendar-image analysis, public holidays and week counts, plus current-week dashboard activities.

- [x] Super Admin review of Result Entry + Report Cards: read-only check of real school, fix issues, test saving/publishing in Demo School only
- [x] Sweep score consistency through review, publishing, reports, printing, family access, analytics and weekly summaries; preserve settled records and permissions. See score-consistency-audit.md for code findings and verification limits.

- [x] Keep individual/general scores synchronized and preserve shared device drafts; verified real-school saved marks in both views after reload and existing published-class marks remain in entry.

- [x] Phase 4: report PDFs (individual, whole-class, bulk ZIP) + WhatsApp sending with status tracking
- [x] Phase 5: position ranking (total / average / custom ranges) with preview
- [x] Phase 6: English, Arabic, Hausa, Arabic+Hausa report templates (Hausa screens not yet visually checked)
- [x] Entry 012: report card scratch-card access
- [x] Entry 013: student & staff ID cards
- [ ] Automatic WhatsApp sending — waits on a WhatsApp Business connection and Meta-approved template
