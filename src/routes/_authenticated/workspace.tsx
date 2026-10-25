import { createFileRoute } from "@tanstack/react-router";
import { ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { ACCESS_ROLES } from "@/features/access/model";

export const Route = createFileRoute("/_authenticated/workspace")({
  head: () => ({
    meta: [
      { title: "مساحة العمل — Valley X" },
      { name: "description", content: "مساحة العمل الآمنة للشركة السياحية." },
      { property: "og:title", content: "مساحة العمل — Valley X" },
      { property: "og:description", content: "مساحة العمل الآمنة للشركة السياحية." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Workspace,
});
function Workspace() {
  const { profile, accessRoles } = useAuth();
  return (
    <>
      <p className="mb-2 text-sm text-muted-foreground">مساحة العمل</p>
      <h1 className="text-2xl font-semibold">مرحباً، {profile?.full_name}</h1>
      <section className="mt-8 border-y py-6">
        <h2 className="flex items-center gap-2 text-lg font-medium">
          <UserRound className="size-5 text-primary" />
          الحساب
        </h2>
        <dl className="mt-5 grid gap-5 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-muted-foreground">البريد الإلكتروني</dt>
            <dd dir="ltr" className="mt-2 break-all text-start">
              {profile?.email}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">الأدوار المعينة</dt>
            <dd className="mt-2">{accessRoles.map((r) => ACCESS_ROLES[r]).join("، ")}</dd>
          </div>
        </dl>
      </section>
      <p className="mt-6 flex items-center gap-2 text-sm text-good">
        <ShieldCheck className="size-4" />
        الحساب نشط
      </p>
    </>
  );
}
