import { createFileRoute } from "@tanstack/react-router";
import { MyCustodyPage } from "@/features/custody/MyCustodyPage";

// «عهدتي» (owner 2026-12-02): every employee — the server returns only his own custodies.
export const Route = createFileRoute("/_authenticated/my-custody")({
  head: () => ({ meta: [{ title: "عهدتي — Valley X" }] }),
  component: MyCustodyPage,
});
