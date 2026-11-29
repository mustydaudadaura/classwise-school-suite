import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Download, Palette, Save } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { pagesToPdf, downloadBlob } from "@/lib/report-pdf";
import { DEFAULT_STAFF_DESIGN, DEFAULT_STUDENT_DESIGN, chunk, mirrorRows, newCardCode, parentPhoneFor, perSheet, resolveDesign, type IdDesign } from "@/lib/id-cards";
import { coloursFromLogo, verticalBarcode } from "@/lib/id-card-images";
import { ID_CARD_FONT_HREF, IdCardBack, IdCardFront, cardSize, type IdHolder, type IdLabels, type IdSchool } from "@/components/IdCardFace";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/id-cards")({
  head: () => ({
    meta: [
      { title: "Student & Staff ID Cards — Alegacy" },
      { name: "description", content: "Design and print school-branded student and staff ID cards with QR verification." },
      { property: "og:title", content: "Student & Staff ID Cards — Alegacy" },
      { property: "og:description", content: "Print school-branded ID cards with QR verification." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "stylesheet", href: ID_CARD_FONT_HREF }],
  }),
  component: IdCardsPage,
});

type Holder = IdHolder;
type School = IdSchool;

function IdCardsPage() {
  const { schoolId } = useAuth();
  if (!schoolId) return <p className="text-muted-foreground">Select a school first.</p>;
  return <IdCards key={schoolId} schoolId={schoolId} />;
}

function IdCards({ schoolId }: { schoolId: string }) {
  const qc = useQueryClient();
  const schoolQ = useQuery({
    queryKey: ["idcard-school", schoolId],
    queryFn: async () => {
      const { data, error } = await supabase.from("schools").select("id, name, logo_url, address, current_session, phone, motto, principal_signature_url").eq("id", schoolId).single();
      if (error) throw error;
      return data as School;
    },
  });
  const designQ = useQuery({
    queryKey: ["idcard-design", schoolId],
    queryFn: async () => (await supabase.from("id_card_settings").select("*").eq("school_id", schoolId).maybeSingle()).data,
  });
  const [studentDesign, setStudentDesign] = useState<IdDesign>(DEFAULT_STUDENT_DESIGN);
  const [staffDesign, setStaffDesign] = useState<IdDesign>(DEFAULT_STAFF_DESIGN);
  const logoUrl = schoolQ.data?.logo_url ?? null;
  useEffect(() => {
    setStudentDesign(resolveDesign(designQ.data?.student_design, DEFAULT_STUDENT_DESIGN));
    setStaffDesign(resolveDesign(designQ.data?.staff_design, DEFAULT_STAFF_DESIGN));
    // A school that has not saved its own card design starts with its logo's colours.
    if (!designQ.isSuccess || designQ.data || !logoUrl) return;
    let live = true;
    coloursFromLogo(logoUrl).then((c) => {
      if (!live || !c) return;
      setStudentDesign((d) => ({ ...d, ...c }));
      setStaffDesign((d) => ({ ...d, ...c }));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [designQ.data, designQ.isSuccess, logoUrl]);

  async function saveDesign() {
    const { data, error } = await supabase.from("id_card_settings").upsert({ school_id: schoolId, student_design: studentDesign as any, staff_design: staffDesign as any, updated_at: new Date().toISOString() }, { onConflict: "school_id" }).select("school_id").single();
    if (error || !data) return toast.error(error?.message ?? "Design was not saved");
    await qc.invalidateQueries({ queryKey: ["idcard-design", schoolId] });
    toast.success("ID card design saved");
  }

  const school = schoolQ.data;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Student &amp; Staff ID Cards</h1>
        <p className="text-sm text-muted-foreground">Print two-sided cards in your school logo colours, with an upright barcode and a QR code on the back that anyone can scan to check the card is genuine. Each sheet of fronts is followed by its sheet of backs for double-sided printing.</p>
      </div>
      {school && (
        <Tabs defaultValue="students">
          <TabsList><TabsTrigger value="students">Students</TabsTrigger><TabsTrigger value="staff">Staff</TabsTrigger><TabsTrigger value="design">Design</TabsTrigger></TabsList>
          <TabsContent value="students"><StudentCards school={school} design={studentDesign} /></TabsContent>
          <TabsContent value="staff"><StaffCards school={school} design={staffDesign} /></TabsContent>
          <TabsContent value="design">
            <div className="grid gap-6 lg:grid-cols-2">
              <DesignEditor label="Student card" design={studentDesign} onChange={setStudentDesign} school={school} />
              <DesignEditor label="Staff card" design={staffDesign} onChange={setStaffDesign} school={school} />
            </div>
            <Button className="mt-4" onClick={saveDesign}><Save className="mr-2 h-4 w-4" />Save designs</Button>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function DesignEditor({ label, design, onChange, school }: { label: string; design: IdDesign; onChange: (d: IdDesign) => void; school: School }) {
  const set = (k: keyof IdDesign, v: string) => onChange({ ...design, [k]: v } as IdDesign);
  const staff = label.startsWith("Staff");
  const sample: Holder = { id: "x", name: "Aisha Musa Bello", number: "ATQ/2022/0001", detail: staff ? "Teacher" : "JSS 1 Gold", extra: staff ? "Sciences" : school.current_session ?? "", photo: null, phone: "0803 000 0000" };
  const labels = staff ? STAFF_LABELS : STUDENT_LABELS;
  const [barcode, setBarcode] = useState("");
  useEffect(() => { verticalBarcode("SAMPLE2345AB").then(setBarcode).catch(() => undefined); }, []);
  async function matchLogo() {
    if (!school.logo_url) return toast.info("Upload the school logo in Settings first.");
    try {
      const c = await coloursFromLogo(school.logo_url);
      if (!c) return toast.info("The logo has no strong colour to use; pick colours yourself.");
      onChange({ ...design, ...c });
      toast.success("Colours taken from the school logo. Press Save designs to keep them.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "The logo could not be read"); }
  }
  return (
    <Card><CardHeader><CardTitle className="text-base">{label}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {(["primary", "accent", "text"] as const).map((k) => (
            <div key={k}><Label className="text-xs capitalize">{k === "primary" ? "Main colour" : k === "accent" ? "Accent" : "Text on main"}</Label><Input type="color" value={design[k]} onChange={(e) => set(k, e.target.value)} className="h-10 p-1" /></div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><Label className="text-xs">Card title</Label><Input value={design.title} maxLength={40} onChange={(e) => set("title", e.target.value)} /></div>
          <div><Label className="text-xs">Layout</Label>
            <Select value={design.layout} onValueChange={(v) => set("layout", v)}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="horizontal">Landscape (10 per A4)</SelectItem><SelectItem value="vertical">Portrait (9 per A4)</SelectItem></SelectContent></Select>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={matchLogo}><Palette className="mr-2 h-4 w-4" />Match logo colours</Button>
        <div className="flex flex-wrap gap-4 overflow-x-auto">
          <div><p className="mb-1 text-xs text-muted-foreground">Front</p><IdCardFront school={school} design={design} holder={sample} labels={labels} /></div>
          <div><p className="mb-1 text-xs text-muted-foreground">Back</p><IdCardBack school={school} design={design} holder={sample} labels={labels} qr="" barcode={barcode} /></div>
        </div>
      </CardContent>
    </Card>
  );
}

const STUDENT_LABELS: IdLabels = { number: "Adm. No", detail: "Class", extra: "Session", phone: "Parent Tel" };
const STAFF_LABELS: IdLabels = { number: "Staff No", detail: "Position", extra: "Department" };

function Sheet({ children, vertical }: { children: React.ReactNode; vertical: boolean }) {
  return <div style={{ width: 794, height: 1123, padding: vertical ? "40px 38px" : "40px 50px", display: "grid", gridTemplateColumns: vertical ? "repeat(3, 204px)" : "repeat(2, 324px)", gap: vertical ? "22px 40px" : "14px 46px", justifyContent: "center", alignContent: "start", background: "#fff" }}>{children}</div>;
}

function useCodes(schoolId: string, kind: "student" | "staff") {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["id-codes", schoolId, kind],
    queryFn: async () => {
      const { data, error } = await supabase.from("id_cards").select("holder_id, code, issued_at").eq("school_id", schoolId).eq("kind", kind);
      if (error) throw error;
      return new Map((data ?? []).map((r) => [r.holder_id, r]));
    },
  });
  async function ensure(holderIds: string[], session: string | null) {
    const existing = q.data ?? new Map();
    const missing = holderIds.filter((id) => !existing.has(id));
    if (missing.length) {
      const rows = missing.map((holder_id) => ({ school_id: schoolId, kind, holder_id, code: newCardCode(), session }));
      const { data, error } = await supabase.from("id_cards").insert(rows).select("holder_id");
      if (error) throw new Error(error.message);
      if ((data ?? []).length !== rows.length) throw new Error("Some ID card numbers were not saved");
    }
    if (holderIds.length - missing.length > 0) {
      await supabase.from("id_cards").update({ issued_at: new Date().toISOString(), session }).eq("school_id", schoolId).eq("kind", kind).in("holder_id", holderIds.filter((id) => existing.has(id)));
    }
    const { data, error: readErr } = await supabase.from("id_cards").select("holder_id, code").eq("school_id", schoolId).eq("kind", kind).in("holder_id", holderIds);
    if (readErr) throw new Error(readErr.message);
    if ((data ?? []).length !== holderIds.length) throw new Error("Some ID card numbers are missing; please try again");
    await qc.invalidateQueries({ queryKey: ["id-codes", schoolId, kind] });
    return new Map((data ?? []).map((r) => [r.holder_id, r.code]));
  }
  /** Gives the holder a new random code; the old card's QR stops working. */
  async function replace(holderId: string) {
    const { data, error } = await supabase.from("id_cards").update({ code: newCardCode(), revoked: false, issued_at: new Date().toISOString() }).eq("school_id", schoolId).eq("kind", kind).eq("holder_id", holderId).select("holder_id");
    if (error) throw new Error(error.message);
    await qc.invalidateQueries({ queryKey: ["id-codes", schoolId, kind] });
    return (data ?? []).length > 0;
  }
  return { codes: q.data, ensure, replace };
}

function HolderPicker({ holders, picked, setPicked, onReplace }: { holders: Holder[]; picked: Set<string>; setPicked: (s: Set<string>) => void; onReplace?: (h: Holder) => void }) {
  return (
    <div className="max-h-96 divide-y overflow-y-auto rounded border">
      <label className="flex items-center gap-3 bg-muted/40 px-3 py-2 text-xs font-medium"><Checkbox checked={holders.length > 0 && holders.every((h) => picked.has(h.id))} onCheckedChange={(v) => setPicked(v ? new Set(holders.map((h) => h.id)) : new Set())} />Select all ({holders.length})</label>
      {holders.map((h) => (
        <label key={h.id} className="flex items-center gap-3 px-3 py-2 text-sm">
          <Checkbox checked={picked.has(h.id)} onCheckedChange={() => { const n = new Set(picked); n.has(h.id) ? n.delete(h.id) : n.add(h.id); setPicked(n); }} />
          <span className="flex-1">{h.name} <span className="text-muted-foreground">· {h.number || "no number"}</span></span>
          <span className="text-xs text-muted-foreground">{h.detail}</span>
          {!h.photo && <span className="text-xs text-amber-700 dark:text-amber-400">no photo</span>}
          {h.phone === "" && <span className="text-xs text-amber-700 dark:text-amber-400">no parent phone</span>}
          {onReplace && <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={(e) => { e.preventDefault(); onReplace(h); }}>Replace QR</Button>}
        </label>
      ))}
    </div>
  );
}

async function printCards(school: School, design: IdDesign, holders: Holder[], codes: Map<string, string>, labels: IdLabels, file: string, onProgress: (s: string | null) => void) {
  const made = await Promise.all(holders.map(async (h) => {
    const code = codes.get(h.id) ?? "";
    return { h, qr: await QRCode.toDataURL(`${window.location.origin}/verify-id/${code}`, { width: 180, margin: 1 }), barcode: await verticalBarcode(code) };
  }));
  // The PDF is drawn from the page, so the card typeface must be loaded first.
  await Promise.all(["400 12px Amiri", "700 12px Amiri", "italic 400 12px Amiri"].map((f) => document.fonts.load(f))).catch(() => undefined);
  const vertical = design.layout === "vertical";
  const size = cardSize(design.layout);
  // Fronts sheet, then its backs sheet (mirrored), so the PDF can be printed on both sides.
  const pages = chunk(made, perSheet(design.layout)).flatMap((group, i) => [
    <Sheet key={`f${i}`} vertical={vertical}>{group.map(({ h }) => <IdCardFront key={h.id} school={school} design={design} holder={h} labels={labels} />)}</Sheet>,
    <Sheet key={`b${i}`} vertical={vertical}>{mirrorRows(group, vertical ? 3 : 2).map((c, n) => c
      ? <IdCardBack key={c.h.id} school={school} design={design} holder={c.h} labels={labels} qr={c.qr} barcode={c.barcode} />
      : <div key={`gap${n}`} style={size} />)}</Sheet>,
  ]);
  const blob = await pagesToPdf(pages, (d, t) => onProgress(`Making sheet ${d} of ${t}…`));
  downloadBlob(blob, file);
}

function StudentCards({ school, design }: { school: School; design: IdDesign }) {
  const [classId, setClassId] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<string | null>(null);
  const { ensure, replace, codes } = useCodes(school.id, "student");
  const classesQ = useQuery({
    queryKey: ["idcard-classes", school.id],
    queryFn: async () => (await supabase.from("classes").select("id, name, arm").eq("school_id", school.id).eq("active", true).order("name")).data ?? [],
  });
  const studentsQ = useQuery({
    queryKey: ["idcard-students", school.id, classId],
    enabled: !!classId,
    queryFn: async () => {
      const { data, error } = await supabase.from("students").select("id, first_name, middle_name, last_name, admission_no, photo_url, class_id").eq("school_id", school.id).eq("class_id", classId).eq("active", true).order("first_name");
      if (error) throw error;
      const rows = data ?? [];
      const links: { student_id: string; is_primary: boolean | null; phone: string | null }[] = [];
      for (const ids of chunk(rows.map((r) => r.id), 80)) {
        const { data: lk, error: lkErr } = await supabase.from("student_parents").select("student_id, is_primary, parents(phone)").in("student_id", ids);
        if (lkErr) throw lkErr;
        for (const l of lk ?? []) links.push({ student_id: l.student_id, is_primary: l.is_primary, phone: l.parents?.phone ?? null });
      }
      return rows.map((r) => ({ ...r, parent_phone: parentPhoneFor(links.filter((l) => l.student_id === r.id)) }));
    },
  });
  const klass = (classesQ.data ?? []).find((c) => c.id === classId);
  const holders: Holder[] = useMemo(() => (studentsQ.data ?? []).map((s) => ({
    id: s.id, name: [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" "), number: s.admission_no,
    detail: [klass?.name, klass?.arm].filter(Boolean).join(" "), extra: school.current_session ?? "", photo: s.photo_url, phone: s.parent_phone,
  })), [studentsQ.data, klass, school.current_session]);
  useEffect(() => setPicked(new Set(holders.map((h) => h.id))), [holders]);
  const chosen = holders.filter((h) => picked.has(h.id));
  return (
    <Card><CardHeader><CardTitle className="text-base">Student ID cards</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <Select value={classId} onValueChange={setClassId}><SelectTrigger className="sm:w-64" aria-label="Class"><SelectValue placeholder="Choose class" /></SelectTrigger>
            <SelectContent>{(classesQ.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{[c.name, c.arm].filter(Boolean).join(" ")}</SelectItem>)}</SelectContent></Select>
          <Button disabled={!chosen.length || !!progress} onClick={async () => {
            try {
              setProgress("Preparing…");
              const codes = await ensure(chosen.map((h) => h.id), school.current_session);
              await printCards(school, design, chosen, codes, STUDENT_LABELS, `student_id_cards_${(klass?.name ?? "class").replace(/\s+/g, "_")}.pdf`, setProgress);
              toast.success(`${chosen.length} ID card(s) ready to print`);
            } catch (e) { toast.error(e instanceof Error ? e.message : "Could not make cards"); } finally { setProgress(null); }
          }}><Download className="mr-2 h-4 w-4" />{progress ?? `Download ${chosen.length} card(s) PDF`}</Button>
        </div>
        {studentsQ.error && <p className="text-sm text-destructive">{(studentsQ.error as Error).message}</p>}
        {classId && <p className="text-xs text-muted-foreground">The QR code on each student card also marks attendance when scanned. If a card is lost, press <strong>Replace QR</strong>: the old card stops working and you print a new one.</p>}
        {classId && <HolderPicker holders={holders} picked={picked} setPicked={setPicked} onReplace={async (h) => {
          if (!codes?.has(h.id)) return toast.info(`${h.name} has no card yet; download a card first.`);
          if (!window.confirm(`Replace ${h.name}'s QR code? Their current card will stop working and must be reprinted.`)) return;
          try { (await replace(h.id)) ? toast.success(`New QR code made for ${h.name}. Print a new card.`) : toast.error("The QR code was not replaced"); }
          catch (e) { toast.error(e instanceof Error ? e.message : "Could not replace the QR code"); }
        }} />}
      </CardContent>
    </Card>
  );
}

const ROLE_NAMES: Record<string, string> = { super_admin: "Super Administrator", school_admin: "School Administrator", teacher: "Teacher", accountant: "Accountant" };

function StaffCards({ school, design }: { school: School; design: IdDesign }) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<string | null>(null);
  const { ensure } = useCodes(school.id, "staff");
  const staffQ = useQuery({
    queryKey: ["idcard-staff", school.id],
    queryFn: async () => {
      const { data: sp, error } = await supabase.from("staff_profiles").select("user_id, staff_no, department, category, photo_url, position, signature_url").eq("school_id", school.id).eq("active", true);
      if (error) throw error;
      const ids = (sp ?? []).map((s) => s.user_id);
      if (!ids.length) return [] as Holder[];
      const [{ data: profiles }, { data: roles }] = await Promise.all([
        supabase.from("profiles").select("user_id, full_name, avatar_url").in("user_id", ids),
        supabase.from("user_roles").select("user_id, role").eq("school_id", school.id).eq("active", true).in("user_id", ids),
      ]);
      const pm = new Map((profiles ?? []).map((p) => [p.user_id, p]));
      return (sp ?? []).map((s) => {
        const r = (roles ?? []).filter((x) => x.user_id === s.user_id).map((x) => x.role);
        const designation = s.position || (r.includes("school_admin") ? ROLE_NAMES.school_admin : r.includes("accountant") ? ROLE_NAMES.accountant : r.includes("teacher") ? ROLE_NAMES.teacher : s.category || "Staff");
        return { id: s.user_id, name: pm.get(s.user_id)?.full_name || "Staff member", number: s.staff_no ?? "", detail: designation, extra: s.department ?? "", photo: s.photo_url || pm.get(s.user_id)?.avatar_url || null, signature: s.signature_url };
      }).sort((a, b) => a.name.localeCompare(b.name));
    },
  });
  const holders = staffQ.data ?? [];
  useEffect(() => setPicked(new Set(holders.map((h) => h.id))), [holders]);
  const chosen = holders.filter((h) => picked.has(h.id));
  return (
    <Card><CardHeader><CardTitle className="text-base">Staff ID cards</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <Button disabled={!chosen.length || !!progress} onClick={async () => {
          try {
            setProgress("Preparing…");
            const codes = await ensure(chosen.map((h) => h.id), school.current_session);
            await printCards(school, design, chosen, codes, STAFF_LABELS, "staff_id_cards.pdf", setProgress);
            toast.success(`${chosen.length} staff ID card(s) ready to print`);
          } catch (e) { toast.error(e instanceof Error ? e.message : "Could not make cards"); } finally { setProgress(null); }
        }}><Download className="mr-2 h-4 w-4" />{progress ?? `Download ${chosen.length} card(s) PDF`}</Button>
        {staffQ.error ? <p className="text-sm text-destructive">{(staffQ.error as Error).message}</p> : staffQ.isLoading ? <p className="text-sm text-muted-foreground">Loading staff…</p> : !holders.length ? <p className="text-sm text-muted-foreground">No active staff records yet. Add staff in the Staff Attendance Portal.</p> : <HolderPicker holders={holders} picked={picked} setPicked={setPicked} />}
      </CardContent>
    </Card>
  );
}
