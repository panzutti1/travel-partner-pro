import { createFileRoute } from "@tanstack/react-router";
import { AuditCenter } from "@/features/audit-center/AuditCenter";

// «مركز التدقيق والنشاط» (owner 2026-12-11) — same address and permission (`audit.view`) as the old «سجل التدقيق».
export const Route = createFileRoute("/_authenticated/audit")({
  head: () => ({
    meta: [
      { title: "مركز التدقيق والنشاط — Valley X" },
      {
        name: "description",
        content: "مين عمل إيه في الشركة، على أنهي سجل، وإمتى، وإيه اللي اتغيّر.",
      },
      { property: "og:title", content: "مركز التدقيق والنشاط — Valley X" },
      {
        property: "og:description",
        content: "مين عمل إيه في الشركة، على أنهي سجل، وإمتى، وإيه اللي اتغيّر.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuditCenter,
});
