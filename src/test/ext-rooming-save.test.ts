import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalHotelLine } from "@/features/new-booking/model";

const imported: [string, unknown][] = [];
vi.mock("@/features/hotel-bookings/api", () => ({
  detailQuery: (id: string) => ({ queryKey: ["d", id], queryFn: () => ({ id }) }),
  importRoomingList: async (id: string, rooms: unknown) => {
    imported.push([id, rooms]);
    return {};
  },
}));
import { saveCreatedExtNames, saveExtNames } from "@/features/new-booking/ext-rooming-save";

const qc = (ids: string[]) =>
  ({
    fetchQuery: async () => ({ ext_rooms: ids.map((room_type_id) => ({ room_type_id })) }),
  }) as never;
const l = (name: string) =>
  ({
    type: "external_hotel",
    rooms: [{ key: 1, room: "دبل", qty: 1, cost: "1", sell: "2" }],
    roomInfo: name ? { "1#1": { name, phone: "", notes: "" } } : {},
  }) as unknown as ExternalHotelLine;

beforeEach(() => (imported.length = 0));

describe("saving an outside hotel's names", () => {
  it("imports the names against the booked room ids", async () => {
    expect(await saveExtNames(qc(["x0"]), "r1", l("أحمد"))).toBe(true);
    expect(imported).toEqual([
      ["r1", [{ room_type_id: "x0", names: ["أحمد"], phones: [""], notes: [""] }]],
    ]);
  });
  it("does nothing when the booking has fewer rooms than the sheet", async () => {
    expect(await saveExtNames(qc([]), "r1", l("أحمد"))).toBe(false);
    expect(imported).toEqual([]);
  });
  it("after «احجز»: matches the outside hotels by order, skips the ones without names", async () => {
    const r = await saveCreatedExtNames(
      qc(["x0"]),
      [l(""), l("منى"), { type: "hotel" } as never],
      [
        { id: "b0", type: "external_hotel" },
        { id: "b1", type: "external_hotel" },
        { id: "b2", type: "hotel" },
      ],
    );
    expect(r).toEqual({ saved: 1, failed: false });
    expect(imported.map(([id]) => id)).toEqual(["b1"]);
  });
  it("when the counts disagree nothing is saved and the agent is told", async () => {
    const r = await saveCreatedExtNames(qc(["x0"]), [l("منى")], [{ id: "a", type: "service" }]);
    expect(r).toEqual({ saved: 0, failed: true });
    expect(imported).toEqual([]);
  });
});
