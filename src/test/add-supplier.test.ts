import { describe, expect, it } from "vitest";
import {
  dataProblem,
  emptyDraft,
  reviewLines,
  serviceFor,
  splitList,
  termsChosen,
} from "@/features/add-supplier/model";
import {
  SUP_PRESETS,
  scheduleProblem,
  scheduleText,
  termsInput,
  termsProblem,
  toTermsForm,
} from "@/features/payments/model";

const draft = (p: Partial<ReturnType<typeof emptyDraft>> = {}) => ({ ...emptyDraft(), ...p });

describe("add supplier — data step", () => {
  it("asks for the hotel's tax number, registration and documents", () => {
    expect(dataProblem("hotel", draft(), 0, 3)).toBe("اكتب اسم الفندق");
    expect(dataProblem("hotel", draft({ name: "سونستا" }), 0, 3)).toMatch("الرقم الضريبي");
    expect(dataProblem("hotel", draft({ name: "سونستا", tax_id: "1" }), 0, 3)).toMatch("السجل");
    expect(dataProblem("hotel", draft({ name: "سونستا", tax_id: "1", cr: "2" }), 2, 3)).toMatch(
      "مستندات",
    );
    expect(dataProblem("hotel", draft({ name: "سونستا", tax_id: "1", cr: "2" }), 3, 3)).toBeNull();
  });
  it("needs a phone for a service company, a route for transport, countries for visas", () => {
    expect(dataProblem("other", draft({ name: "رحلات النيل" }), 0, 3)).toMatch("تليفون");
    const ok = { name: "X", phone: "01001234567" };
    expect(dataProblem("other", draft(ok), 0, 3)).toBeNull();
    expect(dataProblem("transport", draft({ ...ok, from: "القاهرة" }), 0, 3)).toMatch("خط السير");
    expect(dataProblem("transport", draft({ ...ok, from: "القاهرة", to: "دهب" }), 0, 3)).toBeNull();
    expect(dataProblem("visa", draft(ok), 0, 3)).toMatch("دولة");
    expect(dataProblem("visa", draft({ ...ok, countries: "السعودية" }), 0, 3)).toBeNull();
    expect(dataProblem("other", draft({ ...ok, email: "bad" }), 0, 3)).toMatch("البريد");
  });
  it("builds the first service from the form", () => {
    expect(splitList("السعودية، تركيا ,الإمارات")).toEqual(["السعودية", "تركيا", "الإمارات"]);
    const v = serviceFor("visa", draft({ countries: "السعودية، تركيا", from: "x" }));
    expect(v).toMatchObject({ kind: "visa", countries: ["السعودية", "تركيا"], route_from: "" });
    const t = serviceFor("transport", draft({ from: " القاهرة ", to: "دهب" }));
    expect(t).toMatchObject({ kind: "transport", route_from: "القاهرة", route_to: "دهب" });
  });
});

describe("add supplier — payment step", () => {
  it("offers the common hotel schedules, all valid", () => {
    for (const p of SUP_PRESETS) expect(scheduleProblem(p.rules)).toBeNull();
    expect(scheduleText(SUP_PRESETS[0]!.rules)).toBe("20% عند التأكيد · الباقي قبل الوصول بيوم");
    const labels = SUP_PRESETS.map((p) => p.label);
    expect(labels).toContain("كامل يوم التسكين");
    expect(labels).toContain("كامل بعد التسكين بيوم");
  });
  it("leaves untouched terms unsaved and checks the cashbox", () => {
    const f = toTermsForm(null);
    expect(termsChosen(f)).toBe(false);
    expect(termsChosen({ ...f, sched: SUP_PRESETS[0]!.rules })).toBe(true);
    expect(termsProblem({ ...f, arrival: true })).toMatch("الخزنة");
    const ok = { ...f, arrival: true, box: "b1", sched: SUP_PRESETS[0]!.rules };
    expect(termsProblem(ok)).toBeNull();
    expect(termsInput(ok)).toMatchObject({ arrival_account_id: "b1", hotel_pay: "none" });
  });
  it("sums it up in plain words", () => {
    const f = { ...toTermsForm(null), arrival: true, box: "b1", sched: SUP_PRESETS[0]!.rules };
    const r = reviewLines("hotel", draft({ name: "سونستا" }), f, "خزنة الغردقة");
    expect(r.who).toBe("فندق: سونستا");
    expect(r.pay).toBe("بندفع للفندق: 20% عند التأكيد · الباقي قبل الوصول بيوم");
    expect(r.customer).toMatch("خزنة الغردقة");
    expect(reviewLines("other", draft({ name: "X" }), toTermsForm(null)).pay).toMatch(
      "القاعدة العادية",
    );
  });
});
