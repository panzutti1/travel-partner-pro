// «تعديل سريع» (owner 2026-12-06): the booking beside the list, in seven parts. Every part is the booking page's
// own piece, not a copy: the hotel / service cards and their editors (FollowHotelGroup / FollowServiceCard, saved
// by ONE «حفظ التعديلات» through the same edit registry as the full page), the rooming sheet (GroupRoomingPanel,
// RoomingTyping), «الدفع» (FollowPay: paid, the dates still owed, a new payment), supplier transfer requests
// (QuickDepositDialog), the documents (DocumentsBar + their dialogs), the thread and the services' own logs.
// Nothing here computes or writes money by itself. Parts already opened stay mounted (hidden), so what was typed
// in one part is kept while another is looked at; leaving the booking with unsaved changes asks first.
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Banknote,
  BedDouble,
  CalendarDays,
  ChevronDown,
  ClipboardCopy,
  Clock,
  Copy,
  DoorOpen,
  FileText,
  History,
  Hotel,
  LayoutDashboard,
  Loader2,
  MapPin,
  Maximize2,
  Moon,
  MoreHorizontal,
  Pencil,
  Printer,
  Save,
  Send,
  Undo2,
  UserRound,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ErrorBox } from "@/components/app/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth";
import { dateAr, dateTimeAr, formatMoney } from "@/features/operations/model";
import { coverUrl, detailQuery, hbKeys, type BookingDetail } from "@/features/hotel-bookings/api";
import { EVENT_TEXT, eventNote, STAGE_LABEL } from "@/features/hotel-bookings/model";
import { GroupRoomingPanel } from "@/features/hotel-bookings/GroupRooming";
import { RoomingTyping } from "@/features/hotel-bookings/RoomingList";
import { OwnerAssign } from "@/features/hotel-bookings/OwnerAssign";
import { canAmendHotel } from "@/features/new-booking/HotelAmend";
import { RoomingDock } from "@/features/new-booking/rooming-dock";
import { EditRegistryProvider, useEditAll } from "@/features/new-booking/edit-registry";
import {
  FollowHotelGroup,
  FollowServiceCard,
  STAGE_CHIP,
  followBlocks,
  isStackable,
  memberTitle,
  useBookingMembers,
} from "@/features/new-booking/FollowServices";
import { FollowPay } from "@/features/new-booking/FollowPay";
import { samePeriodsWaiting } from "@/features/hotel-bookings/rooming";
import { BookingThread } from "@/features/chat/BookingThread";
import { DocumentsBar } from "@/features/documents/DocumentsBar";
import { DocumentDialog, type DocRequest } from "@/features/documents/DocumentDialog";
import { GroupDocDialog } from "@/features/documents/GroupDocDialog";
import { CustomerLink } from "@/features/customers/CustomerLink";
import { bookingNo } from "@/features/bookings/number";
import { depositStatusQuery, type DepositStatus } from "@/features/transfer-requests/api";
import { QuickDepositDialog, depositButton } from "@/features/transfer-requests/QuickDeposit";
import {
  SECTIONS,
  copyText,
  lastUpdate,
  mergedLog,
  moneyOf,
  peopleOf,
  stayOf,
  type SectionId,
  type Tone,
} from "./model";

export type PanelControl = { dirty: number; save: () => Promise<boolean>; discard: () => void };

const ICON: Record<SectionId, typeof Hotel> = {
  overview: LayoutDashboard,
  hotel: BedDouble,
  rooming: Users,
  pay: Wallet,
  people: UserRound,
  docs: FileText,
  log: History,
};

export function QuickPanel(props: {
  id: string;
  status: { label: string; tone: Tone };
  onClose: () => void;
  onFull: () => void;
  control: React.MutableRefObject<PanelControl | null>;
}) {
  const [round, setRound] = useState(0);
  return (
    <EditRegistryProvider key={`${props.id}|${round}`}>
      <PanelBody {...props} onDiscard={() => setRound((n) => n + 1)} />
    </EditRegistryProvider>
  );
}

function PanelBody({
  id,
  status,
  onClose,
  onFull,
  control,
  onDiscard,
}: {
  id: string;
  status: { label: string; tone: Tone };
  onClose: () => void;
  onFull: () => void;
  control: React.MutableRefObject<PanelControl | null>;
  onDiscard: () => void;
}) {
  const qc = useQueryClient();
  const d = useQuery(detailQuery(id));
  const [section, setSection] = useState<SectionId>("overview");
  const [seen, setSeen] = useState<Set<SectionId>>(() => new Set(["overview"]));
  const [doc, setDoc] = useState<DocRequest | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const edits = useEditAll();
  const dirty = edits.dirty.length;
  const problem = edits.dirty.find((x) => x.problem)?.problem ?? null;
  const save = async (): Promise<boolean> => {
    if (savingRef.current) return false;
    if (problem) {
      toast.error(problem);
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const n = edits.dirty.length;
      const ok = await edits.saveAll();
      if (ok && n > 1) toast.success(`خلصت ${n} تعديلات`);
      void qc.invalidateQueries({ queryKey: hbKeys.all });
      return ok;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  control.current = { dirty, save, discard: onDiscard };
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const go = (s: SectionId) => {
    setSection(s);
    setSeen((x) => {
      const need = s === "rooming" ? [s, "hotel" as const] : [s];
      return need.every((n) => x.has(n)) ? x : new Set([...x, ...need]);
    });
  };

  if (d.error)
    return (
      <aside className="ws-panel">
        <PanelTop title="تفاصيل الحجز" onClose={onClose} />
        <div className="p-4">
          <ErrorBox error={d.error} />
          <button type="button" className="ws-btn mt-3" onClick={() => void d.refetch()}>
            حاول تاني
          </button>
        </div>
      </aside>
    );
  if (!d.data)
    return (
      <aside className="ws-panel" aria-busy="true">
        <PanelTop title="تفاصيل الحجز" onClose={onClose} />
        <div className="ws-sk">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} />
          ))}
        </div>
      </aside>
    );
  return (
    <Loaded
      anchor={d.data}
      status={status}
      section={section}
      seen={seen}
      go={go}
      onClose={onClose}
      onFull={onFull}
      doc={doc}
      setDoc={setDoc}
      dirty={dirty}
      problem={problem}
      saving={saving}
      onSave={() => void save()}
      onDiscard={onDiscard}
    />
  );
}

function Loaded({
  anchor,
  status,
  section,
  seen,
  go,
  onClose,
  onFull,
  doc,
  setDoc,
  dirty,
  problem,
  saving,
  onSave,
  onDiscard,
}: {
  anchor: BookingDetail;
  status: { label: string; tone: Tone };
  section: SectionId;
  seen: Set<SectionId>;
  go: (s: SectionId) => void;
  onClose: () => void;
  onFull: () => void;
  doc: DocRequest | null;
  setDoc: (d: DocRequest | null) => void;
  dirty: number;
  problem: string | null;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const { members, loading } = useBookingMembers(anchor);
  const goRef = useRef(go);
  goRef.current = go;
  const [dockEl] = useState(() => {
    if (typeof document === "undefined") return null;
    const el = document.createElement("div");
    el.className = "ws-dock";
    return el;
  });
  const dock = useMemo(
    () => (dockEl ? { el: dockEl, open: () => goRef.current("rooming") } : null),
    [dockEl],
  );
  const live = members.filter((m): m is BookingDetail => Boolean(m));
  const money = moneyOf(live);
  const people = peopleOf(live);
  const lead = people[0]?.name ?? "";
  const updated = lastUpdate(live);
  const no = bookingNo(anchor.ref);
  const group = anchor.group && anchor.group.members.length > 1;
  const copy = (text: string, what: string) =>
    void navigator.clipboard?.writeText(text).then(
      () => toast.success(`اتنسخ ${what}`),
      () => toast.error("تعذر النسخ"),
    );
  const printVoucher = () => setDoc({ kind: "voucher", ...(group ? { whole: true } : {}) });

  return (
    <aside className="ws-panel" aria-label={`تفاصيل الحجز ${no}`}>
      <PanelTop
        title={
          <>
            تفاصيل الحجز <span className="num">{no}</span>
          </>
        }
        updated={updated}
        onClose={onClose}
        actions={
          <>
            <button
              type="button"
              className="ws-btn sm"
              onClick={printVoucher}
              title="طباعة الفاوتشر"
            >
              <Printer aria-hidden /> طباعة
            </button>
            <DropdownMenu dir="rtl">
              <DropdownMenuTrigger asChild>
                <button type="button" className="ws-ico" aria-label="إجراءات أكتر">
                  <MoreHorizontal />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                <DropdownMenuItem onSelect={onFull}>
                  <Maximize2 className="size-4" /> تعديل كامل
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => copy(no, "رقم الحجز")}>
                  <Copy className="size-4" /> نسخ رقم الحجز
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => copy(copyText(live, anchor.ref), "بيانات الحجز")}>
                  <ClipboardCopy className="size-4" /> نسخ بيانات الحجز
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => setDoc({ kind: "quote", ...(group ? { whole: true } : {}) })}
                >
                  <FileText className="size-4" /> عرض سعر
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => setDoc({ kind: "invoice", ...(group ? { whole: true } : {}) })}
                >
                  <FileText className="size-4" /> بيان حساب
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <div className="ws-sum">
        <div className="ws-tile">
          <span className="ic">
            <Copy aria-hidden />
          </span>
          <span className="tx">
            <small>رقم الحجز</small>
            <b className="num">{no}</b>
          </span>
          <button
            type="button"
            className="ws-ico sm"
            aria-label="انسخ رقم الحجز"
            onClick={() => copy(no, "رقم الحجز")}
          >
            <Copy />
          </button>
        </div>
        <div className="ws-tile">
          <span className="ic">
            <Users aria-hidden />
          </span>
          <span className="tx">
            <small>حجز تابع لـ</small>
            <b className="cut" title={anchor.customer.name}>
              {anchor.customer.name}
            </b>
          </span>
        </div>
        <div className="ws-tile">
          <span className="ic">
            <UserRound aria-hidden />
          </span>
          <span className="tx">
            <small>العميل</small>
            <b className="cut" title={lead}>
              {lead || <span className="muted">مفيش اسم لسه</span>}
            </b>
          </span>
        </div>
        <div className="ws-tile">
          <span className="ic">
            <AlertTriangle aria-hidden />
          </span>
          <span className="tx">
            <small>الحالة</small>
            <span className={`ws-badge ${status.tone}`}>{status.label}</span>
          </span>
        </div>
        <div className="ws-tile">
          <span className="ic">
            <Banknote aria-hidden />
          </span>
          <span className="tx">
            <small>إجمالي الحجز</small>
            <b className="num">
              {Object.entries(money).map(([c, v]) => (
                <span key={c} className="block">
                  {formatMoney(v.due, c)}
                </span>
              ))}
            </b>
          </span>
        </div>
      </div>

      <div className="ws-body">
        <div className="ws-side">
          <nav className="ws-nav" aria-label="أقسام الحجز">
            {SECTIONS.map((s) => {
              const Icon = ICON[s.id];
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={section === s.id ? "page" : undefined}
                  onClick={() => go(s.id)}
                >
                  <Icon aria-hidden /> {s.label}
                </button>
              );
            })}
          </nav>
          <div className="ws-quick">
            <b>إجراءات سريعة</b>
            <button type="button" className="ws-btn line" onClick={onFull}>
              <Maximize2 aria-hidden /> تعديل كامل
            </button>
            <button type="button" className="ws-btn line" onClick={() => go("docs")}>
              <Printer aria-hidden /> إصدار مستند
            </button>
            <button
              type="button"
              className="ws-btn line"
              onClick={() => copy(copyText(live, anchor.ref), "بيانات الحجز")}
            >
              <ClipboardCopy aria-hidden /> نسخ بيانات الحجز
            </button>
          </div>
        </div>

        <RoomingDock.Provider value={dock}>
          <div className="ws-content">
            {loading && (
              <p className="ws-note">
                <Loader2 className="animate-spin" aria-hidden /> بنجيب باقي خدمات الحجز…
              </p>
            )}
            <Part on={section === "overview"} seen={seen.has("overview")}>
              <Overview
                anchor={anchor}
                live={live}
                lead={lead}
                people={people.length}
                status={status}
                go={go}
              />
            </Part>
            <Part on={section === "hotel"} seen={seen.has("hotel")}>
              <HotelPart live={live} />
            </Part>
            <Part on={section === "rooming"} seen={seen.has("rooming")}>
              <RoomingPart live={live} onFull={onFull} />
            </Part>
            <Part on={section === "pay"} seen={seen.has("pay")}>
              <PayPart anchor={anchor} live={live} />
            </Part>
            <Part on={section === "people"} seen={seen.has("people")}>
              <PeoplePart anchor={anchor} live={live} />
            </Part>
            <Part on={section === "docs"} seen={seen.has("docs")}>
              <DocsPart live={live} setDoc={setDoc} />
            </Part>
            <Part on={section === "log"} seen={seen.has("log")}>
              <LogPart anchor={anchor} live={live} />
            </Part>
          </div>
        </RoomingDock.Provider>
      </div>

      <footer className="ws-foot">
        <span className={dirty ? "ws-dirty" : "muted"}>
          {dirty
            ? `فيه ${dirty} تعديل ما اتحفظش${problem ? ` — ${problem}` : ""}`
            : "التعديلات بتتحفظ بزرار «حفظ التعديلات»؛ الدفع والتسكين والمستندات بيتحفظوا من مكانهم."}
        </span>
        <span className="acts">
          <button type="button" className="ws-btn" disabled={!dirty || saving} onClick={onDiscard}>
            <Undo2 aria-hidden /> تراجع
          </button>
          <button type="button" className="ws-btn pri" disabled={!dirty || saving} onClick={onSave}>
            {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Save aria-hidden />} حفظ
            التعديلات
            {dirty ? ` (${dirty})` : ""}
          </button>
        </span>
      </footer>

      {doc &&
        (doc.whole &&
        group &&
        (doc.kind === "quote" || doc.kind === "invoice" || doc.kind === "voucher") ? (
          <GroupDocDialog
            ids={anchor.group!.members.map((m) => m.reservation_id)}
            kind={doc.kind}
            onClose={() => setDoc(null)}
          />
        ) : (
          <DocumentDialog b={anchor} doc={doc} group={live} onClose={() => setDoc(null)} />
        ))}
    </aside>
  );
}

function PanelTop({
  title,
  updated,
  onClose,
  actions,
}: {
  title: ReactNode;
  updated?: string;
  onClose: () => void;
  actions?: ReactNode;
}) {
  return (
    <div className="ws-top">
      <h2>
        <FileText aria-hidden /> {title}
      </h2>
      <span className="acts">
        {updated && (
          <span className="muted ws-upd">
            <Clock aria-hidden /> آخر تعديل: {dateTimeAr(updated)}
          </span>
        )}
        {actions}
        <button type="button" className="ws-ico" aria-label="اقفل التفاصيل" onClick={onClose}>
          <X />
        </button>
      </span>
    </div>
  );
}

/** a part is mounted the first time it is opened, then only hidden (what was typed in it stays) */
function Part({ on, seen, children }: { on: boolean; seen: boolean; children: ReactNode }) {
  if (!seen) return null;
  return <div hidden={!on}>{children}</div>;
}

function Head({
  icon: Icon,
  title,
  sub,
  children,
}: {
  icon: typeof Hotel;
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <div className="ws-head">
      <span className="ic">
        <Icon aria-hidden />
      </span>
      <span className="tx">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ 1. overview
function Overview({
  anchor,
  live,
  lead,
  people,
  status,
  go,
}: {
  anchor: BookingDetail;
  live: BookingDetail[];
  lead: string;
  people: number;
  status: { label: string; tone: Tone };
  go: (s: SectionId) => void;
}) {
  const st = stayOf(live);
  const money = moneyOf(live);
  const firstHotel = live.find(
    (m) => (m.kind === "hotel" || m.service?.kind === "hotel") && m.stage !== "cancelled",
  );
  const cover = firstHotel ? coverUrl(firstHotel.hotel?.cover_path) : null;
  const pay = Object.values(money).reduce((a, v) => a + v.left, 0);
  return (
    <div className="ws-sec">
      <Head
        icon={LayoutDashboard}
        title="نظرة عامة على الحجز"
        sub="ملخص سريع لبيانات الحجز والإقامة والحالة المالية."
      />
      {firstHotel && (
        <div className="ws-card ws-hotel">
          {cover ? (
            <img src={cover} alt="" className="ph" />
          ) : (
            <span className="ph none" aria-hidden>
              <Hotel />
            </span>
          )}
          <span className="tx">
            <b>{memberTitle(firstHotel)}</b>
            {firstHotel.hotel?.address && (
              <small>
                <MapPin aria-hidden /> {firstHotel.hotel.address}
              </small>
            )}
            {st.hotels > 1 && <small>+ {st.hotels - 1} فترة / فندق تاني في الحجز</small>}
          </span>
          <button type="button" className="ws-btn sm" onClick={() => go("hotel")}>
            <Pencil aria-hidden /> تعديل
          </button>
        </div>
      )}
      <div className="ws-facts">
        <Fact icon={CalendarDays} label="الدخول" value={st.start ? dateAr(st.start) : "—"} />
        <Fact icon={DoorOpen} label="الخروج" value={st.end ? dateAr(st.end) : "—"} />
        <Fact icon={Moon} label="الليالي" value={st.nights ? String(st.nights) : "—"} />
        <Fact icon={BedDouble} label="الغرف" value={st.rooms ? String(st.rooms) : "—"} />
        <Fact icon={Users} label="النزلاء (بالأسماء)" value={people ? String(people) : "—"} />
      </div>
      {Object.entries(money).map(([c, v]) => (
        <div key={c} className="ws-money">
          <div className="ws-card">
            <small>الإجمالي</small>
            <b className="num">{formatMoney(v.due, c)}</b>
          </div>
          <div className="ws-card good">
            <small>المدفوع</small>
            <b className="num">{formatMoney(v.paid, c)}</b>
          </div>
          <div className={`ws-card ${v.left > 0 ? "bad" : "good"}`}>
            <small>{v.left < 0 ? "زيادة للعميل" : "المتبقي"}</small>
            <b className="num">{formatMoney(Math.abs(v.left), c)}</b>
          </div>
        </div>
      ))}
      <dl className="ws-kv">
        <dt>الحالة</dt>
        <dd>
          <span className={`ws-badge ${status.tone}`}>{status.label}</span>
        </dd>
        <dt>الدفع</dt>
        <dd>{pay > 0.005 ? "عليه باقي" : pay < -0.005 ? "دافع زيادة" : "خالص"}</dd>
        <dt>العميل</dt>
        <dd>{lead || "—"}</dd>
        <dt>المسؤول</dt>
        <dd>
          <OwnerAssign b={anchor} />
        </dd>
        <dt>اتعمل</dt>
        <dd>
          {dateTimeAr(anchor.created_at)}
          {(anchor.creator_name ?? anchor.created_by_name)
            ? ` · ${anchor.creator_name ?? anchor.created_by_name}`
            : ""}
        </dd>
      </dl>
      <div className="ws-card ws-list">
        <b>خدمات الحجز ({live.length})</b>
        <ul>
          {live.map((m) => (
            <li key={m.reservation_id}>
              <span className="tx">
                <span className="cut">{memberTitle(m) || m.ref}</span>
                <small className="num">
                  {m.ref} · {dateAr(m.check_in)}
                  {m.check_out && m.check_out !== m.check_in ? ` → ${dateAr(m.check_out)}` : ""}
                </small>
              </span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${STAGE_CHIP[m.stage] ?? ""}`}>
                {STAGE_LABEL[m.stage] ?? m.stage}
              </span>
              <b className="num">{formatMoney(m.due, m.currency)}</b>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Hotel; label: string; value: string }) {
  return (
    <div className="ws-card ws-fact">
      <Icon aria-hidden />
      <small>{label}</small>
      <b className="num">{value}</b>
    </div>
  );
}

// ------------------------------------------------------------------ 2. hotel & stay (the booking page's own cards)
function HotelPart({ live }: { live: BookingDetail[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const blocks = followBlocks(live);
  const hotels = blocks.filter((b) => isStackable(b[0]!));
  const rest = blocks.filter((b) => !isStackable(b[0]!));
  const all = [...hotels, ...rest];
  const keyOf = (blk: BookingDetail[]) => blk[0]!.reservation_id;
  const [tab, setTab] = useState<string>(() => (all[0] ? keyOf(all[0]) : ""));
  const current = all.some((b) => keyOf(b) === tab) ? tab : all[0] ? keyOf(all[0]) : "";
  const pick = (k: string) => {
    setTab(k);
  };
  const card = (m: BookingDetail, stacked: boolean) => (
    <FollowServiceCard
      key={m.reservation_id}
      embedded={stacked}
      d={m}
      siblings={
        ["awaiting", "hotel_confirmation"].includes(m.stage) ? samePeriodsWaiting(m, live) : []
      }
      open={open === m.reservation_id}
      onToggle={() => setOpen((o) => (o === m.reservation_id ? null : m.reservation_id))}
    />
  );
  const render = (blk: BookingDetail[]) => {
    const stacked = blk.length > 1 || isStackable(blk[0]!);
    return stacked ? (
      <FollowHotelGroup
        key={blk[0]!.reservation_id}
        members={blk}
        children={blk.map((m) => card(m, true))}
      />
    ) : (
      card(blk[0]!, false)
    );
  };
  return (
    <div className="ws-sec">
      <Head
        icon={BedDouble}
        title="الفندق والإقامة"
        sub="نفس كروت صفحة الحجز: عدّل الفندق والتواريخ والغرف والسعر، والحفظ بزرار «حفظ التعديلات» تحت."
      />
      {all.length === 0 && <p className="ws-empty">مفيش خدمات في الحجز ده.</p>}
      {all.length > 1 && (
        <div className="ws-subtabs" role="tablist" aria-label="خدمات الحجز">
          {all.map((blk) => {
            const k = keyOf(blk);
            const m = blk[0]!;
            const hotel = isStackable(m);
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={k === current}
                onClick={() => pick(k)}
              >
                {hotel ? <BedDouble aria-hidden /> : <Send aria-hidden />}
                <span className="cut">{memberTitle(m) || m.ref}</span>
                {blk.length > 1 && <small className="num">{blk.length} فترات</small>}
                {m.stage === "cancelled" && <small>ملغي</small>}
              </button>
            );
          })}
        </div>
      )}
      {all.map((blk) => {
        const k = keyOf(blk);
        return (
          <div key={k} hidden={k !== current}>
            {render(blk)}
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ 3. rooming
function RoomingPart({ live, onFull }: { live: BookingDetail[]; onFull: () => void }) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const [typing, setTyping] = useState(false);
  const hotels = live.filter(
    (m) => (m.kind === "hotel" || m.service?.kind === "hotel") && m.stage !== "cancelled",
  );
  const editable = allows("hotel_bookings.manage") ? hotels.filter(canAmendHotel) : [];
  const readOnly = hotels.filter((m) => !editable.includes(m));
  const dock = useContext(RoomingDock);
  const host = useCallback(
    (n: HTMLDivElement | null) => {
      if (n && dock && dock.el.parentNode !== n) n.appendChild(dock.el);
    },
    [dock],
  );
  return (
    <div className="ws-sec">
      <Head
        icon={Users}
        title="التسكين"
        sub="شيت التسكين للحجز كله: نزّله للعميل، ارفعه، أو اكتب الأسماء هنا."
      >
        {editable.length > 0 && (
          <button type="button" className="ws-btn sm pri" onClick={() => setTyping(true)}>
            <Pencil aria-hidden /> اكتب الأسماء
          </button>
        )}
      </Head>
      {hotels.length === 0 ? (
        <p className="ws-empty">مفيش فنادق في الحجز ده — مفيش تسكين.</p>
      ) : (
        <>
          <GroupRoomingPanel
            members={live}
            onAddLines={() =>
              toast.info(
                "الغرف دي على تواريخ مش في الحجز — كمّلها من «تعديل كامل» → «ضيف خدمة على الحجز».",
                {
                  action: { label: "تعديل كامل", onClick: onFull },
                },
              )
            }
          />
          {editable.length > 0 && <div ref={host} className="ws-dock-host" />}
          {readOnly.map((m) => {
            const rooms = m.kind === "hotel" ? m.rooms : (m.ext_rooms ?? []);
            return (
              <div key={m.reservation_id} className="ws-card ws-rooms">
                <b>
                  {memberTitle(m)}{" "}
                  <small className="num">
                    {dateAr(m.check_in)} → {dateAr(m.check_out)}
                  </small>
                </b>
                {rooms.length === 0 ? (
                  <p className="muted">مفيش غرف متسجلة.</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th>الغرفة</th>
                        <th>اسم المستلم</th>
                        <th>التليفون</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rooms.flatMap((r) =>
                        Array.from({ length: Number(r.qty) || 0 }, (_, i) => (
                          <tr key={`${r.room_type_id}-${i}`}>
                            <td>
                              {r.name || r.code} <span className="muted num">#{i + 1}</span>
                            </td>
                            <td>{r.guest_names[i] || <span className="ws-miss">ناقص</span>}</td>
                            <td className="num">{r.guest_phones?.[i] || "—"}</td>
                          </tr>
                        )),
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
        </>
      )}
      {typing && (
        <RoomingTyping
          members={editable}
          onClose={() => setTyping(false)}
          onSaved={() => void qc.invalidateQueries({ queryKey: hbKeys.all })}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 4. payment & finance
type PayFold = "account" | "pay" | "supplier";

/** a part that opens and folds; mounted the first time it opens, then only hidden */
function Fold({
  title,
  hint,
  bad,
  open,
  seen,
  onToggle,
  children,
}: {
  title: string;
  hint?: string;
  bad?: boolean;
  open: boolean;
  seen: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className={`ws-fold ${open ? "on" : ""}`}>
      <button type="button" className="ws-fold-h" aria-expanded={open} onClick={onToggle}>
        <ChevronDown aria-hidden />
        <b>{title}</b>
        {hint && <small className={bad ? "bad" : "muted"}>{hint}</small>}
      </button>
      {seen && <div hidden={!open}>{children}</div>}
    </section>
  );
}

function PayPart({ anchor, live }: { anchor: BookingDetail; live: BookingDetail[] }) {
  const { allows } = useAuth();
  const money = moneyOf(live);
  const canAsk = allows("hotel_bookings.manage");
  const deposits = useQuery({
    ...depositStatusQuery(live.map((m) => m.reservation_id)),
    enabled: canAsk && live.length > 0,
  });
  const [deposit, setDeposit] = useState<{ s: DepositStatus; title: string } | null>(null);
  const extras = live.flatMap((m) =>
    (m.addons?.extras ?? []).map((x) => ({ ...x, currency: m.currency })),
  );
  const [open, setOpen] = useState<PayFold | null>("account");
  const [seenFold, setSeenFold] = useState<Set<PayFold>>(() => new Set(["account"]));
  const toggle = (f: PayFold) => {
    setOpen((o) => (o === f ? null : f));
    setSeenFold((x) => (x.has(f) ? x : new Set(x).add(f)));
  };
  const leftText = Object.entries(money)
    .filter(([, v]) => v.left > 0)
    .map(([c, v]) => formatMoney(v.left, c))
    .join(" + ");
  const discounts = live
    .filter((m) => Number(m.addons?.customer_discount) > 0)
    .map((m) => ({
      amount: Number(m.addons!.customer_discount),
      currency: m.currency,
      ref: m.ref,
    }));
  return (
    <div className="ws-sec">
      <Head
        icon={Wallet}
        title="الدفع والمالية"
        sub="الأرقام من الحجز نفسه — الدفع والمواعيد بيتحفظوا من هنا على طول."
      />
      <Fold
        title="تفاصيل الحساب"
        hint={leftText ? `الباقي ${leftText}` : "خالص"}
        bad={Boolean(leftText)}
        open={open === "account"}
        seen={seenFold.has("account")}
        onToggle={() => toggle("account")}
      >
        <div className="ws-break">
          <table>
            <thead>
              <tr>
                <th>الخدمة</th>
                <th>الإجمالي</th>
                <th>المدفوع</th>
                <th>المتبقي</th>
              </tr>
            </thead>
            <tbody>
              {live.map((m) => (
                <tr key={m.reservation_id} className={m.stage === "cancelled" ? "off" : ""}>
                  <td>
                    <span className="cut">{memberTitle(m) || m.ref}</span>
                    <small className="muted num">
                      {m.ref}
                      {m.stage === "cancelled" ? " · ملغي" : ""}
                    </small>
                  </td>
                  <td className="num">{formatMoney(m.due, m.currency)}</td>
                  <td className="num good">{formatMoney(m.paid, m.currency)}</td>
                  <td className={`num ${m.outstanding > 0 ? "bad" : ""}`}>
                    {formatMoney(m.outstanding, m.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {Object.entries(money).map(([c, v]) => (
                <tr key={c}>
                  <td>الإجمالي ({c})</td>
                  <td className="num">{formatMoney(v.due, c)}</td>
                  <td className="num good">{formatMoney(v.paid, c)}</td>
                  <td className={`num ${v.left > 0 ? "bad" : ""}`}>{formatMoney(v.left, c)}</td>
                </tr>
              ))}
            </tfoot>
          </table>
          {(extras.length > 0 || discounts.length > 0) && (
            <p className="muted ws-note">
              {extras.length > 0 && (
                <>
                  الإضافات:{" "}
                  {extras.map((x) => `${x.name} ${formatMoney(x.sell, x.currency)}`).join("، ")}
                  .{" "}
                </>
              )}
              {discounts.length > 0 && (
                <>
                  خصم للعميل: {discounts.map((x) => formatMoney(x.amount, x.currency)).join("، ")}.
                </>
              )}
            </p>
          )}
        </div>
      </Fold>
      <Fold
        title="الدفع"
        hint="اللي اتدفع · اللي لسه ومواعيده · سجّل دفعة"
        open={open === "pay"}
        seen={seenFold.has("pay")}
        onToggle={() => toggle("pay")}
      >
        <FollowPay anchor={anchor} members={live} />
      </Fold>
      {canAsk && (
        <Fold
          title="التحويل للمورد"
          hint="اطلب تحويل للمورد على الخدمة"
          open={open === "supplier"}
          seen={seenFold.has("supplier")}
          onToggle={() => toggle("supplier")}
        >
          <div className="ws-list">
            {!deposits.data ? (
              <p className="muted">
                {deposits.error ? "تعذر تحميل حالة التحويل للموردين." : "بنجيب حالة التحويل…"}
              </p>
            ) : (
              <ul>
                {live.map((m) => {
                  const s = deposits.data.get(m.reservation_id);
                  const btn = depositButton(s);
                  if (!s || !btn.label) return null;
                  return (
                    <li key={m.reservation_id}>
                      <span className="tx">
                        <span className="cut">{memberTitle(m) || m.ref}</span>
                        <small>
                          {s.supplier ?? "المورد"}
                          {s.room > 0 ? ` · مستحق له ${formatMoney(s.room, s.currency)}` : ""}
                          {s.due ? ` · آخر ميعاد ${dateAr(s.due)}` : ""}
                        </small>
                      </span>
                      {btn.can ? (
                        <button
                          type="button"
                          className="ws-btn sm pri"
                          onClick={() => setDeposit({ s, title: memberTitle(m) })}
                        >
                          <Send aria-hidden /> طلب تحويل
                        </button>
                      ) : (
                        <span
                          className={`ws-badge ${btn.tone === "done" ? "ok" : btn.tone === "wait" ? "wait" : "off"}`}
                        >
                          {btn.label}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Fold>
      )}
      {deposit && (
        <QuickDepositDialog s={deposit.s} title={deposit.title} onClose={() => setDeposit(null)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 5. customer & people
function PeoplePart({ anchor, live }: { anchor: BookingDetail; live: BookingDetail[] }) {
  const { allows } = useAuth();
  const qc = useQueryClient();
  const [typing, setTyping] = useState(false);
  const people = peopleOf(live);
  const hotels = live.filter(
    (m) => (m.kind === "hotel" || m.service?.kind === "hotel") && m.stage !== "cancelled",
  );
  const editable = allows("hotel_bookings.manage") ? hotels.filter(canAmendHotel) : [];
  const services = live.filter(
    (m) => m.kind !== "hotel" && m.service?.kind !== "hotel" && m.stage !== "cancelled",
  );
  const c = anchor.customer;
  return (
    <div className="ws-sec">
      <Head icon={UserRound} title="العميل والمرافقون" />
      <div className="ws-card ws-cust">
        <span className="ic">
          <Users aria-hidden />
        </span>
        <span className="tx">
          <small>حجز تابع لـ</small>
          <b>
            <CustomerLink id={c.id} name={c.name} newTab />
          </b>
          <small className="num">
            {c.code}
            {c.phone ? ` · ${c.phone}` : ""}
          </small>
        </span>
        <span className={`ws-badge ${c.mode === "credit" ? "info" : "off"}`}>
          {c.mode === "credit" ? "كريديت" : "كاش"}
        </span>
      </div>
      <div className="ws-card ws-list">
        <b>
          العميل والمرافقين ({people.length})
          {editable.length > 0 && (
            <button type="button" className="ws-btn sm pri" onClick={() => setTyping(true)}>
              <Pencil aria-hidden /> اكتب / عدّل الأسماء
            </button>
          )}
        </b>
        {people.length === 0 ? (
          <p className="muted">مفيش أسماء متسجلة على الحجز لسه.</p>
        ) : (
          <ul>
            {people.map((p, i) => (
              <li key={`${p.name}-${i}`}>
                <span className="tx">
                  <span>
                    {p.name} {i === 0 && <span className="ws-badge info">العميل</span>}
                  </span>
                  <small>{p.where}</small>
                </span>
                {p.phone && (
                  <a href={`tel:${p.phone}`} className="num ws-link">
                    {p.phone}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="muted ws-note">
          أسماء الفنادق من «اكتب / عدّل الأسماء» (أو شيت التسكين)؛ أسماء النقل والطيران والخدمات من
          كارت الخدمة في «الفندق والإقامة».
          {services.length > 0 ? ` (${services.length} خدمة)` : ""}
        </p>
      </div>
      {typing && (
        <RoomingTyping
          members={editable}
          onClose={() => setTyping(false)}
          onSaved={() => void qc.invalidateQueries({ queryKey: hbKeys.all })}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 6. documents
function DocsPart({ live, setDoc }: { live: BookingDetail[]; setDoc: (d: DocRequest) => void }) {
  const [one, setOne] = useState<{ b: BookingDetail; doc: DocRequest } | null>(null);
  const shown = live.filter((m) => m.stage !== "cancelled");
  const anchorDocs = shown[0] ?? live[0];
  const members = useMemo(() => shown, [shown]);
  return (
    <div className="ws-sec">
      <Head
        icon={FileText}
        title="المستندات"
        sub="الفاوتشر وعرض السعر وبيان الحساب والإيصالات — نفس مستندات صفحة الحجز."
      />
      {anchorDocs ? (
        <DocumentsBar b={anchorDocs} onOpen={setDoc} />
      ) : (
        <p className="ws-empty">مفيش خدمات.</p>
      )}
      {members.length > 1 && (
        <div className="ws-card ws-list">
          <b>مستندات كل خدمة لوحدها</b>
          <ul>
            {members.map((m) => (
              <li key={m.reservation_id}>
                <span className="tx">
                  <span className="cut">{memberTitle(m) || m.ref}</span>
                  <small className="num">{m.ref}</small>
                </span>
                <span className="acts">
                  <button
                    type="button"
                    className="ws-btn sm"
                    onClick={() => setOne({ b: m, doc: { kind: "voucher" } })}
                  >
                    فاوتشر
                  </button>
                  <button
                    type="button"
                    className="ws-btn sm"
                    onClick={() => setOne({ b: m, doc: { kind: "invoice" } })}
                  >
                    بيان حساب
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {one && <DocumentDialog b={one.b} doc={one.doc} onClose={() => setOne(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ 7. notes & log
const LOG_FIRST = 5;

function LogPart({ anchor, live }: { anchor: BookingDetail; live: BookingDetail[] }) {
  const log = mergedLog(live);
  const many = live.length > 1;
  const [all, setAll] = useState(false);
  const rows = all ? log : log.slice(0, LOG_FIRST);
  return (
    <div className="ws-sec">
      <Head
        icon={History}
        title="الملاحظات والسجل"
        sub="النقاش على الحجز، وكل اللي حصل في خدماته بالترتيب."
      />
      {anchor.notes && (
        <div className="ws-card">
          <small className="muted">ملاحظات الحجز</small>
          <p style={{ whiteSpace: "pre-line" }}>{anchor.notes}</p>
        </div>
      )}
      <BookingThread reservationId={anchor.reservation_id} />
      <div className="ws-card ws-log">
        <b>سجل الحجز ({log.length})</b>
        {log.length === 0 ? (
          <p className="muted">مفيش أحداث متسجلة.</p>
        ) : (
          <ol>
            {rows.map((e, i) => (
              <li key={`${e.ref}-${e.at}-${i}`}>
                <span className="dot" aria-hidden />
                <span className="tx">
                  <span>
                    {EVENT_TEXT[e.event] ?? e.event}
                    {eventNote(e.reason) && <span className="muted"> — {eventNote(e.reason)}</span>}
                  </span>
                  <small>
                    {e.by ?? "النظام"} · {dateTimeAr(e.at)}
                    {many ? <span className="num"> · {e.ref}</span> : null}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        )}
        {log.length > LOG_FIRST && (
          <button type="button" className="ws-btn sm ghost" onClick={() => setAll((x) => !x)}>
            {all ? "اعرض آخر 5 بس" : `اعرض الكل (${log.length})`}
          </button>
        )}
      </div>
    </div>
  );
}
