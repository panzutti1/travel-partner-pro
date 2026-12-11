// Standalone website pricing of a hotel (owner 2026-12-11): a per-hotel switch — the website's price comes from the
// system's sell seasons (as before) OR from prices and rooms written here, independent of the system. In «سعر الموقع»
// mode: rooms (name, capacity, description, photos) + seasons (dates, meal plan, currency, weekday/weekend price per room,
// optional cost that only WARNS). The hotel itself must exist in the system; only its website price and rooms are separate.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormError } from "@/features/master-data/components";
import { coverUrl } from "@/features/hotel-bookings/api";
import { PHOTO_ACCEPT } from "@/features/hotels/profile-api";
import { MEAL_PLANS } from "@/features/operations/model";
import {
  saveSiteRoom,
  saveSiteSeason,
  setSiteMode,
  siteQuery,
  uploadSiteRoomPhoto,
  webKeys,
} from "./api";
import { HotelB2BPanel } from "./B2BPrices";
import type { SiteData, SiteRoom, SiteSeason } from "./model";

const toNum = (v: string) => (v.trim() === "" ? null : Number(v));
const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const digits = (v: string) => v.replace(/[^\d.]/g, "");
const errText = (e: unknown, fb: string) => (e instanceof Error ? e.message : fb);

export function HotelPricingPanel({ hotelId, canEdit }: { hotelId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery(siteQuery(hotelId));
  const [error, setError] = useState("");
  const mode = useMutation({
    mutationFn: (m: "system" | "site") => setSiteMode(hotelId, m),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: webKeys.all });
    },
    onError: (e) => setError(errText(e, "تعذر التغيير")),
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>;
  if (q.error || !q.data)
    return <FormError message={errText(q.error, "تعذر تحميل تسعير الموقع")} />;
  const site = q.data.mode === "site";
  const Opt = ({ m, label }: { m: "system" | "site"; label: string }) => (
    <button
      type="button"
      disabled={!canEdit || mode.isPending}
      onClick={() => {
        setError("");
        if (q.data.mode !== m) mode.mutate(m);
      }}
      className={`rounded-full border px-3 py-1 text-xs ${q.data.mode === m ? "border-primary bg-primary/10 font-semibold" : ""} disabled:opacity-60`}
    >
      {label}
    </button>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">مصدر سعر الموقع:</span>
        <Opt m="system" label="من السيستم (مواسم البيع)" />
        <Opt m="site" label="سعر الموقع المنفصل" />
      </div>
      <FormError message={error} />
      {site ? (
        <SitePanel hotelId={hotelId} data={q.data} canEdit={canEdit} />
      ) : (
        <HotelB2BPanel hotelId={hotelId} canEdit={canEdit} />
      )}
    </div>
  );
}

function SitePanel({
  hotelId,
  data,
  canEdit,
}: {
  hotelId: string;
  data: SiteData;
  canEdit: boolean;
}) {
  const [newRoom, setNewRoom] = useState(false);
  const [newSeason, setNewSeason] = useState(false);
  const activeRooms = data.rooms.filter((r) => r.active);
  return (
    <div className="space-y-5">
      <p className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
        الفندق ده بيتسعّر على الموقع بس — من غير ما يتأثر أو يأثر على التعاقد وأسعار السيستم. اكتب
        الغرف الأول، وبعدها مواسم الأسعار. التكلفة اختيارية، ولو السعر أقل منها بيظهر تحذير بس.
      </p>
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold">الغرف على الموقع</h4>
          {canEdit && !newRoom && (
            <Button size="sm" variant="outline" onClick={() => setNewRoom(true)}>
              <Plus className="size-4" /> غرفة
            </Button>
          )}
        </div>
        {data.rooms.length === 0 && !newRoom && (
          <p className="text-xs text-muted-foreground">لسه مفيش غرف.</p>
        )}
        {data.rooms.map((r) => (
          <RoomCard key={r.id} hotelId={hotelId} room={r} canEdit={canEdit} />
        ))}
        {newRoom && (
          <RoomCard
            hotelId={hotelId}
            room={null}
            canEdit={canEdit}
            onDone={() => setNewRoom(false)}
          />
        )}
      </section>
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold">مواسم الأسعار</h4>
          {canEdit && !newSeason && activeRooms.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => setNewSeason(true)}>
              <Plus className="size-4" /> موسم
            </Button>
          )}
        </div>
        {activeRooms.length === 0 && (
          <p className="text-xs text-muted-foreground">ضيف غرفة الأول عشان تكتب أسعار.</p>
        )}
        {data.seasons.map((s) => (
          <SeasonCard
            key={s.id}
            hotelId={hotelId}
            season={s}
            rooms={activeRooms}
            canEdit={canEdit}
          />
        ))}
        {newSeason && (
          <SeasonCard
            hotelId={hotelId}
            season={null}
            rooms={activeRooms}
            canEdit={canEdit}
            onDone={() => setNewSeason(false)}
          />
        )}
      </section>
    </div>
  );
}

function RoomCard({
  hotelId,
  room,
  canEdit,
  onDone,
}: {
  hotelId: string;
  room: SiteRoom | null;
  canEdit: boolean;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: room?.name ?? "",
    occupancy: String(room?.occupancy ?? 2),
    children: String(room?.max_children ?? 0),
    description: room?.description ?? "",
    photos: room?.photos ?? [],
    active: room?.active ?? true,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      saveSiteRoom(hotelId, room?.id ?? null, {
        name: f.name,
        occupancy: Number(f.occupancy) || 2,
        max_children: Number(f.children) || 0,
        description: f.description,
        photos: f.photos,
        active: f.active,
      }),
    onSuccess: () => {
      toast.success("اتحفظت الغرفة");
      void qc.invalidateQueries({ queryKey: webKeys.all });
      onDone?.();
    },
    onError: (e) => setError(errText(e, "تعذر الحفظ")),
  });
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      const added: string[] = [];
      for (const file of Array.from(files)) added.push(await uploadSiteRoomPhoto(hotelId, file));
      setF((x) => ({ ...x, photos: [...x.photos, ...added] }));
    } catch (e) {
      setError(errText(e, "تعذر رفع الصورة"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_6rem_6rem]">
        <Input
          aria-label="اسم الغرفة"
          placeholder="اسم الغرفة"
          value={f.name}
          disabled={!canEdit}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
        <Input
          dir="ltr"
          inputMode="numeric"
          aria-label="السعة (أفراد)"
          title="السعة (أفراد)"
          className="text-end"
          value={f.occupancy}
          disabled={!canEdit}
          onChange={(e) => setF({ ...f, occupancy: digits(e.target.value) })}
        />
        <Input
          dir="ltr"
          inputMode="numeric"
          aria-label="أقصى أطفال"
          title="أقصى أطفال"
          className="text-end"
          value={f.children}
          disabled={!canEdit}
          onChange={(e) => setF({ ...f, children: digits(e.target.value) })}
        />
      </div>
      <p className="text-[11px] text-muted-foreground">
        الخانتين: السعة (أفراد) ثم أقصى عدد أطفال.
      </p>
      <Textarea
        aria-label="وصف الغرفة"
        placeholder="وصف الغرفة (يظهر على الموقع)"
        rows={2}
        value={f.description}
        disabled={!canEdit}
        onChange={(e) => setF({ ...f, description: e.target.value })}
      />
      <div className="flex flex-wrap items-center gap-2">
        {f.photos.map((p) => (
          <div key={p} className="relative">
            <img
              src={coverUrl(p) ?? ""}
              alt=""
              className="h-16 w-24 rounded-md border object-cover"
            />
            {canEdit && (
              <button
                type="button"
                aria-label="شيل الصورة"
                className="absolute -end-1 -top-1 rounded-full bg-background p-0.5 shadow ring-1 ring-border"
                onClick={() => setF((x) => ({ ...x, photos: x.photos.filter((y) => y !== p) }))}
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        ))}
        {canEdit && (
          <label className="flex h-16 w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed text-[11px] text-muted-foreground">
            <ImagePlus className="size-4" />
            {busy ? "جارٍ الرفع…" : "صور"}
            <input
              type="file"
              multiple
              accept={PHOTO_ACCEPT}
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                void upload(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>
      <FormError message={error} />
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={f.active}
              onChange={(e) => setF({ ...f, active: e.target.checked })}
            />
            ظاهرة على الموقع
          </label>
          <Button size="sm" disabled={save.isPending || busy} onClick={() => save.mutate()}>
            {save.isPending ? "جارٍ الحفظ…" : "احفظ الغرفة"}
          </Button>
          {onDone && (
            <Button size="sm" variant="ghost" onClick={onDone}>
              إلغاء
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function SeasonCard({
  hotelId,
  season,
  rooms,
  canEdit,
  onDone,
}: {
  hotelId: string;
  season: SiteSeason | null;
  rooms: SiteRoom[];
  canEdit: boolean;
  onDone?: () => void;
}) {
  const qc = useQueryClient();
  const init = () => ({
    label: season?.label ?? "",
    from: season?.valid_from ?? "",
    to: season?.valid_to ?? "",
    meal: season?.meal_plan ?? "BB",
    currency: season?.currency ?? "EGP",
    active: season?.active ?? true,
    prices: Object.fromEntries(
      rooms.map((r) => {
        const x = season?.rooms.find((y) => y.room_id === r.id);
        return [r.id, { wd: str(x?.weekday), we: str(x?.weekend), cost: str(x?.cost) }];
      }),
    ),
  });
  const [f, setF] = useState(init);
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  // a room added after this card opened gets an empty row
  useEffect(() => {
    setF((x) => ({
      ...x,
      prices: {
        ...Object.fromEntries(rooms.map((r) => [r.id, { wd: "", we: "", cost: "" }])),
        ...x.prices,
      },
    }));
  }, [rooms]);
  const save = useMutation({
    mutationFn: () =>
      saveSiteSeason(hotelId, season?.id ?? null, {
        label: f.label,
        valid_from: f.from,
        valid_to: f.to,
        meal_plan: f.meal,
        currency: f.currency,
        active: f.active,
        rooms: rooms.map((r) => ({
          room_id: r.id,
          weekday: toNum(f.prices[r.id]?.wd ?? ""),
          weekend: toNum(f.prices[r.id]?.we ?? ""),
          cost: toNum(f.prices[r.id]?.cost ?? ""),
        })),
      }),
    onSuccess: (r) => {
      setError("");
      setWarnings(r.warnings);
      toast.success("اتحفظ الموسم");
      void qc.invalidateQueries({ queryKey: webKeys.all });
      if (!season && r.warnings.length === 0) onDone?.();
    },
    onError: (e) => setError(errText(e, "تعذر الحفظ")),
  });
  const setP = (id: string, p: Partial<{ wd: string; we: string; cost: string }>) =>
    setF((x) => ({
      ...x,
      prices: { ...x.prices, [id]: { wd: "", we: "", cost: "", ...x.prices[id], ...p } },
    }));
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="grid gap-2 sm:grid-cols-4">
        <Input
          aria-label="اسم الموسم"
          placeholder="اسم الموسم (اختياري)"
          value={f.label}
          disabled={!canEdit}
          onChange={(e) => setF({ ...f, label: e.target.value })}
        />
        <Input
          type="date"
          dir="ltr"
          aria-label="من"
          value={f.from}
          disabled={!canEdit}
          onChange={(e) => setF({ ...f, from: e.target.value })}
        />
        <Input
          type="date"
          dir="ltr"
          aria-label="إلى"
          value={f.to}
          disabled={!canEdit}
          onChange={(e) => setF({ ...f, to: e.target.value })}
        />
        <div className="flex gap-2">
          <select
            aria-label="الوجبات"
            className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
            value={f.meal}
            disabled={!canEdit}
            onChange={(e) => setF({ ...f, meal: e.target.value })}
          >
            {Object.entries(MEAL_PLANS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <Input
            dir="ltr"
            aria-label="العملة"
            className="w-16 text-center uppercase"
            maxLength={3}
            value={f.currency}
            disabled={!canEdit}
            onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })}
          />
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="p-2 text-start">الغرفة</th>
              <th className="p-2 text-start">ليلة عادية</th>
              <th className="p-2 text-start">ويك إند</th>
              <th className="p-2 text-start">التكلفة (اختياري)</th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((r) => {
              const v = f.prices[r.id] ?? { wd: "", we: "", cost: "" };
              const cell = (k: "wd" | "we" | "cost", label: string) => (
                <Input
                  dir="ltr"
                  inputMode="decimal"
                  aria-label={`${label} ${r.name}`}
                  className="h-9 w-28 text-end tabular-nums"
                  value={v[k]}
                  disabled={!canEdit}
                  onChange={(e) => setP(r.id, { [k]: digits(e.target.value) })}
                />
              );
              return (
                <tr key={r.id} className="border-t">
                  <td className="p-2 font-medium">{r.name}</td>
                  <td className="p-2">{cell("wd", "سعر الليلة")}</td>
                  <td className="p-2">{cell("we", "سعر الويك إند")}</td>
                  <td className="p-2">{cell("cost", "تكلفة")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-foreground">
        الويك إند فاضي = نفس سعر الليلة العادية. أيام الويك إند من إعدادات الفندق. غرفة من غير سعر
        في موسم = «السعر عند الطلب» في الليالي دي.
      </p>
      {warnings.length > 0 && (
        <ul className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          {warnings.map((w) => (
            <li key={w}>⚠ {w} — اتحفظ برضو.</li>
          ))}
        </ul>
      )}
      <FormError message={error} />
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={f.active}
              onChange={(e) => setF({ ...f, active: e.target.checked })}
            />
            شغّال
          </label>
          <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "جارٍ الحفظ…" : "احفظ الموسم"}
          </Button>
          {onDone && (
            <Button size="sm" variant="ghost" onClick={onDone}>
              {warnings.length ? "تمام" : "إلغاء"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
