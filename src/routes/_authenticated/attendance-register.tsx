import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { schoolToday } from "@/hooks/useDepartmentHub";
import { markedDays, monthRange, openingDays, pupilRegister, schoolWeek, summariseRegister, type RegisterSummary } from "@/lib/attendance-register";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/attendance-register")({
  head: () => ({
    meta: [
      { title: "Attendance Register Reports — Alegacy" },
      { name: "description", content: "Weekly, monthly and termly student attendance registers with boys and girls figures." },
      { property: "og:title", content: "Attendance Register Reports — Alegacy" },
      { property: "og:description", content: "Weekly, monthly and termly attendance registers with boys/girls figures." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RegisterPage,
});

type Period = "week" | "month" | "term" | "custom";
type Cls = { id: string; name: string; arm: string | null };
type Stu = { id: string; first_name: string; last_name: string; admission_no: string; gender: string | null; class_id: string | null };
type Mark = { student_id: string; date: string; status: string };
type CalRow = { id: string; title: string; kind: string; start_date: string; end_date: string; term: string | null; session: string | null };

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error instanceof Error ? error : new Error((error as { message?: string })?.message ?? "Could not load records");
    out.push(...(data ?? []));
    if (!data || data.length < 1000 || out.length >= 50000) break;
  }
  return out;
}

const className = (c: Cls) => [c.name, c.arm].filter(Boolean).join(" ");
const pct = (n: number | null) => (n === null ? "—" : `${n}%`);
const num = (n: number | null) => (n === null ? "—" : String(n));
const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function RegisterPage() {
  const { schoolId } = useAuth();
  if (!schoolId) return <p className="text-muted-foreground">Select a school first.</p>;
  return <Register key={schoolId} schoolId={schoolId} />;
}

function Register({ schoolId }: { schoolId: string }) {
  const { user, roles } = useAuth();
  const isAdmin = roles.includes("super_admin") || roles.includes("school_admin");
  const today = schoolToday();
  const [period, setPeriod] = useState<Period>("week");
  const [ref, setRef] = useState(today);
  const [termId, setTermId] = useState("");
  const [custom, setCustom] = useState({ start: today.slice(0, 8) + "01", end: today });
  const [classId, setClassId] = useState("all");

  const schoolQ = useQuery({ queryKey: ["register-school", schoolId], queryFn: async () => (await supabase.from("schools").select("name, current_session").eq("id", schoolId).maybeSingle()).data });
  const classesQ = useQuery({
    queryKey: ["register-classes", schoolId, isAdmin, user?.id],
    queryFn: async () => {
      let q = supabase.from("classes").select("id, name, arm").eq("school_id", schoolId).eq("active", true).order("name");
      if (!isAdmin && user?.id) q = q.eq("teacher_id", user.id);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Cls[];
    },
  });
  const calQ = useQuery({
    queryKey: ["school-calendar", schoolId],
    queryFn: async () => {
      const { data, error } = await supabase.from("school_calendar_events").select("id, title, kind, start_date, end_date, term, session").eq("school_id", schoolId).order("start_date");
      if (error) throw error;
      return (data ?? []) as CalRow[];
    },
  });
  const terms = (calQ.data ?? []).filter((e) => e.kind === "term");
  const term = terms.find((t) => t.id === termId) ?? terms.find((t) => t.start_date <= today && today <= t.end_date) ?? terms.at(-1);

  const range = useMemo(() => {
    if (period === "week") return schoolWeek(ref);
    if (period === "month") return monthRange(ref);
    if (period === "term") return term ? { start: term.start_date, end: term.end_date } : null;
    return custom.start && custom.end && custom.start <= custom.end ? custom : null;
  }, [period, ref, term, custom]);

  const classes = classesQ.data ?? [];
  const scopeIds = classId === "all" ? classes.map((c) => c.id) : [classId];

  const dataQ = useQuery({
    queryKey: ["attendance-register", schoolId, range?.start, range?.end, scopeIds.join(",")],
    enabled: Boolean(range && scopeIds.length),
    queryFn: async () => {
      const ids = scopeIds;
      const [students, marks] = await Promise.all([
        fetchAll<Stu>((f, t) => supabase.from("students").select("id, first_name, last_name, admission_no, gender, class_id").eq("school_id", schoolId).eq("active", true).in("class_id", ids).order("first_name").range(f, t)),
        fetchAll<Mark>((f, t) => supabase.from("attendance").select("student_id, date, status").eq("school_id", schoolId).in("class_id", ids).gte("date", range!.start).lte("date", range!.end).range(f, t)),
      ]);
      return { students, marks };
    },
  });

  const hasCalendar = (calQ.data ?? []).length > 0;
  const days = useMemo(() => {
    if (!range) return [];
    if (hasCalendar) return openingDays(range.start, range.end, calQ.data ?? [], today);
    return markedDays(dataQ.data?.marks ?? [], range.start, range.end);
  }, [range, hasCalendar, calQ.data, dataQ.data, today]);

  const perClass = useMemo(() => {
    const st = dataQ.data?.students ?? [];
    const mk = dataQ.data?.marks ?? [];
    return classes.filter((c) => scopeIds.includes(c.id)).map((c) => {
      const pupils = st.filter((s) => s.class_id === c.id);
      const ids = new Set(pupils.map((p) => p.id));
      return { c, summary: summariseRegister(pupils, mk.filter((m) => ids.has(m.student_id)), days) };
    });
  }, [dataQ.data, classes, scopeIds.join(","), days]);
  const whole = useMemo(() => summariseRegister(dataQ.data?.students ?? [], dataQ.data?.marks ?? [], days), [dataQ.data, days]);
  const pupils = useMemo(() => classId === "all" ? [] : (dataQ.data?.students ?? []).map((s) => ({ s, row: pupilRegister(s.id, dataQ.data?.marks ?? [], days) })), [classId, dataQ.data, days]);

  const scopeLabel = classId === "all" ? "All classes" : className(classes.find((c) => c.id === classId) ?? { id: "", name: "Class", arm: null });
  const periodLabel = range ? `${fmt(range.start)} – ${fmt(range.end)}` : "";
  const title = `Attendance register · ${scopeLabel} · ${periodLabel}`;

  const summaryRows = (label: string, s: RegisterSummary) => [label, s.boys.enrolment, s.girls.enrolment, s.total.enrolment, s.boys.attendance, s.girls.attendance, s.total.attendance, num(s.total.averageDaily), pct(s.boys.percent), pct(s.girls.percent), pct(s.total.percent)];
  const SUMMARY_HEAD = ["Class", "Boys enrolled", "Girls enrolled", "Total enrolled", "Boys attendance", "Girls attendance", "Total attendance", "Average daily", "Boys %", "Girls %", "Total %"];
  const PUPIL_HEAD = ["Pupil", "Adm. No", "Gender", "Present", "Late", "Absent", "Excused", "Not marked", "Attendance %"];
  const tableRows = () => {
    const rows = perClass.map(({ c, summary }) => summaryRows(className(c), summary));
    if (classId === "all") rows.push(summaryRows("Whole school", whole));
    return rows;
  };
  const pupilRows = () => pupils.map(({ s, row }) => [`${s.first_name} ${s.last_name}`, s.admission_no, s.gender ?? "", row.present, row.late, row.absent, row.excused, row.unmarked, pct(row.percent)]);

  async function exportExcel() {
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();
      const info = [[schoolQ.data?.name ?? ""], [title], [`Opening days: ${days.length}`], []];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([...info, SUMMARY_HEAD, ...tableRows()]), "Summary");
      if (pupils.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([...info, PUPIL_HEAD, ...pupilRows()]), "Pupils");
      XLSX.writeFile(wb, `attendance_register_${scopeLabel.replace(/\s+/g, "_")}_${range?.start ?? ""}.xlsx`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not make the Excel file"); }
  }

  function print() {
    const w = window.open("", "_blank");
    if (!w) return toast.error("Allow pop-ups to print the register");
    const table = (head: string[], rows: (string | number)[][]) => `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(String(v))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>body{font-family:Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0}h2{font-size:14px;margin:4px 0 12px;font-weight:normal}table{border-collapse:collapse;width:100%;margin-bottom:18px;font-size:11px}th,td{border:1px solid #555;padding:4px 6px;text-align:center}th{background:#eee}td:first-child{text-align:left}p{font-size:11px}</style></head><body><h1>${esc(schoolQ.data?.name ?? "")}</h1><h2>${esc(title)} · Opening days: ${days.length}</h2>${table(SUMMARY_HEAD, tableRows())}${pupils.length ? table(PUPIL_HEAD, pupilRows()) : ""}<p>Attendance % = total attendance ÷ (enrolment × opening days) × 100. Late counts as present; pupils not marked are not counted as absent.</p></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  const ready = Boolean(range && dataQ.data);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Attendance Register Reports</h1>
        <p className="text-sm text-muted-foreground">Weekly, monthly and termly registers with boys, girls and totals. Staff attendance is kept separately.</p>
      </div>

      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div><Label htmlFor="reg-class">Class</Label>
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger id="reg-class"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{isAdmin ? "All classes" : "All my classes"}</SelectItem>
                {classes.map((c) => <SelectItem key={c.id} value={c.id}>{className(c)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div><Label htmlFor="reg-period">Period</Label>
            <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
              <SelectTrigger id="reg-period"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="week">Weekly</SelectItem><SelectItem value="month">Monthly</SelectItem><SelectItem value="term">Termly</SelectItem><SelectItem value="custom">Choose dates</SelectItem></SelectContent>
            </Select>
          </div>
          {(period === "week" || period === "month") && (
            <div><Label htmlFor="reg-ref">{period === "week" ? "Any day in the week" : "Any day in the month"}</Label><Input id="reg-ref" type="date" value={ref} onChange={(e) => setRef(e.target.value || today)} /></div>
          )}
          {period === "term" && (
            <div><Label htmlFor="reg-term">Term</Label>
              {terms.length ? (
                <Select value={term?.id ?? ""} onValueChange={setTermId}>
                  <SelectTrigger id="reg-term"><SelectValue placeholder="Choose term" /></SelectTrigger>
                  <SelectContent>{terms.map((t) => <SelectItem key={t.id} value={t.id}>{t.title}</SelectItem>)}</SelectContent>
                </Select>
              ) : <p className="pt-2 text-sm text-muted-foreground">No term dates yet. <Link to="/calendar" className="font-medium text-primary underline">Add them in the calendar</Link>.</p>}
            </div>
          )}
          {period === "custom" && (
            <>
              <div><Label htmlFor="reg-from">From</Label><Input id="reg-from" type="date" value={custom.start} onChange={(e) => setCustom({ ...custom, start: e.target.value })} /></div>
              <div><Label htmlFor="reg-to">To</Label><Input id="reg-to" type="date" value={custom.end} onChange={(e) => setCustom({ ...custom, end: e.target.value })} /></div>
            </>
          )}
        </CardContent>
      </Card>

      {!hasCalendar && calQ.isSuccess && (
        <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">This school has no calendar yet, so opening days are the days a register was taken. <Link to="/calendar" className="font-medium text-primary underline">Add term dates and holidays</Link> for exact percentages.</p>
      )}

      {!classes.length && classesQ.isSuccess ? <p className="text-sm text-muted-foreground">{isAdmin ? "No active classes yet." : "You are not the form master of any class yet."}</p> : (
        <Card>
          <CardHeader className="flex flex-col gap-2 space-y-0 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">{scopeLabel}{periodLabel ? ` · ${periodLabel}` : ""}</CardTitle>
              <p className="text-sm text-muted-foreground">Opening days: <strong>{ready ? days.length : "…"}</strong></p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={!ready} onClick={print}><Printer className="mr-2 h-4 w-4" />Print</Button>
              <Button variant="outline" size="sm" disabled={!ready} onClick={exportExcel}><Download className="mr-2 h-4 w-4" />Excel</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {dataQ.error ? <p className="text-sm text-destructive">{(dataQ.error as Error).message}</p>
              : !range ? <p className="text-sm text-muted-foreground">Choose a period.</p>
              : !ready ? <p className="text-sm text-muted-foreground">Loading register…</p>
              : (
                <>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow>{SUMMARY_HEAD.map((h, i) => <TableHead key={h} className={i ? "text-right" : ""}>{h}</TableHead>)}</TableRow></TableHeader>
                      <TableBody>
                        {tableRows().map((r, i) => (
                          <TableRow key={i} className={classId === "all" && i === perClass.length ? "bg-muted/50 font-semibold" : ""}>
                            {r.map((v, j) => <TableCell key={j} className={j ? "text-right tabular-nums" : "whitespace-nowrap"}>{v}</TableCell>)}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {pupils.length > 0 && (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader><TableRow>{PUPIL_HEAD.map((h, i) => <TableHead key={h} className={i > 2 ? "text-right" : ""}>{h}</TableHead>)}</TableRow></TableHeader>
                        <TableBody>
                          {pupils.map(({ s, row }) => (
                            <TableRow key={s.id}>
                              <TableCell className="whitespace-nowrap">{s.first_name} {s.last_name}</TableCell>
                              <TableCell>{s.admission_no}</TableCell>
                              <TableCell className="capitalize">{s.gender ?? "—"}</TableCell>
                              <TableCell className="text-right tabular-nums">{row.present}</TableCell>
                              <TableCell className="text-right tabular-nums">{row.late}</TableCell>
                              <TableCell className="text-right tabular-nums">{row.absent}</TableCell>
                              <TableCell className="text-right tabular-nums">{row.excused}</TableCell>
                              <TableCell className="text-right tabular-nums">{row.unmarked}</TableCell>
                              <TableCell className={`text-right font-semibold tabular-nums ${row.percent !== null && row.percent < 75 ? "text-destructive" : ""}`}>{pct(row.percent)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">Attendance % = total attendance ÷ (enrolment × opening days) × 100. Late counts as present; pupils not marked are never counted as absent. Enrolment is the class's current active pupils.</p>
                </>
              )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
