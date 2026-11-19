// «الحد الأدنى للمكسب»: the GM's least profit on outside services.
import { createFileRoute } from "@tanstack/react-router";
import { MarginsPage } from "@/features/margins/MarginsPage";

export const Route = createFileRoute("/_authenticated/margins")({
  head: () => ({
    meta: [
      { title: "الحد الأدنى للمكسب — Valley X" },
      {
        name: "description",
        content: "أقل مكسب على الخدمات الخارجي، وأقل منه محتاج موافقة المدير العام.",
      },
    ],
  }),
  component: MarginsPage,
});
