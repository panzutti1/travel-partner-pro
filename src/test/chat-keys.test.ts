import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { chatKeys, mentionablesQuery, peopleQuery } from "@/features/chat/api";

// Two keys once shared the name «people» and the later one silently replaced the first,
// so the booking chat inside the booking window crashed on open.
describe("chat query keys", () => {
  it("a booking's @mention list and the staff list are separate keys", () => {
    expect(mentionablesQuery("r1").queryKey).toEqual(["chat", "mentionables", "r1"]);
    expect(peopleQuery.queryKey).toEqual(chatKeys.people);
    expect(chatKeys.people).not.toEqual(mentionablesQuery("r1").queryKey);
  });
});
