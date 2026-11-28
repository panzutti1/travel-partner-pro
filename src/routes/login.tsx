import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/features/auth/LoginPage";

export const Route = createFileRoute("/login")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "تسجيل الدخول — Valley X" },
      { name: "description", content: "Valley X — منصة إدارة الشركات السياحية بذكاء واحترافية." },
      { property: "og:title", content: "تسجيل الدخول — Valley X" },
      { property: "og:description", content: "Valley X — منصة إدارة الشركات السياحية بذكاء واحترافية." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
    links: [{ rel: "preload", as: "image", href: "/brand/login-hero.jpg" }],
  }),
  component: LoginPage,
});
