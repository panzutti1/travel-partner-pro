import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CountInput, readCount } from "@/components/app/CountInput";
import { partySize, newPax } from "@/features/new-booking/model";

describe("typing a count («عدد الأفراد»)", () => {
  it("reads digits (Arabic too), keeps the minimum", () => {
    expect(readCount("150")).toBe(150);
    expect(readCount("١٢٠")).toBe(120);
    expect(readCount("0", 1)).toBe(1);
    expect(readCount("")).toBeNull();
    expect(readCount("2a")).toBeNull();
  });

  it("applies a typed number at once and goes back on blur when empty", () => {
    const on = vi.fn();
    render(<CountInput value={3} onChange={on} label="عدد" />);
    const box = screen.getByLabelText("عدد") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "120" } });
    expect(on).toHaveBeenCalledWith(120);
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.blur(box);
    expect(box.value).toBe("3");
  });

  it("no 99 / 30 cap on the people with the receiver", () => {
    const p = partySize([newPax()], 150, 45);
    expect(p.filter((x) => x.type === "adult")).toHaveLength(151);
    expect(p.filter((x) => x.type === "child")).toHaveLength(45);
  });
});
