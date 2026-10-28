import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { I18nProvider, LangSwitch, useI18n } from "@/lib/i18n";
import { fmt, deptLabel, bandLabel } from "@/features/kpis/model";

function Probe() {
  const { t, tr } = useI18n();
  return (
    <p>
      {t("طلبات التحويل")} | {tr("أهلاً", "Welcome")} | {deptLabel("finance")} | {bandLabel("good")}{" "}
      | {fmt(1500, "money")}
    </p>
  );
}

describe("interface language", () => {
  it("switches between Arabic (rtl) and English (ltr) and remembers the choice", () => {
    localStorage.removeItem("vx.lang");
    render(
      <I18nProvider>
        <LangSwitch />
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText(/طلبات التحويل \| أهلاً \| الحسابات \| على الهدف/)).toBeTruthy();
    expect(document.documentElement.dir).toBe("rtl");
    fireEvent.click(screen.getByRole("button", { name: "EN" }));
    expect(
      screen.getByText(/Transfer requests \| Welcome \| Finance \| On target \| EGP 1,500/),
    ).toBeTruthy();
    expect(document.documentElement.dir).toBe("ltr");
    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem("vx.lang")).toBe("en");
    fireEvent.click(screen.getByRole("button", { name: "ع" }));
    expect(document.documentElement.dir).toBe("rtl");
  });
});
