import { describe, expect, it } from "vitest";
import { STAGE_CLIPS, STAGE_CSS } from "@/features/supplier-portal/stage-css";

// The chapters after the first screen (owner 2026-12-08, «Stratum»): its styles stay inside the stage, so they can't
// leak into the rest of the portal (the old status pill `.vxpp .st` clipped the stage into a pill once).
describe("supplier portal chapters stage", () => {
  const rules = STAGE_CSS.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}")
    .map((r) => r.split("{").slice(-2, -1)[0]?.trim() ?? "")
    .filter((sel) => sel && !sel.startsWith("@") && !/^(from|to|\d+%)$/.test(sel));
  it("every rule is scoped under .vxst", () => {
    expect(rules.length).toBeGreaterThan(50);
    const loose = rules.flatMap((sel) => sel.split(",")).filter((s) => !s.includes(".vxst"));
    expect(loose).toEqual([]);
  });
  it("never uses the portal's own `.st` class", () => {
    expect(/\.st(?![-\w])/.test(STAGE_CSS)).toBe(false);
  });
  it("one https clip per chapter background", () => {
    expect(Object.values(STAGE_CLIPS).every((u) => u.startsWith("https://") && u.endsWith(".mp4"))).toBe(true);
  });
});
