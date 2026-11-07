import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/ui";
import { ChatPage } from "@/features/chat/ChatPage";

// الشات: قنوات الأقسام، قنوات خاصة بالدعوة، ورسايل مباشرة بين الموظفين.
export const Route = createFileRoute("/_authenticated/chat")({
  validateSearch: (s: Record<string, unknown>): { room?: string } =>
    typeof s["room"] === "string" && /^[0-9a-f-]{36}$/i.test(s["room"]) ? { room: s["room"] } : {},
  head: () => ({
    meta: [
      { title: "الشات — Valley X" },
      { name: "description", content: "رسايل مباشرة وقنوات الأقسام بين الموظفين، مع مرفقات وحالة التواجد." },
    ],
  }),
  component: ChatRoute,
});

function ChatRoute() {
  const { room } = Route.useSearch();
  return (
    <>
      <PageHeader title="الشات" description="كلّم زميلك مباشرة أو ادخل قناة القسم. النقاش الخاص بحجز معين بيبقى جوه الحجز نفسه." />
      <ChatPage initialRoom={room} />
    </>
  );
}
