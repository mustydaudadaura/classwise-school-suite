import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { BookOpenCheck, CheckCircle2, Printer, Save, Send, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { schoolToday } from "@/hooks/useDepartmentHub";
import { scoreEntryClasses } from "@/lib/form-master";
import { classDisplayName } from "@/lib/class-label";
import {
  MAX_WEEKS, PROGRESS, PROGRESS_LABELS, TERM_LABELS, WEEKLY_STATUS_LABELS, awaitingReview, changedEntries,
  coverageBySubject, isEditable, weekEnding, weekOfTerm, type Progress, type TermName, type WeeklyStatus,
} from "@/lib/weekly-record";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

const TABS = ["week", "review", "term"] as const;
export const Route = createFileRoute("/_authenticated/record-of-work")({
  validateSearch: z.object({ tab: z.enum(TABS).optional() }),
  head: () => ({
    meta: [
      { title: "Weekly Record of Work — Alegacy" },
      { name: "description", content: "Teachers type what they actually taught each week, subject by subject; form masters submit and academic reviewers approve or return." },
      { property: "og:title", content: "Weekly Record of Work — Alegacy" },
      { property: "og:description", content: "The school's weekly record of work notebook, digital and printable." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

type ClassRow = { id: string; name: string; arm: string | null; teacher_id: string | null };
type Subject = { id: string; name: string };
type Entry = { subject_id: string; work: string; progress: Progress | null; remarks: string };
type RecordRow = {
  id: string; class_id: string; status: WeeklyStatus; week: number; week_ending: string; created_by: string;
  submission_count: number; submitted_at: string | null; review_comment: string | null; reviewed_at: string | null; updated_at: string;
};
type History = { id: string; action: string; comment: string | null; actor: string; created_at: string };

const TERMS = Object.keys(TERM_LABELS) as TermName[];
const fmt = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const statusTone = (s: WeeklyStatus) => (s === "approved" ? "default" : s === "returned" ? "destructive" : "secondary");

function Page() {
  const { user, schoolId } = useAuth();
  if (!schoolId || !user) return <p className="text-muted-foreground">Select a school first.</p>;
  return <WeeklyRecord key={schoolId} schoolId={schoolId} userId={user.id} />;
}

function WeeklyRecord({ schoolId, userId }: { schoolId: string; userId: string }) {
  const { tab = "week" } = Route.useSearch();
  const navigate = Route.useNavigate();

  const setupQ = useQuery({
    queryKey: ["weekly-setup", schoolId, userId],
    queryFn: async () => {
      const [school, classes, allocations, reviewer, admin, terms] = await Promise.all([
        supabase.from("schools").select("name, current_session, current_term").eq("id", schoolId).maybeSingle(),
        supabase.from("classes").select("id, name, arm, teacher_id").eq("school_id", schoolId).eq("active", true).eq("pending_activation", false).order("name"),
        supabase.from("teacher_allocations").select("class_id, teacher_id, subject_id, is_class_teacher").eq("school_id", schoolId).eq("teacher_id", userId),
        supabase.rpc("school_permission", { _user_id: userId, _school_id: schoolId, _permission: "academics.edit" }),
        supabase.rpc("can_manage_school", { _user_id: userId, _school_id: schoolId }),
        supabase.from("school_calendar_events").select("term, session, start_date").eq("school_id", schoolId).eq("kind", "term"),
      ]);
      if (classes.error) throw classes.error;
      if (allocations.error) throw allocations.error;
      const isReviewer = Boolean(reviewer.data);
      const mine = scoreEntryClasses((classes.data ?? []) as ClassRow[], userId, isReviewer || Boolean(admin.data), allocations.data ?? []);
      return { school: school.data, classes: mine, allocations: allocations.data ?? [], isReviewer, terms: terms.data ?? [] };
    },
  });

  const setup = setupQ.data;
  const [classId, setClassId] = useState("");
  const [session, setSession] = useState("");
  const [term, setTerm] = useState<TermName>("first");

  useEffect(() => {
    if (!setup) return;
    setSession((s) => s || setup.school?.current_session || "");
    const t = setup.school?.current_term;
    if (t && (TERMS as string[]).includes(t)) setTerm((prev) => (prev === "first" ? (t as TermName) : prev));
    setClassId((c) => (setup.classes.some((x) => x.id === c) ? c : setup.classes[0]?.id ?? ""));
  }, [setup]);

  const termStart = setup?.terms.find((t) => t.term === term && (!t.session || t.session === session))?.start_date ?? null;

  if (setupQ.isError) return <p className="text-destructive">Could not load your classes. Please refresh.</p>;
  if (!setup) return <p className="text-muted-foreground">Loading…</p>;

  const cls = setup.classes.find((c) => c.id === classId);
  const ctx = { schoolId, userId, schoolName: setup.school?.name ?? "", classId, className: cls ? classDisplayName(cls) : "", session, term, termStart, isReviewer: setup.isReviewer,
    isFormMaster: Boolean(cls && (cls.teacher_id === userId || setup.allocations.some((a) => a.class_id === cls.id && a.is_class_teacher))),
    mySubjects: new Set(setup.allocations.filter((a) => a.class_id === classId && a.subject_id).map((a) => a.subject_id as string)) };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight"><BookOpenCheck className="h-6 w-6 text-primary" />Weekly Record of Work</h1>
        <p className="text-sm text-muted-foreground">Type what was actually taught this week for each subject. Nothing is filled in for you, and a subject can stay blank if it was not taught.</p>
      </div>

      {setup.classes.length === 0 ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">You have no class or subject assigned yet. Ask the school administrator to assign you as form master or subject teacher.</CardContent></Card>
      ) : (
        <Card><CardContent className="grid gap-3 p-4 sm:grid-cols-3">
          <div className="space-y-1"><Label>Class</Label>
            <Select value={classId} onValueChange={setClassId}><SelectTrigger aria-label="Class"><SelectValue placeholder="Choose class" /></SelectTrigger>
              <SelectContent>{setup.classes.map((c) => <SelectItem key={c.id} value={c.id}>{classDisplayName(c)}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="wr-session">Academic session</Label><Input id="wr-session" value={session} onChange={(e) => setSession(e.target.value)} placeholder="2026/2027" /></div>
          <div className="space-y-1"><Label>Term</Label>
            <Select value={term} onValueChange={(v) => setTerm(v as TermName)}><SelectTrigger aria-label="Term"><SelectValue /></SelectTrigger>
              <SelectContent>{TERMS.map((t) => <SelectItem key={t} value={t}>{TERM_LABELS[t]}</SelectItem>)}</SelectContent></Select></div>
        </CardContent></Card>
      )}

      <Tabs value={tab} onValueChange={(v) => navigate({ search: { tab: v as (typeof TABS)[number] } })}>
        <TabsList>
          <TabsTrigger value="week">This week</TabsTrigger>
          {setup.isReviewer && <TabsTrigger value="review">Review queue</TabsTrigger>}
          <TabsTrigger value="term">Termly summary</TabsTrigger>
        </TabsList>
        <TabsContent value="week">{classId && session ? <WeekEditor ctx={ctx} /> : null}</TabsContent>
        {setup.isReviewer && <TabsContent value="review"><ReviewQueue schoolId={schoolId} onOpen={(c, s, t) => { setClassId(c); setSession(s); setTerm(t); navigate({ search: { tab: "week" } }); }} /></TabsContent>}
        <TabsContent value="term">{classId && session ? <TermSummary ctx={ctx} /> : null}</TabsContent>
      </Tabs>
    </div>
  );
}

type Ctx = {
  schoolId: string; userId: string; schoolName: string; classId: string; className: string; session: string; term: TermName;
  termStart: string | null; isReviewer: boolean; isFormMaster: boolean; mySubjects: Set<string>;
};

function useClassSubjects(schoolId: string, classId: string) {
  return useQuery({
    queryKey: ["weekly-subjects", schoolId, classId],
    queryFn: async () => {
      const { data, error } = await supabase.from("subjects").select("id, name, class_id").eq("school_id", schoolId).eq("active", true).eq("pending_activation", false).or(`class_id.eq.${classId},class_id.is.null`).order("name");
      if (error) throw error;
      return (data ?? []) as Subject[];
    },
  });
}

function WeekEditor({ ctx }: { ctx: Ctx }) {
  const qc = useQueryClient();
  const today = schoolToday();
  const [week, setWeek] = useState(() => (ctx.termStart ? weekOfTerm(ctx.termStart, today) ?? 1 : 1));
  const [weekEndingDraft, setWeekEndingDraft] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Entry>>({});
  const [comment, setComment] = useState("");
  const subjectsQ = useClassSubjects(ctx.schoolId, ctx.classId);
  const key = ["weekly-record", ctx.schoolId, ctx.classId, ctx.session, ctx.term, week];

  const recQ = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data: rec, error } = await supabase.from("weekly_work_records")
        .select("id, class_id, status, week, week_ending, created_by, submission_count, submitted_at, review_comment, reviewed_at, updated_at")
        .eq("class_id", ctx.classId).eq("session", ctx.session).eq("term", ctx.term).eq("week", week).maybeSingle();
      if (error) throw error;
      if (!rec) return { record: null, entries: [] as Entry[], history: [] as History[], names: {} as Record<string, string> };
      const [ent, hist] = await Promise.all([
        supabase.from("weekly_work_entries").select("subject_id, work, progress, remarks").eq("record_id", rec.id),
        supabase.from("weekly_work_history").select("id, action, comment, actor, created_at").eq("record_id", rec.id).order("created_at"),
      ]);
      if (ent.error) throw ent.error;
      const history = (hist.data ?? []) as History[];
      const ids = [...new Set(history.map((h) => h.actor))];
      const { data: people } = ids.length ? await supabase.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
      return {
        record: rec as RecordRow,
        entries: (ent.data ?? []).map((e) => ({ subject_id: e.subject_id, work: e.work ?? "", progress: (e.progress as Progress | null) ?? null, remarks: e.remarks ?? "" })),
        history,
        names: Object.fromEntries((people ?? []).map((p) => [p.id, p.full_name])) as Record<string, string>,
      };
    },
  });

  const schemeQ = useQuery({
    queryKey: ["weekly-scheme", ctx.classId, ctx.term, week],
    queryFn: async () => {
      const { data } = await supabase.from("scheme_items").select("subject_id, topic").eq("class_id", ctx.classId).eq("term", ctx.term).eq("week", week);
      return data ?? [];
    },
  });

  const record = recQ.data?.record ?? null;
  const editable = isEditable(record?.status);
  const defaultEnding = record?.week_ending ?? (ctx.termStart ? weekEnding(ctx.termStart, week) : "");

  useEffect(() => {
    if (!recQ.data) return;
    setDrafts(Object.fromEntries(recQ.data.entries.map((e) => [e.subject_id, e])));
    setWeekEndingDraft(recQ.data.record?.week_ending ?? "");
  }, [recQ.data]);

  const subjects = subjectsQ.data ?? [];
  const canWrite = (subjectId: string) => editable && (ctx.isReviewer || ctx.isFormMaster || ctx.mySubjects.has(subjectId));
  const canSubmit = Boolean(record) && editable && (ctx.isReviewer || ctx.isFormMaster || record?.created_by === ctx.userId);
  const draftFor = (id: string): Entry => drafts[id] ?? { subject_id: id, work: "", progress: null, remarks: "" };
  const setDraft = (id: string, patch: Partial<Entry>) => setDrafts((d) => ({ ...d, [id]: { ...draftFor(id), ...patch } }));
  const ending = weekEndingDraft || defaultEnding;

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: key }), qc.invalidateQueries({ queryKey: ["weekly-queue"] }), qc.invalidateQueries({ queryKey: ["weekly-term"] }), qc.invalidateQueries({ queryKey: ["department-hub"] })]);

  async function saveWeek(): Promise<string> {
    if (!ending) throw new Error("Choose the week-ending date");
    let id = record?.id;
    if (!id) {
      const ins = await supabase.from("weekly_work_records").insert({ school_id: ctx.schoolId, class_id: ctx.classId, session: ctx.session.trim(), term: ctx.term, week, week_ending: ending }).select("id").maybeSingle();
      if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
      id = ins.data?.id;
      if (!id) {
        const again = await supabase.from("weekly_work_records").select("id, status").eq("class_id", ctx.classId).eq("session", ctx.session.trim()).eq("term", ctx.term).eq("week", week).maybeSingle();
        if (!again.data) throw new Error("The week was not saved. You may not be assigned to this class.");
        if (!isEditable(again.data.status)) throw new Error("Someone has already submitted this week");
        id = again.data.id;
      }
    } else if (ending !== record?.week_ending) {
      const up = await supabase.from("weekly_work_records").update({ week_ending: ending }).eq("id", id).select("id").maybeSingle();
      if (up.error) throw new Error(up.error.message);
    }
    const saved = recQ.data?.entries ?? [];
    const changed = changedEntries(saved, subjects.filter((s) => canWrite(s.id)).map((s) => draftFor(s.id)));
    if (changed.length) {
      const rows = changed.map((e) => ({ record_id: id as string, school_id: ctx.schoolId, subject_id: e.subject_id, work: e.work, progress: e.progress, remarks: e.remarks.trim() || null }));
      const { data, error } = await supabase.from("weekly_work_entries").upsert(rows, { onConflict: "record_id,subject_id" }).select("subject_id");
      if (error) throw new Error(error.message);
      if ((data ?? []).length !== rows.length) throw new Error("Some subjects were not saved. You can only write the subjects you teach.");
    }
    return id;
  }

  const save = useMutation({
    mutationFn: saveWeek,
    onSuccess: async () => { toast.success("Weekly record saved"); await refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save"),
  });
  const submit = useMutation({
    mutationFn: async () => {
      const id = await saveWeek();
      const { data, error } = await supabase.from("weekly_work_records").update({ status: "submitted" }).eq("id", id).select("status").maybeSingle();
      if (error) throw new Error(error.message);
      if (!data || !awaitingReview(data.status)) throw new Error("The week was not submitted");
    },
    onSuccess: async () => { toast.success("Submitted for review"); await refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not submit"),
  });
  const review = useMutation({
    mutationFn: async (status: "approved" | "returned") => {
      if (!record) return;
      if (status === "returned" && !comment.trim()) throw new Error("Say what needs correcting before returning the week");
      const { data, error } = await supabase.from("weekly_work_records").update({ status, review_comment: comment.trim() || null }).eq("id", record.id).select("status").maybeSingle();
      if (error) throw new Error(error.message);
      if (data?.status !== status) throw new Error("The review was not saved");
      return status;
    },
    onSuccess: async (s) => { toast.success(s === "approved" ? "Week approved" : "Returned to the teacher for correction"); setComment(""); await refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save the review"),
  });
  const addComment = useMutation({
    mutationFn: async () => {
      if (!record || !comment.trim()) throw new Error("Type a comment first");
      const { data, error } = await supabase.from("weekly_work_history").insert({ record_id: record.id, school_id: ctx.schoolId, action: "comment", comment: comment.trim() }).select("id").maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error("The comment was not saved");
    },
    onSuccess: async () => { toast.success("Comment added"); setComment(""); await refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not add the comment"),
  });

  function print() {
    const w = window.open("", "_blank");
    if (!w) return toast.error("Allow pop-ups to print the record");
    const rows = subjects.map((s, i) => {
      const e = draftFor(s.id);
      const extra = [e.progress ? PROGRESS_LABELS[e.progress] : "", e.remarks.trim()].filter(Boolean).join(" — ");
      return `<tr><td class="n">${i + 1}</td><td class="s">${esc(s.name)}</td><td class="w">${esc(e.work).replace(/\n/g, "<br>")}${extra ? `<div class="x">${esc(extra)}</div>` : ""}</td></tr>`;
    }).join("");
    w.document.write(`<!doctype html><html><head><title>Weekly Record of Work</title><style>
      body{font-family:Georgia,'Times New Roman',serif;margin:28px;color:#111}
      .head{text-align:center;border-bottom:3px double #1e3a8a;padding-bottom:8px;margin-bottom:10px}
      .head h1{margin:0;font-size:20px;color:#1e3a8a;letter-spacing:.5px}.head h2{margin:4px 0 0;font-size:15px;letter-spacing:3px}
      .meta{display:flex;justify-content:space-between;font-size:12px;margin:8px 0 12px}
      table{width:100%;border-collapse:collapse;font-size:12px}
      th{background:#e8edf7;border:1px solid #333;padding:6px;text-align:left}
      td{border:1px solid #333;padding:6px 8px;vertical-align:top}
      td.n{width:22px;text-align:center}td.s{width:26%;font-weight:bold}
      td.w{min-height:44px;height:44px;background:repeating-linear-gradient(to bottom,transparent 0,transparent 17px,#c7d2e6 17px,#c7d2e6 18px)}
      .x{margin-top:4px;font-style:italic;color:#444;font-size:11px}
      .sign{display:flex;justify-content:space-between;margin-top:36px;font-size:12px}.sign div{width:42%;border-top:1px solid #111;padding-top:4px;text-align:center}
    </style></head><body>
      <div class="head"><h1>${esc(ctx.schoolName)}</h1><h2>WEEKLY RECORD OF WORK</h2></div>
      <div class="meta"><span><b>Class:</b> ${esc(ctx.className)}</span><span><b>Session:</b> ${esc(ctx.session)}</span><span><b>Term:</b> ${TERM_LABELS[ctx.term]}</span><span><b>Week:</b> ${week}</span><span><b>Week ending:</b> ${ending ? fmt(ending) : "________"}</span></div>
      <table><thead><tr><th>#</th><th>Subject</th><th>Work covered this week</th></tr></thead><tbody>${rows}</tbody></table>
      ${record?.review_comment ? `<p style="font-size:12px"><b>Reviewer's comment:</b> ${esc(record.review_comment)}</p>` : ""}
      <div class="sign"><div>Teacher's signature &amp; date</div><div>Form master / Academic coordinator</div></div>
      <p style="font-size:11px;color:#555;margin-top:14px">Status: ${record ? WEEKLY_STATUS_LABELS[record.status] : "Not saved"}</p>
    </body></html>`);
    w.document.close(); w.focus(); w.print();
  }

  const scheme = schemeQ.data ?? [];
  const busy = save.isPending || submit.isPending;

  return (
    <div className="mt-4 space-y-4">
      <Card><CardContent className="grid gap-3 p-4 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end">
        <div className="space-y-1"><Label>Week</Label>
          <Select value={String(week)} onValueChange={(v) => setWeek(Number(v))}><SelectTrigger aria-label="Week"><SelectValue /></SelectTrigger>
            <SelectContent>{Array.from({ length: MAX_WEEKS }, (_, i) => i + 1).map((w) => <SelectItem key={w} value={String(w)}>Week {w}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label htmlFor="wr-ending">Week ending</Label><Input id="wr-ending" type="date" value={ending} disabled={!editable} onChange={(e) => setWeekEndingDraft(e.target.value)} /></div>
        <div className="flex flex-wrap items-center gap-2">
          {record ? <Badge variant={statusTone(record.status)}>{WEEKLY_STATUS_LABELS[record.status]}</Badge> : <Badge variant="outline">Not started</Badge>}
          {record && record.submission_count > 1 && <span className="text-xs text-muted-foreground">Submitted {record.submission_count} times</span>}
        </div>
        <Button variant="outline" onClick={print} disabled={!subjects.length}><Printer className="mr-2 h-4 w-4" />Print</Button>
      </CardContent></Card>

      {record?.status === "returned" && record.review_comment && (
        <Card className="border-destructive/50"><CardContent className="p-4 text-sm"><b>Returned for correction:</b> {record.review_comment}</CardContent></Card>
      )}
      {!editable && <p className="text-sm text-muted-foreground">This week has been {record?.status === "approved" ? "approved" : "submitted for review"} and is locked. A reviewer can return it if it needs correction.</p>}

      {subjectsQ.isPending || recQ.isPending ? <p className="text-muted-foreground">Loading…</p> : recQ.isError ? <p className="text-destructive">Could not load this week. Please refresh.</p> : subjects.length === 0 ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">This class has no approved subjects yet. Add them in Classes &amp; Subjects.</CardContent></Card>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <div className="hidden grid-cols-[minmax(0,14rem)_minmax(0,1fr)] border-b bg-muted/60 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:grid"><span>Subject</span><span>Work covered this week</span></div>
          {subjects.map((s) => {
            const d = draftFor(s.id);
            const writable = canWrite(s.id);
            const ref = scheme.filter((x) => x.subject_id === s.id).map((x) => x.topic).join("; ");
            return (
              <div key={s.id} className="grid gap-2 border-b px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
                <div className="min-w-0">
                  <p className="font-semibold">{s.name}</p>
                  {ref && <p className="mt-1 text-xs text-muted-foreground">Scheme of Work (for reference): {ref}</p>}
                </div>
                <div className="min-w-0 space-y-2">
                  <Textarea aria-label={`${s.name} work covered`} rows={3} value={d.work} disabled={!writable} placeholder={writable ? "Type the topics, revision, exercises, practicals or classwork done…" : "Only the subject teacher or form master can write here"} onChange={(e) => setDraft(s.id, { work: e.target.value })} className="bg-[repeating-linear-gradient(to_bottom,transparent_0,transparent_23px,var(--border)_23px,var(--border)_24px)] leading-6" />
                  <div className="grid gap-2 sm:grid-cols-[12rem_minmax(0,1fr)]">
                    <Select value={d.progress ?? "none"} disabled={!writable} onValueChange={(v) => setDraft(s.id, { progress: v === "none" ? null : (v as Progress) })}>
                      <SelectTrigger aria-label={`${s.name} progress`}><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="none">Progress (optional)</SelectItem>{PROGRESS.map((p) => <SelectItem key={p} value={p}>{PROGRESS_LABELS[p]}</SelectItem>)}</SelectContent>
                    </Select>
                    <Input aria-label={`${s.name} remarks`} value={d.remarks} disabled={!writable} placeholder="Remarks, e.g. reason for delay (optional)" onChange={(e) => setDraft(s.id, { remarks: e.target.value })} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editable && subjects.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => save.mutate()} disabled={busy}><Save className="mr-2 h-4 w-4" />{save.isPending ? "Saving…" : "Save"}</Button>
          {(record ? canSubmit : ctx.isReviewer || ctx.isFormMaster) && (
            <Button variant="secondary" onClick={() => submit.mutate()} disabled={busy}><Send className="mr-2 h-4 w-4" />{record?.status === "returned" ? "Resubmit for review" : "Submit for review"}</Button>
          )}
        </div>
      )}

      {record && (ctx.isReviewer || (recQ.data?.history.length ?? 0) > 0) && (
        <Card>
          <CardHeader><CardTitle className="text-base">Review and comments</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {(recQ.data?.history ?? []).map((h) => (
              <div key={h.id} className="text-sm"><span className="font-medium">{recQ.data?.names[h.actor] ?? "Staff"}</span> <span className="text-muted-foreground">· {h.action === "comment" ? "commented" : (WEEKLY_STATUS_LABELS[h.action as WeeklyStatus] ?? h.action).toLowerCase()} · {new Date(h.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</span>{h.comment && <p className="mt-0.5 whitespace-pre-wrap">{h.comment}</p>}</div>
            ))}
            {ctx.isReviewer && (
              <>
                <Textarea aria-label="Reviewer comment" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comment for the teacher" />
                <div className="flex flex-wrap gap-2">
                  {awaitingReview(record.status) && <>
                    <Button onClick={() => review.mutate("approved")} disabled={review.isPending}><CheckCircle2 className="mr-2 h-4 w-4" />Approve</Button>
                    <Button variant="destructive" onClick={() => review.mutate("returned")} disabled={review.isPending}><Undo2 className="mr-2 h-4 w-4" />Return for correction</Button>
                  </>}
                  <Button variant="outline" onClick={() => addComment.mutate()} disabled={addComment.isPending}>Add comment</Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ReviewQueue({ schoolId, onOpen }: { schoolId: string; onOpen: (classId: string, session: string, term: TermName) => void }) {
  const q = useQuery({
    queryKey: ["weekly-queue", schoolId],
    queryFn: async () => {
      const { data, error } = await supabase.from("weekly_work_records").select("id, class_id, session, term, week, week_ending, status, submitted_at, submission_count, classes(name, arm)").eq("school_id", schoolId).in("status", ["submitted", "resubmitted"]).order("submitted_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  if (q.isPending) return <p className="mt-4 text-muted-foreground">Loading…</p>;
  if (q.isError) return <p className="mt-4 text-destructive">Could not load the review queue.</p>;
  if (!q.data.length) return <p className="mt-4 text-sm text-muted-foreground">No weekly records are waiting for review.</p>;
  return (
    <div className="mt-4 space-y-2">
      {q.data.map((r) => (
        <Card key={r.id}><CardContent className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
          <div className="min-w-0">
            <p className="truncate font-medium">{classDisplayName(r.classes)} · Week {r.week} · {TERM_LABELS[r.term as TermName]} {r.session}</p>
            <p className="text-xs text-muted-foreground">Week ending {fmt(r.week_ending)} · {WEEKLY_STATUS_LABELS[r.status as WeeklyStatus]}{r.submitted_at ? ` ${new Date(r.submitted_at).toLocaleDateString("en-NG")}` : ""}{r.submission_count > 1 ? ` · attempt ${r.submission_count}` : ""}</p>
          </div>
          <Button size="sm" onClick={() => onOpen(r.class_id, r.session, r.term as TermName)}>Open</Button>
        </CardContent></Card>
      ))}
      <p className="text-xs text-muted-foreground">Open a record, then choose its week to read it and approve or return it.</p>
    </div>
  );
}

function TermSummary({ ctx }: { ctx: Ctx }) {
  const subjectsQ = useClassSubjects(ctx.schoolId, ctx.classId);
  const q = useQuery({
    queryKey: ["weekly-term", ctx.schoolId, ctx.classId, ctx.session, ctx.term],
    queryFn: async () => {
      const { data, error } = await supabase.from("weekly_work_records").select("id, week, week_ending, status, weekly_work_entries(subject_id, work, progress, remarks)").eq("class_id", ctx.classId).eq("session", ctx.session).eq("term", ctx.term).order("week");
      if (error) throw error;
      return data ?? [];
    },
  });
  const subjects = subjectsQ.data ?? [];
  const weeks = q.data ?? [];
  const allEntries = useMemo(() => weeks.flatMap((w) => w.weekly_work_entries), [weeks]);
  const coverage = useMemo(() => coverageBySubject(subjects.map((s) => s.id), allEntries), [subjects, allEntries]);

  function print() {
    const w = window.open("", "_blank");
    if (!w) return toast.error("Allow pop-ups to print the summary");
    const cov = subjects.map((s, i) => { const c = coverage[i]; return `<tr><td>${esc(s.name)}</td><td>${c?.weeksWritten ?? 0}</td><td>${c?.completed ?? 0}</td><td>${c?.partial ?? 0}</td><td>${c?.notTaught ?? 0}</td><td>${c?.rescheduled ?? 0}</td></tr>`; }).join("");
    const body = weeks.map((wk) => `<h3>Week ${wk.week} — ending ${fmt(wk.week_ending)} <small>(${WEEKLY_STATUS_LABELS[wk.status as WeeklyStatus]})</small></h3><table><tbody>${subjects.map((s) => { const e = wk.weekly_work_entries.find((x) => x.subject_id === s.id); return `<tr><td class="s">${esc(s.name)}</td><td>${esc(e?.work ?? "").replace(/\n/g, "<br>")}${e?.progress ? ` <i>(${PROGRESS_LABELS[e.progress as Progress]})</i>` : ""}</td></tr>`; }).join("")}</tbody></table>`).join("");
    w.document.write(`<!doctype html><html><head><title>Termly Record of Work</title><style>body{font-family:Georgia,serif;margin:24px;color:#111}h1{font-size:18px;margin:0;text-align:center;color:#1e3a8a}h2{font-size:13px;text-align:center;letter-spacing:2px;margin:4px 0 14px}h3{font-size:13px;margin:16px 0 4px}table{border-collapse:collapse;width:100%;font-size:11px}th,td{border:1px solid #444;padding:4px 6px;vertical-align:top;text-align:left}th{background:#e8edf7}td.s{width:24%;font-weight:bold}</style></head><body><h1>${esc(ctx.schoolName)}</h1><h2>RECORD OF WORK — ${esc(ctx.className)} · ${TERM_LABELS[ctx.term]} ${esc(ctx.session)}</h2><table><thead><tr><th>Subject</th><th>Weeks written</th><th>Completed</th><th>Partial</th><th>Not taught</th><th>Rescheduled</th></tr></thead><tbody>${cov}</tbody></table>${body}</body></html>`);
    w.document.close(); w.focus(); w.print();
  }

  if (q.isPending || subjectsQ.isPending) return <p className="mt-4 text-muted-foreground">Loading…</p>;
  if (q.isError) return <p className="mt-4 text-destructive">Could not load the termly summary.</p>;
  return (
    <div className="mt-4 space-y-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <p className="min-w-0 text-sm text-muted-foreground">{weeks.length} week{weeks.length === 1 ? "" : "s"} recorded for {ctx.className}, {TERM_LABELS[ctx.term]} {ctx.session}. Coverage counts only what teachers typed and marked.</p>
        <Button variant="outline" onClick={print} disabled={!weeks.length}><Printer className="mr-2 h-4 w-4" />Print term</Button>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2">Subject</th><th className="px-3 py-2">Weeks written</th><th className="px-3 py-2">Completed</th><th className="px-3 py-2">Partial</th><th className="px-3 py-2">Not taught</th><th className="px-3 py-2">Rescheduled</th></tr></thead>
          <tbody>{subjects.map((s, i) => { const c = coverage[i]; return (
            <tr key={s.id} className="border-t"><td className="px-3 py-2 font-medium">{s.name}</td><td className="px-3 py-2">{c?.weeksWritten ?? 0} / {weeks.length}</td><td className="px-3 py-2">{c?.completed ?? 0}</td><td className="px-3 py-2">{c?.partial ?? 0}</td><td className="px-3 py-2">{c?.notTaught ?? 0}</td><td className="px-3 py-2">{c?.rescheduled ?? 0}</td></tr>
          ); })}</tbody>
        </table>
      </div>
      {weeks.length > 0 && (
        <div className="space-y-2">{weeks.map((wk) => (
          <div key={wk.id} className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">Week {wk.week}</span><span className="text-muted-foreground">ending {fmt(wk.week_ending)}</span><Badge variant={statusTone(wk.status as WeeklyStatus)}>{WEEKLY_STATUS_LABELS[wk.status as WeeklyStatus]}</Badge></div>
        ))}</div>
      )}
    </div>
  );
}
