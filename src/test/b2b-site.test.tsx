// The B2B site (web/): pure helpers, and a click-through on the preview data (VITE_MOCK=1):
// home → hotel → pick rooms → request → WR number; an umrah program prices its pick.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { emptyPick, fold, money, offerTotal, photoUrl, validPhone } from "../../web/src/lib";

describe("site helpers", () => {
  it("formats money and photos", () => {
    expect(money(2250, "EGP", "en")).toBe("EGP 2,250");
    expect(money(null, "EGP", "ar")).toBe("");
    expect(photoUrl("https://x.supabase.co", "hotel-photos", "h1/photo-1.jpg")).toBe(
      "https://x.supabase.co/storage/v1/object/public/hotel-photos/h1/photo-1.jpg",
    );
    expect(photoUrl("", "hotel-photos", "static:brand/giza.jpg")).toBe("/img/giza.jpg");
    expect(photoUrl("", "hotel-photos", "static:demo/hotels/x.svg")).toBe("/img/lobby.jpg");
    expect(validPhone("010 0123 4567")).toBe(true);
    expect(validPhone("123")).toBe(false);
    expect(fold("الغردقة")).toBe(fold("الغردقه"));
  });

  it("mirrors the server's offer quote", () => {
    const p = { child: 100, infant: 50, options: [{ double: 1000, quad: 800 }] };
    expect(offerTotal("umrah", "person", p, { ...emptyPick(), double: 2, child: 1 })).toBe(2100);
    expect(offerTotal("umrah", "person", p, { ...emptyPick(), triple: 1 })).toBeNull(); // no triple price = on request
    const trip = { options: [{ adult: 900, infant: 0 }, { group: 15000 }] };
    expect(offerTotal("daytrip", "person", trip, { ...emptyPick(), adult: 2, infant: 1 })).toBe(
      1800,
    );
    expect(offerTotal("daytrip", "person", trip, { ...emptyPick(), option: 1, adult: 9 })).toBe(
      15000,
    );
    expect(offerTotal("visa", "person", { price: 2500 }, { ...emptyPick(), persons: 3 })).toBe(
      7500,
    );
    expect(
      offerTotal("transport", "booking", { price: 4000 }, { ...emptyPick(), persons: 30 }),
    ).toBe(4000);
  });
});

describe("site click-through (preview data)", () => {
  let App: () => import("react").ReactElement;
  beforeAll(async () => {
    vi.stubEnv("VITE_MOCK", "1");
    const app = await import("../../web/src/app");
    const { HomePage } = await import("../../web/src/pages/catalog");
    const { BkHotelPage: HotelPage } = await import("../../web/src/pages/bk");
    const { OfferPage } = await import("../../web/src/pages/offer");
    App = function SiteApp() {
      const [path] = app.usePath();
      const hotel = path.match(/^\/hotels\/([a-z0-9-]+)/);
      const offer = path.match(/^\/offer\/([a-z0-9-]+)/);
      return (
        <app.LangProvider>
          <app.Layout path={path}>
            {hotel ? (
              <HotelPage slug={hotel[1]!} params={new URLSearchParams()} />
            ) : offer ? (
              <OfferPage slug={offer[1]!} />
            ) : (
              <HomePage />
            )}
          </app.Layout>
        </app.LangProvider>
      );
    };
    window.scrollTo = () => {};
  });
  afterEach(cleanup);

  it("home lists hotels and offers; a hotel request gets a WR number", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    const card = await screen.findByText("Steigenberger Aldau Demo");
    expect(screen.getByText("عمرة 3 يناير (15 يوم)")).toBeTruthy();
    fireEvent.click(card);
    await screen.findByRole("heading", { name: "Steigenberger Aldau Demo" });
    // booking-style availability table, priced for the default dates (3 nights)
    await screen.findByRole("heading", { name: "الغرف المتاحة" });
    const sel = (await screen.findAllByLabelText("عدد غرف دبل"))[0]!;
    fireEvent.change(sel, { target: { value: "1" } });
    fireEvent.click(screen.getAllByRole("button", { name: "هحجز" })[0]!);
    await screen.findByText("اكتب بياناتك");
    expect(screen.getAllByText(/8,430|٨٬٤٣٠/).length).toBeGreaterThan(0);
    const form = screen.getByText("بيانات الشركة").closest("form")!;
    fireEvent.change(within(form).getByLabelText("اسم الشركة *"), {
      target: { value: "شركة النيل" },
    });
    fireEvent.change(within(form).getByLabelText("اسم المسؤول *"), { target: { value: "أحمد" } });
    fireEvent.change(within(form).getByLabelText("رقم التليفون (واتساب) *"), {
      target: { value: "01001234567" },
    });
    fireEvent.click(within(form).getByRole("checkbox"));
    fireEvent.click(within(form).getByRole("button", { name: "ابعت الطلب" }));
    expect(await screen.findByText("طلبك وصل")).toBeTruthy();
    expect(screen.getByText(/^WR-26-/)).toBeTruthy();
    vi.useRealTimers();
  });

  it("an umrah program totals the pick at B2B prices", async () => {
    const app = await import("../../web/src/app");
    app.navigate("/offer/umrah-74e864");
    render(<App />);
    await screen.findByRole("heading", { name: "عمرة 3 يناير (15 يوم)" });
    // default pick: 2 people in a double room of the first package (53,550 each)
    const form = screen.getByText("بيانات الشركة").closest("form")!;
    await waitFor(() => expect(within(form).getByText(/107,100|١٠٧٬١٠٠/)).toBeTruthy());
    expect(screen.getByText("مواعيد السفر")).toBeTruthy();
    expect(screen.getByRole("button", { name: /كامل العدد/ }).hasAttribute("disabled")).toBe(true);
  });
});
