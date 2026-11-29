import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, CameraOff, CheckCircle2, CircleAlert, Info } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { schoolToday } from "@/hooks/useDepartmentHub";
import { cardCodeFromScan } from "@/lib/attendance-register";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/_authenticated/attendance-scan")({
  head: () => ({
    meta: [
      { title: "Scan ID Cards for Attendance — Alegacy" },
      { name: "description", content: "Mark pupils present by scanning the QR code on their student ID card." },
      { property: "og:title", content: "Scan ID Cards for Attendance — Alegacy" },
      { property: "og:description", content: "Mark pupils present by scanning their ID card QR code." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ScanPage,
});

type Outcome = { key: number; tone: "ok" | "info" | "bad"; text: string; detail?: string };
type ScanResult = { result: "marked" | "already" | "unknown" | "revoked" | "inactive"; name?: string; class_name?: string; admission_no?: string; status?: string };

function describe(r: ScanResult): Omit<Outcome, "key"> {
  const who = [r.class_name, r.admission_no].filter(Boolean).join(" · ");
  switch (r.result) {
    case "marked": return { tone: "ok", text: `${r.name} marked present`, ...(who ? { detail: who } : {}) };
    case "already": return { tone: "info", text: `${r.name} is already marked ${r.status ?? ""} today`, ...(who ? { detail: who } : {}) };
    case "revoked": return { tone: "bad", text: "This ID card has been replaced and no longer works" };
    case "inactive": return { tone: "bad", text: `${r.name ?? "This pupil"} is not an active pupil` };
    default: return { tone: "bad", text: "This QR code is not a student ID card from this school" };
  }
}

function ScanPage() {
  const qc = useQueryClient();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [log, setLog] = useState<Outcome[]>([]);
  const busy = useRef(false);
  const recent = useRef(new Map<string, number>());
  const counter = useRef(0);

  async function submit(raw: string) {
    const code = cardCodeFromScan(raw);
    const push = (o: Omit<Outcome, "key">) => setLog((l) => [{ key: ++counter.current, ...o }, ...l].slice(0, 30));
    if (!code) return push({ tone: "bad", text: "That is not a student ID card QR code" });
    const last = recent.current.get(code);
    if (last && Date.now() - last < 4000) return;
    recent.current.set(code, Date.now());
    if (busy.current) return;
    busy.current = true;
    try {
      const { data, error } = await supabase.rpc("scan_student_attendance", { _code: code, _date: schoolToday() });
      if (error) throw new Error(error.message);
      const r = data as unknown as ScanResult;
      push(describe(r));
      if (r.result === "marked") {
        navigator.vibrate?.(80);
        void qc.invalidateQueries({ queryKey: ["department-hub"] });
        void qc.invalidateQueries({ queryKey: ["attendance-register"] });
        void qc.invalidateQueries({ queryKey: ["att-existing"] });
      }
    } catch (e) {
      push({ tone: "bad", text: e instanceof Error ? e.message : "Could not mark attendance" });
    } finally {
      busy.current = false;
    }
  }

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let frame = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    (async () => {
      try {
        const { default: jsQR } = await import("jsqr");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const video = videoRef.current;
        if (!video || !ctx) return;
        video.srcObject = stream;
        await video.play();
        let lastScan = 0;
        const tick = (t: number) => {
          if (stopped) return;
          if (t - lastScan > 250 && video.readyState >= 2 && video.videoWidth) {
            lastScan = t;
            const w = Math.min(640, video.videoWidth);
            const h = Math.round((video.videoHeight / video.videoWidth) * w);
            canvas.width = w; canvas.height = h;
            ctx.drawImage(video, 0, 0, w, h);
            const found = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
            if (found?.data) void submit(found.data);
          }
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        setCamError(null);
      } catch (e) {
        setCamError(e instanceof Error && e.name === "NotAllowedError" ? "Camera permission was refused. Allow the camera in your browser settings, or type the card code below." : "The camera could not start on this device. Type the card code below instead.");
        setOn(false);
      }
    })();
    return () => { stopped = true; cancelAnimationFrame(frame); stream?.getTracks().forEach((t) => t.stop()); };
  }, [on]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Scan ID Cards for Attendance</h1>
        <p className="text-sm text-muted-foreground">Point the camera at the QR code on a pupil's ID card to mark them present for today ({schoolToday()}). A pupil already marked today is not changed; correct the status in the <Link to="/attendance" className="font-medium text-primary underline">class register</Link>.</p>
      </div>

      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-muted">
            <video ref={videoRef} className={on ? "h-full w-full object-cover" : "hidden"} playsInline muted />
            {!on && <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground"><Camera className="h-8 w-8" />Camera is off</div>}
            {on && <div className="pointer-events-none absolute inset-[18%] rounded-xl border-4 border-primary/80" />}
          </div>
          <Button className="w-full" variant={on ? "outline" : "default"} onClick={() => setOn((v) => !v)}>
            {on ? <><CameraOff className="mr-2 h-4 w-4" />Stop camera</> : <><Camera className="mr-2 h-4 w-4" />Start scanning</>}
          </Button>
          {camError && <p className="text-sm text-destructive">{camError}</p>}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); recent.current.clear(); void submit(manual); setManual(""); }}>
            <div className="flex-1"><Label htmlFor="scan-code" className="sr-only">Card code</Label><Input id="scan-code" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Or type the 12-character card code" autoComplete="off" /></div>
            <Button type="submit" variant="secondary" disabled={!manual.trim()}>Mark</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Scanned this session</CardTitle></CardHeader>
        <CardContent className="p-0">
          {!log.length ? <p className="p-4 text-sm text-muted-foreground">No cards scanned yet.</p> : (
            <ul className="divide-y">
              {log.map((o) => {
                const Icon = o.tone === "ok" ? CheckCircle2 : o.tone === "info" ? Info : CircleAlert;
                return (
                  <li key={o.key} className="flex items-start gap-3 px-4 py-3">
                    <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${o.tone === "ok" ? "text-primary" : o.tone === "bad" ? "text-destructive" : "text-muted-foreground"}`} />
                    <div className="min-w-0"><p className="text-sm font-medium">{o.text}</p>{o.detail && <p className="text-xs text-muted-foreground">{o.detail}</p>}</div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
