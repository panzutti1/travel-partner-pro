import { beforeEach, describe, expect, it } from "vitest";
import {
  DRAFT_TTL,
  clearAllDrafts,
  clearDraft,
  draftKey,
  hasContent,
  loadDraft,
  maxKey,
  parseDraft,
  saveDraft,
  type BookingDraft,
} from "@/features/new-booking/draft";
import { emptyPay } from "@/features/new-booking/payment";
import { keysAbove, nextKey, type Line } from "@/features/new-booking/model";

const draft = (p: Partial<BookingDraft> = {}): BookingDraft => ({
  v: 2,
  savedAt: Date.now(),
  phone: "",
  customer: null,
  mode: "phone",
  newName: "",
  pax: [{ key: 1, name: "", phone: "", type: "adult", age: "" }],
  lines: [],
  notes: "",
  pay: emptyPay(),
  payNow: false,
  key: "k-1",
  ...p,
});

describe("new booking draft", () => {
  beforeEach(() => localStorage.clear());

  it("an untouched page is not worth keeping; anything typed is", () => {
    expect(hasContent(draft())).toBe(false);
    expect(hasContent(draft({ phone: "0100" }))).toBe(true);
    expect(hasContent(draft({ notes: "late arrival" }))).toBe(true);
    expect(
      hasContent(draft({ pax: [{ key: 1, name: "Ali", phone: "", type: "adult", age: "" }] })),
    ).toBe(true);
    expect(hasContent(draft({ lines: [{ key: 4, type: "hotel" } as Line] }))).toBe(true);
  });

  it("saves and restores per user, the idempotency key included", () => {
    saveDraft("u1", draft({ phone: "01001234567", key: "same-key" }));
    expect(loadDraft("u1")).toMatchObject({ phone: "01001234567", key: "same-key" });
    expect(loadDraft("u2")).toBeNull();
    clearDraft("u1");
    expect(loadDraft("u1")).toBeNull();
  });

  it("drops broken, old or foreign drafts", () => {
    const now = Date.now();
    expect(parseDraft("{nope")).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft(), v: 1 }))).toBeNull();
    expect(parseDraft(JSON.stringify(draft({ savedAt: now - DRAFT_TTL - 1 })), now)).toBeNull();
    localStorage.setItem(draftKey("u1"), JSON.stringify(draft({ savedAt: now - DRAFT_TTL - 1 })));
    expect(loadDraft("u1")).toBeNull();
    expect(localStorage.getItem(draftKey("u1"))).toBeNull();
  });

  it("keeps a draft three hours after its last change, not a day", () => {
    const now = Date.now();
    expect(DRAFT_TTL).toBe(3 * 60 * 60 * 1000);
    expect(parseDraft(JSON.stringify(draft({ savedAt: now - 2.9 * 3600_000 })), now)).not.toBeNull();
    expect(parseDraft(JSON.stringify(draft({ savedAt: now - 3.1 * 3600_000 })), now)).toBeNull();
  });

  it("sign-out leaves no draft behind", () => {
    saveDraft("u1", draft({ phone: "1" }));
    saveDraft("u2", draft({ phone: "2" }));
    localStorage.setItem("vx.theme", "day");
    clearAllDrafts();
    expect(loadDraft("u1")).toBeNull();
    expect(loadDraft("u2")).toBeNull();
    expect(localStorage.getItem("vx.theme")).toBe("day");
  });

  it("new keys start above the restored passengers and services", () => {
    const d = draft({
      pax: [{ key: 900, name: "A", phone: "", type: "adult", age: "" }],
      lines: [{ key: 950, type: "hotel" } as Line],
    });
    expect(maxKey(d)).toBe(950);
    keysAbove(maxKey(d));
    expect(nextKey()).toBeGreaterThan(950);
  });
});
