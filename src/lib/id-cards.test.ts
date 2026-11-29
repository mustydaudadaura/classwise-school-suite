import { describe, expect, it } from "vitest";
import { chunk, coloursFromLogoPixels, mirrorRows, newCardCode, parentPhoneFor, perSheet, resolveDesign, shade, DEFAULT_STUDENT_DESIGN } from "./id-cards";

describe("id cards", () => {
  it("makes unique 12-character codes", () => {
    const codes = new Set(Array.from({ length: 300 }, newCardCode));
    expect(codes.size).toBe(300);
    for (const c of codes) expect(c).toMatch(/^[A-Z0-9]{12}$/);
  });
  it("fits 10 landscape or 9 portrait cards on an A4 sheet", () => {
    expect(perSheet("horizontal")).toBe(10);
    expect(perSheet("vertical")).toBe(9);
    expect(chunk([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 10).map((p) => p.length)).toEqual([10, 1]);
  });
  it("ignores invalid colours", () => {
    expect(resolveDesign({ primary: "red" }, DEFAULT_STUDENT_DESIGN).primary).toBe(DEFAULT_STUDENT_DESIGN.primary);
    expect(resolveDesign({ primary: "#123456" }, DEFAULT_STUDENT_DESIGN).primary).toBe("#123456");
  });
  it("takes the main and accent colours from the logo, ignoring white and transparent areas", () => {
    const px = (r: number, g: number, b: number, a: number, n: number) => Array.from({ length: n }, () => [r, g, b, a]).flat();
    const c = coloursFromLogoPixels([...px(255, 255, 255, 255, 50), ...px(11, 42, 92, 255, 30), ...px(240, 180, 20, 255, 10), ...px(255, 0, 0, 0, 40)]);
    expect(c).toEqual({ primary: "#0b2a5c", accent: "#f0b414", text: "#ffffff" });
    expect(coloursFromLogoPixels(px(255, 255, 255, 255, 20))).toBeNull();
  });
  it("mirrors back-sheet rows so backs match fronts on double-sided printing", () => {
    expect(mirrorRows(["a", "b", "c"], 2)).toEqual(["b", "a", null, "c"]);
    expect(shade("#808080", -1)).toBe("#000000");
  });
  it("prints the primary parent's phone, else any linked parent's", () => {
    expect(parentPhoneFor([{ phone: "0801", is_primary: false }, { phone: "0802", is_primary: true }])).toBe("0802");
    expect(parentPhoneFor([{ phone: " ", is_primary: true }, { phone: "0803" }])).toBe("0803");
    expect(parentPhoneFor([])).toBe("");
  });
});
