import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { accommodationKeys, roomTypesQuery } from "@/features/master-data/api";
import { roomTypeSchema } from "@/features/master-data/validation";
import { corpKeys } from "./api";

type Props = {
  hotelId: string;
  sourceRoom: string;
  linkedIds: string[];
  disabled: boolean;
  onSelect: (id: string) => void;
};

export function AttachContractRoom(props: Props) {
  const { allows } = useAuth();
  const [open, setOpen] = useState(false);
  if (!allows("hotels.manage")) return null;

  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={props.disabled}
        onClick={() => setOpen(!open)} aria-expanded={open}>
        <Plus className="size-4" /> إضافة نوع غرفة
      </Button>
      {open && <RoomForm {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function RoomForm({ hotelId, sourceRoom, linkedIds, disabled, onSelect, onClose }: Props & {
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const types = useQuery(roomTypesQuery);
  const [existing, setExisting] = useState("");
  const [name, setName] = useState(sourceRoom.slice(0, 60));
  const [code, setCode] = useState(sourceRoom.toUpperCase().replace(/\s+/g, "_").replace(/[^A-Z0-9_]/g, "").slice(0, 12));
  const [occupancy, setOccupancy] = useState("");
  const [children, setChildren] = useState("2");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const available = types.data?.filter((type) => type.is_active && !linkedIds.includes(type.id)) ?? [];

  const save = async () => {
    setError("");
    const parsed = roomTypeSchema.safeParse({
      code, name_ar: name, base_occupancy: occupancy, max_children: children,
      sort_order: 100, is_active: true,
    });
    if (!existing && !parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "راجع بيانات الغرفة.");
      return;
    }
    const values = parsed.success && !existing ? parsed.data : null;
    setBusy(true);
    try {
      const db = supabase as unknown as SupabaseClient;
      const result = await db.rpc("contract_attach_room", {
        _hotel: hotelId, _existing: existing || null,
        _code: values?.code ?? null, _name: values?.name_ar ?? null,
        _occupancy: values?.base_occupancy ?? null, _children: values?.max_children ?? null,
      });
      if (result.error) throw new Error(result.error.message);
      if (typeof result.data !== "string") throw new Error("تعذّر تحديد نوع الغرفة.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["contract-preview", "rooms", hotelId] }),
        qc.invalidateQueries({ queryKey: roomTypesQuery.queryKey }),
        qc.invalidateQueries({ queryKey: accommodationKeys.all }),
        qc.invalidateQueries({ queryKey: corpKeys.hotel(hotelId) }),
      ]);
      onSelect(result.data);
      onClose();
      toast.success("اتضافت الغرفة للفندق. اختار نظام الإقامة واحفظ المطابقة.");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "تعذّر إضافة الغرفة.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="order-last w-full space-y-3 rounded-md border bg-muted/30 p-3"
      onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <fieldset disabled={busy || disabled} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="sm:col-span-2 lg:col-span-4">
          نوع الغرفة
          <select className="mt-1 block h-9 w-full rounded-md border bg-background px-2"
            value={existing} onChange={(e) => setExisting(e.target.value)}>
            <option value="">إنشاء نوع جديد</option>
            {available.map((type) => (
              <option key={type.id} value={type.id}>ربط نوع موجود · {type.code} — {type.name_ar}</option>
            ))}
          </select>
        </label>
        {!existing && (
          <>
            <label>الاسم<Input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label>الكود<Input required dir="ltr" maxLength={12} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></label>
            <label>الإشغال الأساسي<Input required type="number" min={1} max={20} value={occupancy} onChange={(e) => setOccupancy(e.target.value)} /></label>
            <label>الحد الأقصى للأطفال<Input required type="number" min={0} max={6} value={children} onChange={(e) => setChildren(e.target.value)} /></label>
          </>
        )}
      </fieldset>
      {types.isError && <p role="alert">تعذّر تحميل أنواع الغرف. <Button type="button" variant="link" onClick={() => void types.refetch()}>إعادة المحاولة</Button></p>}
      {error && <p className="text-destructive" role="alert">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || disabled || !types.isSuccess}>
          {busy ? "جاري الحفظ…" : existing ? "ربط بالفندق" : "إضافة للفندق"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose} disabled={busy}>إلغاء</Button>
      </div>
    </form>
  );
}
