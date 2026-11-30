// «الصلاحيات»: pages per role + per-employee exceptions (general manager only).
import { createFileRoute } from "@tanstack/react-router";
import { PagesAdminPage } from "@/features/access/PagesAdmin";

export const Route = createFileRoute("/_authenticated/permissions")({
  head: () => ({
    meta: [
      { title: "الصلاحيات — Valley X" },
      { name: "description", content: "مين يشوف أنهي صفحة: صفحات كل دور واستثناءات الموظفين." },
    ],
  }),
  component: PagesAdminPage,
});
