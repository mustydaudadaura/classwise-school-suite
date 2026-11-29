import type { CSSProperties, ReactNode } from "react";
import { shade, type IdDesign } from "@/lib/id-cards";

export type IdHolder = { id: string; name: string; number: string; detail: string; extra: string; photo: string | null; signature?: string | null; phone?: string };
export type IdSchool = { id: string; name: string; logo_url: string | null; address: string | null; current_session: string | null; phone: string | null; motto: string | null; principal_signature_url: string | null };
export type IdLabels = { number: string; detail: string; extra: string; phone?: string };

/** Amiri typeface for every card; the page that shows cards loads it from ID_CARD_FONT_HREF. */
export const ID_CARD_FONT = "'Amiri', 'Noto Naskh Arabic', Georgia, serif";
export const ID_CARD_FONT_HREF = "https://fonts.googleapis.com/css2?family=Amiri:ital,wght@0,400;0,700;1,400&display=swap";

/** Card size in CSS pixels (CR80 proportions). */
export function cardSize(layout: IdDesign["layout"]) {
  return layout === "vertical" ? { width: 204, height: 324 } : { width: 324, height: 204 };
}

// ID cards print in the school's own logo colours, so colours are applied as inline values.
function frameStyle(design: IdDesign): CSSProperties {
  return { ...cardSize(design.layout), borderRadius: 12, overflow: "hidden", border: `1.5px solid ${design.primary}`, background: "#ffffff", color: "#111827", fontFamily: ID_CARD_FONT, display: "flex", flexDirection: "column", position: "relative", boxSizing: "border-box" };
}

function Watermark({ src, size }: { src: string | null; size: string }) {
  if (!src) return null;
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
      <img src={src} alt="" crossOrigin="anonymous" style={{ width: size, maxHeight: "70%", objectFit: "contain", opacity: 0.09 }} />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", gap: 4, lineHeight: 1.35, justifyContent: "inherit" }}>
      <span style={{ color: "#6b7280", flexShrink: 0 }}>{label}:</span>
      <strong style={{ minWidth: 0, overflowWrap: "anywhere" }}>{value || "—"}</strong>
    </div>
  );
}

export function IdCardFront({ school, design, holder, labels }: { school: IdSchool; design: IdDesign; holder: IdHolder; labels: IdLabels }) {
  const vertical = design.layout === "vertical";
  const band = `linear-gradient(135deg, ${design.primary} 0%, ${shade(design.primary, -0.35)} 100%)`;
  const rows: [string, string][] = [[labels.number, holder.number], [labels.detail, holder.detail], [labels.extra, holder.extra]];
  if (labels.phone) rows.push([labels.phone, holder.phone ?? ""]);
  const logo = school.logo_url && (
    <div style={{ width: vertical ? 38 : 34, height: vertical ? 38 : 34, borderRadius: "50%", background: "#ffffff", border: `2px solid ${design.accent}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden" }}>
      <img src={school.logo_url} alt="" crossOrigin="anonymous" style={{ width: "82%", height: "82%", objectFit: "contain" }} />
    </div>
  );
  return (
    <div style={frameStyle(design)}>
      <Watermark src={school.logo_url} size={vertical ? "78%" : "46%"} />
      <div style={{ background: band, color: design.text, padding: vertical ? "8px 8px 6px" : "6px 9px", display: "flex", flexDirection: vertical ? "column" : "row", alignItems: "center", gap: vertical ? 4 : 7, textAlign: vertical ? "center" : "left", position: "relative" }}>
        {logo}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 800, fontSize: 13.1, lineHeight: 1.12, letterSpacing: 0.3, textTransform: "uppercase" }}>{school.name}</div>
          {school.motto && <div style={{ fontSize: 8.8, fontStyle: "italic", opacity: 0.92, lineHeight: 1.25 }}>{school.motto}</div>}
          {school.address && <div style={{ fontSize: 8.5, opacity: 0.88, lineHeight: 1.25 }}>{school.address}</div>}
        </div>
      </div>
      <div style={{ height: 3, background: design.accent }} />
      <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px 3px", position: "relative" }}>
        <div style={{ flex: 1, height: 1, background: design.accent }} />
        <div style={{ fontSize: 9.4, fontWeight: 800, letterSpacing: 1.6, color: design.primary }}>{design.title}</div>
        <div style={{ flex: 1, height: 1, background: design.accent }} />
      </div>
      <div style={{ display: "flex", flexDirection: vertical ? "column" : "row", alignItems: vertical ? "center" : "flex-start", gap: vertical ? 6 : 9, padding: "2px 10px 0", flex: 1, minHeight: 0, position: "relative" }}>
        <div style={{ width: vertical ? 74 : 72, height: vertical ? 88 : 88, border: `2px solid ${design.accent}`, borderRadius: 6, overflow: "hidden", background: "#f3f4f6", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11.2, color: "#6b7280", boxShadow: `0 0 0 2px #ffffff, 0 0 0 3px ${design.primary}` }}>
          {holder.photo ? <img src={holder.photo} alt="" crossOrigin="anonymous" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : "Photo"}
        </div>
        <div style={{ flex: 1, minWidth: 0, fontSize: 10.8, textAlign: vertical ? "center" : "left", justifyContent: vertical ? "center" : "flex-start", width: vertical ? "100%" : undefined }}>
          <div style={{ fontWeight: 800, fontSize: 14.4, color: design.primary, lineHeight: 1.15, marginBottom: 3, textTransform: "uppercase" }}>{holder.name}</div>
          {rows.map(([l, v]) => <Row key={l} label={l} value={v} />)}
          {holder.signature && (
            <div style={{ marginTop: 3 }}>
              <img src={holder.signature} alt="" crossOrigin="anonymous" style={{ height: 18, maxWidth: 90, objectFit: "contain", display: vertical ? "inline-block" : "block" }} />
              <div style={{ fontSize: 8.1, color: "#6b7280", borderTop: "1px solid #9ca3af", width: 90, margin: vertical ? "0 auto" : undefined }}>Holder's signature</div>
            </div>
          )}
        </div>
      </div>
      <div style={{ background: band, color: design.text, fontSize: 8.5, padding: "3px 10px", display: "flex", justifyContent: "space-between", gap: 6, borderTop: `2px solid ${design.accent}`, position: "relative" }}>
        <span>{school.current_session ? `Session ${school.current_session}` : "\u00a0"}</span>
        <span>{school.phone ?? ""}</span>
      </div>
    </div>
  );
}

export function IdCardBack({ school, design, holder, labels, qr, barcode }: { school: IdSchool; design: IdDesign; holder: IdHolder; labels: IdLabels; qr: string; barcode: string }) {
  const vertical = design.layout === "vertical";
  const band = `linear-gradient(135deg, ${design.primary} 0%, ${shade(design.primary, -0.35)} 100%)`;
  const small: CSSProperties = { fontSize: 8.8, lineHeight: 1.35, color: "#374151" };
  const emergency: ReactNode = labels.phone ? (
    <div style={{ border: `1px solid ${design.accent}`, borderLeft: `3px solid ${design.primary}`, borderRadius: 4, padding: "3px 5px", background: "rgba(255,255,255,0.75)" }}>
      <div style={{ fontSize: 8.1, color: "#6b7280", textTransform: "uppercase", letterSpacing: 0.6 }}>Parent / guardian phone</div>
      <div style={{ fontSize: 12.5, fontWeight: 800, color: design.primary }}>{holder.phone || "—"}</div>
    </div>
  ) : null;
  return (
    <div style={frameStyle(design)}>
      <Watermark src={school.logo_url} size={vertical ? "80%" : "50%"} />
      <div style={{ background: band, color: design.text, fontSize: 9.4, fontWeight: 800, letterSpacing: 1.4, textAlign: "center", padding: "4px 8px", borderBottom: `3px solid ${design.accent}`, position: "relative", textTransform: "uppercase" }}>{school.name}</div>
      <div style={{ display: "flex", flex: 1, minHeight: 0, position: "relative" }}>
        <div style={{ flex: 1, minWidth: 0, padding: "7px 8px 5px 10px", display: "flex", flexDirection: "column", gap: 5 }}>
          <div style={small}>
            This card is the property of <strong>{school.name}</strong> and must be shown on request. If found, please return it to the school{school.address ? `: ${school.address}` : ""}{school.phone ? `. Tel: ${school.phone}` : "."}
          </div>
          {emergency}
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 6, marginTop: "auto", flexDirection: vertical ? "column" : "row" }}>
            <div style={{ alignSelf: vertical ? "stretch" : undefined }}>
              <div style={{ height: 20 }}>{school.principal_signature_url && <img src={school.principal_signature_url} alt="" crossOrigin="anonymous" style={{ height: 20, maxWidth: 90, objectFit: "contain" }} />}</div>
              <div style={{ fontSize: 8.1, color: "#6b7280", borderTop: "1px solid #9ca3af", width: 92, paddingTop: 1 }}>Authorised signature</div>
            </div>
            {qr && (
              <div style={{ textAlign: "center", alignSelf: vertical ? "center" : undefined }}>
                <img src={qr} alt="" style={{ width: vertical ? 64 : 52, height: vertical ? 64 : 52, display: "block" }} />
                <div style={{ fontSize: 7.5, color: "#6b7280" }}>Scan to verify</div>
              </div>
            )}
          </div>
        </div>
        <div style={{ width: vertical ? 50 : 46, flexShrink: 0, borderLeft: `1px dashed ${design.accent}`, background: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", padding: "5px 0" }}>
          {barcode && <img src={barcode} alt="" style={{ height: "100%", maxWidth: "88%", objectFit: "contain" }} />}
        </div>
      </div>
      <div style={{ height: 6, background: design.accent }} />
    </div>
  );
}
