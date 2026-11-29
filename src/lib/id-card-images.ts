/** Browser-only image helpers for ID cards (call from effects or event handlers). */
import { coloursFromLogoPixels } from "./id-cards";

/** Code 128 barcode of the card code, turned to stand upright, as a PNG data URL. */
export async function verticalBarcode(code: string): Promise<string> {
  const { default: JsBarcode } = await import("jsbarcode");
  const flat = document.createElement("canvas");
  JsBarcode(flat, code, { format: "CODE128", width: 3, height: 70, margin: 6, displayValue: true, fontSize: 20, textMargin: 2, background: "#ffffff", lineColor: "#000000" });
  const up = document.createElement("canvas");
  up.width = flat.height;
  up.height = flat.width;
  const ctx = up.getContext("2d");
  if (!ctx) throw new Error("Could not draw the barcode");
  ctx.translate(0, up.height);
  ctx.rotate(-Math.PI / 2);
  ctx.drawImage(flat, 0, 0);
  return up.toDataURL("image/png");
}

/** Reads the uploaded logo and returns card colours taken from it, or null when it cannot be read. */
export async function coloursFromLogo(url: string) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error("The logo could not be loaded")); img.src = url; });
  const canvas = document.createElement("canvas");
  canvas.width = 64; canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, 64, 64);
  return coloursFromLogoPixels(ctx.getImageData(0, 0, 64, 64).data);
}
