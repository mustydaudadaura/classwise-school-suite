import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, FileCheck2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { CURRENT_ACADEMIC_SESSION } from "@/lib/academic-session";
import { buildClassResultProgress, type ResultAssessment, type ResultClass, type ResultReportCard, type ResultStudent, type ResultSubject } from "@/lib/result-readiness";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Term = "first" | "second" | "third";
const TERM_LABEL: Record<Term, string> = { first: "First Term", second: "Second Term", third: "Third Term" };

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) return rows;
  }
}

/** Administrator-only prompt; saved draft/submitted/approved scores all count, with no approval gate. */
export function ResultPublicationAlert({ schoolId }: { schoolId: string }) {
  const { data, error, isPending } = useQuery({
    queryKey: ["result-publication", schoolId],
    queryFn: async () => {
      const { data: school, error: schoolError } = await supabase.from("schools").select("current_session, current_term").eq("id", schoolId).maybeSingle();
      if (schoolError) throw schoolError;
      const session = school?.current_session || CURRENT_ACADEMIC_SESSION;
      const term: Term = school?.current_term === "second" || school?.current_term === "third" ? school.current_term : "first";
      const [classes, students, subjects, assessments, reportCards] = await Promise.all([
        fetchAll<ResultClass>((from, to) => supabase.from("classes").select("id, name, arm").eq("school_id", schoolId).eq("active", true).eq("pending_activation", false).order("id").range(from, to)),
        fetchAll<ResultStudent>((from, to) => supabase.from("students").select("id, class_id").eq("school_id", schoolId).eq("active", true).eq("pending_activation", false).order("id").range(from, to)),
        fetchAll<ResultSubject>((from, to) => supabase.from("subjects").select("id, class_id").eq("school_id", schoolId).eq("active", true).eq("pending_activation", false).order("id").range(from, to)),
        fetchAll<ResultAssessment>((from, to) => supabase.from("assessments").select("class_id, student_id, subject_id, total").eq("school_id", schoolId).eq("session", session).eq("term", term).order("id").range(from, to)),
        fetchAll<ResultReportCard>((from, to) => supabase.from("report_cards").select("student_id, class_id, published").eq("school_id", schoolId).eq("session", session).eq("term", term).order("id").range(from, to)),
      ]);
      return {
        session,
        term,
        ready: buildClassResultProgress({ classes, students, subjects, assessments, reportCards }).filter((row) => row.awaitingPublication),
      };
    },
    staleTime: 30_000,
  });

  if (error) return <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">Could not check which class results are ready to publish: {error.message}</p>;
  if (isPending || !data?.ready.length) return null;

  return (
    <Card role="alert" aria-label="Class results ready to publish" className="overflow-hidden border-primary/40 bg-primary/5 shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="rounded-lg bg-primary p-2 text-primary-foreground"><FileCheck2 className="h-5 w-5" aria-hidden /></span>
          <div>
            <CardTitle className="text-lg">Results ready to publish</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{data.ready.length} class{data.ready.length === 1 ? " has" : "es have"} finished entering scores for every registered subject. Kindly publish their results.</p>
          </div>
        </div>
        <Badge variant="outline" className="shrink-0 bg-background">{data.session} · {TERM_LABEL[data.term]}</Badge>
      </CardHeader>
      <CardContent className="p-0">
        <ul className="divide-y divide-border border-t border-border bg-card">
          {data.ready.map((row) => (
            <li key={row.classId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <div className="min-w-0">
                  <p className="font-bold text-foreground">{row.className}</p>
                  <p className="text-xs text-muted-foreground">{row.pupilCount} pupil{row.pupilCount === 1 ? "" : "s"} · {row.subjectCount} subject{row.subjectCount === 1 ? "" : "s"} · {row.savedScores}/{row.expectedScores} scores saved{row.publishedPupils ? ` · ${row.publishedPupils}/${row.pupilCount} already posted` : ""}</p>
                </div>
              </div>
              <Button asChild size="sm" className="w-full shrink-0 sm:w-auto">
                <Link to="/report-cards" search={{ class: row.classId, session: data.session, term: data.term }}>Publish {row.className}<ArrowRight className="ml-1.5 h-4 w-4" /></Link>
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
