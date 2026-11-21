import { describe, expect, it } from "vitest";
import {
  emptyRoom,
  toWebExtraForm,
  webExtraDone,
  webExtraPayload,
} from "@/features/hotels/web-extra";

describe("hotel website page (web_extra)", () => {
  it("round-trips and drops empty parts", () => {
    const f = toWebExtraForm({});
    expect(webExtraPayload(f)).toEqual({});
    f.property_type = "resort";
    f.location_note = "  على البحر  ";
    f.languages = "العربي، English";
    f.stay_highlights = [
      { title: "فطار ممتاز", text: "بوفيه" },
      { title: " ", text: "x" },
    ];
    f.nearby = [{ kind: "airport", name: "مطار الغردقة", distance: "12 كم" }];
    f.rules.cancellation = "مجاني";
    f.rules.cards = ["visa", "cash"];
    f.faq = [
      { q: "واي فاي؟", a: "مجاني" },
      { q: "", a: "y" },
    ];
    f.rooms = {
      "11111111-1111-1111-1111-111111111111": {
        ...emptyRoom(),
        size_m2: "32",
        nonsmoking: true,
        facilities: "تكييف، شاشة",
      },
    };
    const p = webExtraPayload(f);
    expect(p).toEqual({
      property_type: "resort",
      location_note: "على البحر",
      languages: ["العربي", "English"],
      stay_highlights: [{ title: "فطار ممتاز", text: "بوفيه" }],
      nearby: [{ kind: "airport", name: "مطار الغردقة", distance: "12 كم" }],
      rules: { cancellation: "مجاني", cards: ["visa", "cash"] },
      faq: [{ q: "واي فاي؟", a: "مجاني" }],
      rooms: {
        "11111111-1111-1111-1111-111111111111": {
          size_m2: 32,
          smoking: false,
          facilities: ["تكييف", "شاشة"],
        },
      },
    });
    const back = toWebExtraForm(p);
    expect(webExtraPayload(back)).toEqual(p);
    expect(webExtraDone(back).done).toBe(6);
  });
});
