// «نموذج 41»: the quarter's withholding tax for the accountant + recording what was paid to the tax authority.
import { createFileRoute } from "@tanstack/react-router";
import { Form41Page } from "@/features/wht/Form41Page";

export const Route = createFileRoute("/_authenticated/wht-form41")({
  head: () => ({
    meta: [
      { title: "نموذج 41 — Valley X" },
      { name: "description", content: "الخصم تحت حساب الضريبة في الربع لكل مورد، وتوريده لمصلحة الضرائب." },
    ],
  }),
  component: Form41Page,
});
