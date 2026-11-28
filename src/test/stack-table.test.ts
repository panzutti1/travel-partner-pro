import { describe, expect, it } from "vitest";
import { stackLabels } from "@/lib/stack-table";

describe("phone cards for wide sheets", () => {
  it("copies each column's header onto its cells, skipping the row number", () => {
    const root = document.createElement("div");
    root.innerHTML =
      "<table><thead><tr><th>#</th><th><button>رقم الحجز</button></th><th>العميل</th></tr></thead>" +
      "<tbody><tr><td>1</td><td>R26-1</td><td>أحمد</td></tr><tr><td>2</td><td>R26-2</td><td>منى</td></tr></tbody></table>";
    stackLabels(root);
    const cells = Array.from(root.querySelectorAll("tbody td"));
    expect(cells.map((c) => c.getAttribute("data-label"))).toEqual([
      null, "رقم الحجز", "العميل", null, "رقم الحجز", "العميل",
    ]);
  });
});
