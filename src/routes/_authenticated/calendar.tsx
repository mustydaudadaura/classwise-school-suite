import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, Pencil, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { schoolToday } from "@/hooks/useDepartmentHub";
import { CALENDAR_KINDS, CALENDAR_KIND_LABELS, NON_OPENING_KINDS, openingDays, type CalendarKind } from "@/lib/attendance-register";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/calendar")({
  head: () => ({
    meta: [
      { title: "School Calendar — Alegacy" },
      { name: "description", content: "Term dates, holidays, mid-term breaks, closures and school events that set attendance opening days." },
      { property: "og:title", content: "School Calendar — Alegacy" },
      { property: "og:description", content: "Term dates, holidays and closures for each school." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CalendarPage,
});

type Entry = { id: string; title: string; kind: string; start_date: string; end_date: string; term: "first" | "second" | "third" | null; session: string | null; notes: string | null };
type Draft = { id?: string; title: string; kind: CalendarKind; start_date: string; end_date: string; term: "first" | "second" | "third" | ""; session: string; notes: string };

const TERM_LABEL = { first: "First Term", second: "Second Term", third: "Third Term" } as const;
const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });

function CalendarPage() {
  const { schoolId } = useAuth();
  if (!schoolId) return <p className="text-muted-foreground">Select a school first.</p>;
  return <SchoolCalendar key={schoolId} schoolId={schoolId} />;
}

function SchoolCalendar({ schoolId }: { schoolId: string }) {
  const qc = useQueryClient();
  const today = schoolToday();
  const blank: Draft = { title: "", kind: "holiday", start_date: today, end_date: today, term: "", session: "", notes: "" };
  const [draft, setDraft] = useState<Draft>(blank);
  const [show, setShow] = useState<"upcoming" | "all">("upcoming");

  const canEdit = useQuery({
    queryKey: ["calendar-can-edit", schoolId],
    queryFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return false;
      const [{ data: m }, { data: s }] = await Promise.all([
        supabase.rpc("can_manage_school", { _user_id: u.user.id, _school_id: schoolId }),
        supabase.rpc("is_super_admin", { _user_id: u.user.id }),
      ]);
      return Boolean(m || s);
    },
  });
  const schoolQ = useQuery({
    queryKey: ["calendar-school", schoolId],
    queryFn: async () => (await supabase.from("schools").select("current_session").eq("id", schoolId).maybeSingle()).data,
  });
  const entriesQ = useQuery({
    queryKey: ["school-calendar", schoolId],
    queryFn: async () => {
      const { data, error } = await supabase.from("school_calendar_events").select("id, title, kind, start_date, end_date, term, session, notes").eq("school_id", schoolId).order("start_date");
      if (error) throw error;
      return (data ?? []) as Entry[];
    },
  });

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      const title = d.title.trim();
      if (!title) throw new Error("Give the entry a title");
      if (!d.start_date || !d.end_date) throw new Error("Choose the start and end dates");
      if (d.end_date < d.start_date) throw new Error("The end date is before the start date");
      if (d.kind === "term" && !d.term) throw new Error("Choose which term these dates are for");
      const row = {
        school_id: schoolId, title, kind: d.kind, start_date: d.start_date, end_date: d.end_date,
        term: d.kind === "term" ? (d.term || null) : null,
        session: d.session.trim() || schoolQ.data?.current_session || null,
        notes: d.notes.trim() || null,
      };
      const res = d.id
        ? await supabase.from("school_calendar_events").update(row).eq("id", d.id).eq("school_id", schoolId).select("id").maybeSingle()
        : await supabase.from("school_calendar_events").insert(row).select("id").maybeSingle();
      if (res.error) throw new Error(res.error.message);
      if (!res.data) throw new Error("The entry was not saved. Only school administrators can change the calendar.");
    },
    onSuccess: async (_r, d) => {
      toast.success(d.id ? "Calendar entry updated" : "Added to the school calendar");
      setDraft(blank);
      await Promise.all([qc.invalidateQueries({ queryKey: ["school-calendar", schoolId] }), qc.invalidateQueries({ queryKey: ["department-hub"] }), qc.invalidateQueries({ queryKey: ["attendance-register"] })]);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save"),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("school_calendar_events").delete().eq("id", id).eq("school_id", schoolId).select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("The entry was not removed");
    },
    onSuccess: async () => {
      toast.success("Calendar entry removed");
      await Promise.all([qc.invalidateQueries({ queryKey: ["school-calendar", schoolId] }), qc.invalidateQueries({ queryKey: ["department-hub"] }), qc.invalidateQueries({ queryKey: ["attendance-register"] })]);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not remove"),
  });

  const entries = entriesQ.data ?? [];
  const terms = entries.filter((e) => e.kind === "term");
  const listed = show === "upcoming" ? entries.filter((e) => e.end_date >= today) : entries;
  const termStats = useMemo(() => terms.map((t) => ({ t, days: openingDays(t.start_date, t.end_date, entries).length })), [terms, entries]);
  const editable = canEdit.data === true;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">School Calendar</h1>
        <p className="text-sm text-muted-foreground">Term dates, holidays, mid-term breaks and closures. Attendance percentages count only opening days: weekdays that are not holidays, breaks or closures.</p>
      </div>

      {termStats.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-3">
          {termStats.map(({ t, days }) => (
            <Card key={t.id}><CardContent className="p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t.term ? TERM_LABEL[t.term] : t.title}{t.session ? ` · ${t.session}` : ""}</p>
              <p className="mt-1 text-2xl font-bold">{days} <span className="text-sm font-normal text-muted-foreground">opening days</span></p>
              <p className="text-xs text-muted-foreground">{fmt(t.start_date)} – {fmt(t.end_date)}</p>
            </CardContent></Card>
          ))}
        </div>
      )}

      {editable && (
        <Card>
          <CardHeader><CardTitle className="text-base">{draft.id ? "Edit calendar entry" : "Add to the calendar"}</CardTitle></CardHeader>
          <CardContent>
            <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(draft); }}>
              <div><Label htmlFor="cal-kind">Type</Label>
                <Select value={draft.kind} onValueChange={(v) => setDraft({ ...draft, kind: v as CalendarKind })}>
                  <SelectTrigger id="cal-kind"><SelectValue /></SelectTrigger>
                  <SelectContent>{CALENDAR_KINDS.map((k) => <SelectItem key={k} value={k}>{CALENDAR_KIND_LABELS[k]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div><Label htmlFor="cal-title">Title</Label><Input id="cal-title" value={draft.title} maxLength={120} placeholder={draft.kind === "term" ? "First Term 2026/2027" : "Independence Day"} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></div>
              {draft.kind === "term" && (
                <div><Label htmlFor="cal-term">Term</Label>
                  <Select value={draft.term} onValueChange={(v) => setDraft({ ...draft, term: v as Draft["term"] })}>
                    <SelectTrigger id="cal-term"><SelectValue placeholder="Choose term" /></SelectTrigger>
                    <SelectContent>{(["first", "second", "third"] as const).map((t) => <SelectItem key={t} value={t}>{TERM_LABEL[t]}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              )}
              <div><Label htmlFor="cal-start">Starts</Label><Input id="cal-start" type="date" value={draft.start_date} onChange={(e) => setDraft({ ...draft, start_date: e.target.value, end_date: draft.end_date < e.target.value ? e.target.value : draft.end_date })} /></div>
              <div><Label htmlFor="cal-end">Ends</Label><Input id="cal-end" type="date" value={draft.end_date} min={draft.start_date} onChange={(e) => setDraft({ ...draft, end_date: e.target.value })} /></div>
              <div><Label htmlFor="cal-session">Session</Label><Input id="cal-session" value={draft.session} maxLength={20} placeholder={schoolQ.data?.current_session ?? "2026/2027"} onChange={(e) => setDraft({ ...draft, session: e.target.value })} /></div>
              <div className="sm:col-span-2 lg:col-span-3"><Label htmlFor="cal-notes">Notes (optional)</Label><Input id="cal-notes" value={draft.notes} maxLength={500} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></div>
              <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
                <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : draft.id ? "Save changes" : "Add entry"}</Button>
                {draft.id && <Button type="button" variant="outline" onClick={() => setDraft(blank)}>Cancel</Button>}
              </div>
              {(NON_OPENING_KINDS as readonly string[]).includes(draft.kind) && <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">Days in this entry are not counted as opening days.</p>}
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">Calendar entries</CardTitle>
          <Select value={show} onValueChange={(v) => setShow(v as "upcoming" | "all")}>
            <SelectTrigger className="w-40" aria-label="Show"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="upcoming">Upcoming</SelectItem><SelectItem value="all">All entries</SelectItem></SelectContent>
          </Select>
        </CardHeader>
        <CardContent className="p-0">
          {entriesQ.error ? <p className="p-4 text-sm text-destructive">{(entriesQ.error as Error).message}</p>
            : entriesQ.isLoading ? <p className="p-4 text-sm text-muted-foreground">Loading…</p>
            : !listed.length ? <p className="p-6 text-center text-sm text-muted-foreground">{entries.length ? "Nothing upcoming." : "No calendar entries yet. Start by adding this term's dates and holidays."}</p>
            : (
              <ul className="divide-y">
                {listed.map((e) => (
                  <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <CalendarDays className="h-5 w-5 shrink-0 text-primary" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{e.title}</p>
                        <p className="text-xs text-muted-foreground">{CALENDAR_KIND_LABELS[e.kind as CalendarKind] ?? e.kind} · {fmt(e.start_date)}{e.end_date !== e.start_date ? ` – ${fmt(e.end_date)}` : ""}{e.session ? ` · ${e.session}` : ""}</p>
                      </div>
                    </div>
                    {editable && (
                      <div className="flex shrink-0 gap-1">
                        <Button size="icon" variant="ghost" aria-label={`Edit ${e.title}`} onClick={() => { setDraft({ id: e.id, title: e.title, kind: e.kind as CalendarKind, start_date: e.start_date, end_date: e.end_date, term: e.term ?? "", session: e.session ?? "", notes: e.notes ?? "" }); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" aria-label={`Remove ${e.title}`} disabled={remove.isPending} onClick={() => { if (window.confirm(`Remove "${e.title}" from the calendar?`)) remove.mutate(e.id); }}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
        </CardContent>
      </Card>
    </div>
  );
}
