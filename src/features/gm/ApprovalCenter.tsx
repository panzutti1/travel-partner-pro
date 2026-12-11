// «مركز الموافقات» = «كل اللي مستنيك» (owner 2026-11-30): a copy of the owner's reference screenshot — title,
// four KPI cards, the details panel on the right from the KPI row down, the requests table in the middle and the
// categories on the left. Every figure is real; every decision goes through the queue's existing RPC (the
// complex ones — fees, refunds — open the queue's own card). Approving never pays anything by itself.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlarmClock,
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  BarChart3,
  BookCheck,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Database,
  DoorOpen,
  ExternalLink,
  FileText,
  Filter,
  HelpCircle,
  Inbox,
  Layers,
  LogOut,
  Maximize2,
  PencilLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Undo2,
  User,
  Users,
  Vault,
  X,
  ScrollText,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ErrorBox, Loading } from "@/components/app/ui";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { dateTimeAr } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { supabase } from "@/integrations/supabase/client";
import { overpaidQuery, type Overpaid } from "@/features/cancellations/api";
import { OverpaidCard } from "@/features/cancellations/OverpaidCard";
import { RoomNoShowCard } from "@/features/cancellations/RoomNoShowCard";
import { EarlyExitCard } from "@/features/cancellations/EarlyExitCard";
import { CancellationCard } from "@/features/cancellations/CancellationCard";
import type { Cancellation } from "@/features/cancellations/model";
import { decideCheckinEx } from "@/features/hotel-bookings/CheckinException";
import { creditApprove, priceDecide, verifyTransfer } from "@/features/hotel-bookings/api";
import {
  decideEarlyExit,
  decideRoomNoShow,
  type EarlyExitRequest,
  type RoomNoShowRequest,
} from "@/features/manifest/api";
import { decideRequest, requestsQuery, trKeys } from "@/features/transfer-requests/api";
import { detailFacts } from "./details";
import { decideBillLine, fcKeys } from "@/features/finance-controls/api";
import { decideAttendance, decideLeave, hrKeys } from "@/features/hr/api";
import { confirmCashbox } from "@/features/payments/api";
import { gmInboxQuery, gmKeys, type InboxCheck } from "./api";
import {
  chequesGmQuery,
  chequesQuery,
  chqKeys,
  confirmCheques,
  decideEarly,
  type Cheque,
} from "@/features/cheques/api";
import { ChequeActions } from "@/features/cheques/ChequeActions";
import {
  decideSupplierCheque,
  scqKeys,
  supplierChequesGmQuery,
  type SupplierCheque,
} from "@/features/cheques/supplier-api";
import { SupplierChequeActions } from "@/features/cheques/SupplierCheques";
import {
  BOOK_CATS,
  CATS,
  FIN_CATS,
  HR_CATS,
  PRIORITY_LABEL,
  STATUS_BADGE,
  catCounts,
  emptyFilters,
  filterItems,
  forScope,
  impactOf,
  kpis,
  priorityOf,
  scopeCats,
  sortItems,
  toItems,
  vsYesterday,
  type ApprovalItem,
  type CatKey,
  type Filters,
  type Priority,
  type Scope,
} from "./approvals";

// ------------------------------------------------------------------ look (the reference's own tokens)
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=Inter:wght@500;600;700&display=swap');
.vxa{--a-bg:var(--vx-bg);--a-bg2:var(--vx-bg-2);--a-card:var(--vx-surface);--a-up:var(--vx-surface-2);--a-pri:var(--vx-teal);--a-pri2:var(--vx-teal-hover);--a-line:var(--vx-line);
--a-tx:var(--vx-text);--a-tx2:var(--vx-text-2);--a-mute:var(--vx-muted);--a-good:var(--vx-success);--a-warn:var(--vx-warning);--a-bad:var(--vx-danger);--a-info:var(--vx-info);
--a-onpri:#FFFFFF;--a-good-bg:var(--vx-success-bg);--a-warn-bg:var(--vx-warning-bg);--a-bad-bg:var(--vx-danger-bg);--a-info-bg:var(--vx-info-bg);
font-family:"Cairo",var(--font-sans);color:var(--a-tx);border-radius:18px;padding:18px;background:var(--a-bg)}
.dark .vxa{--a-bg:#0F0F0F;--a-bg2:#0F0F0F;--a-card:#171717;--a-up:#1F1F1F;--a-pri:#FF6A3D;--a-pri2:#FF6A3D;--a-line:#2A2A2A;
--a-tx:#F3F3F3;--a-tx2:#9F9F9F;--a-mute:#767676;--a-good:#10B981;--a-warn:#F5B82E;--a-bad:#EF4444;--a-info:#0EA5E9;--a-onpri:#141414;
background:radial-gradient(900px 420px at 85% -10%,color-mix(in oklab,var(--a-pri) 10%,transparent),transparent 60%),radial-gradient(700px 380px at 0% 100%,color-mix(in oklab,var(--a-pri) 6%,transparent),transparent 60%),var(--a-bg)}
.vxa *{border-color:var(--a-line)}
.vxa .num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.vxa-title{display:flex;align-items:center;gap:12px;margin:0 0 16px}
.vxa-title h1{font-size:28px;font-weight:800;line-height:1.2;margin:0}
.vxa-title p{font-size:15px;color:var(--a-tx2);margin:2px 0 0}
.vxa-title .ic{color:var(--a-pri);filter:drop-shadow(0 0 8px color-mix(in oklab,var(--a-pri) 35%,transparent))}
.vxa-grid{display:grid;gap:16px;grid-template-columns:minmax(360px,30%) minmax(0,1fr);align-items:start}
.vxa-left{display:grid;gap:16px;min-width:0}
.vxa-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.vxa-kpi{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;min-height:82px;padding:14px 18px;border:1px solid var(--a-line);border-radius:14px;background:linear-gradient(180deg,var(--a-up),var(--a-card))}
.vxa-kpi .lb{font-size:15px;font-weight:700;color:var(--a-tx);margin:0}
.vxa-kpi .lb small{font-size:12px;font-weight:500;color:var(--a-tx2)}
.vxa-kpi>div{min-width:0}
.vxa-kpi .v{font-size:clamp(20px,1.7vw,28px);font-weight:700;line-height:1.15;margin:6px 0 0;overflow-wrap:anywhere}
.vxa-kpi .ic{width:34px;height:34px;flex:none}
.vxa-kpi.on{border:2px solid var(--a-pri);box-shadow:0 0 0 1px color-mix(in oklab,var(--a-pri) 25%,transparent),0 0 22px color-mix(in oklab,var(--a-pri) 25%,transparent)}
.vxa-main{display:grid;gap:16px;grid-template-columns:minmax(0,1fr) 220px;align-items:start}
.vxa-panel{border:1px solid var(--a-line);border-radius:16px;background:linear-gradient(180deg,var(--a-bg2),var(--a-bg))}
.vxa-cats{padding:14px}
.vxa-cats h2{display:flex;align-items:center;gap:8px;font-size:19px;font-weight:800;margin:2px 4px 12px}
.vxa-cats h2 svg{color:var(--a-pri)}
.vxa-cat{display:flex;width:100%;align-items:center;gap:10px;padding:8px 10px;border:1px solid transparent;border-bottom-color:var(--a-line);text-align:start;font-size:14px;font-weight:600;line-height:1.35;color:var(--a-tx);background:transparent;cursor:pointer;transition:background .15s}
.vxa-cat:hover{background:color-mix(in oklab,var(--a-pri) 6%,transparent)}
.vxa-cat .ic{color:var(--a-tx2);flex:none}
.vxa-cat .nm{flex:1;min-width:0}
.vxa-cat .ct{display:grid;place-items:center;min-width:30px;height:30px;padding:0 6px;border-radius:999px;font-size:13px;font-weight:700;background:var(--a-up);border:1px solid var(--a-line);color:var(--a-tx)}
.vxa-cat.on{border:1px solid var(--a-pri);border-radius:12px;background:linear-gradient(90deg,color-mix(in oklab,var(--a-pri) 18%,transparent),color-mix(in oklab,var(--a-pri) 6%,transparent));box-shadow:0 0 14px color-mix(in oklab,var(--a-pri) 15%,transparent)}
.vxa-cat.on .ct{background:var(--a-pri2);color:var(--a-onpri);border-color:var(--a-pri)}
.vxa-cat.on .ic{color:var(--a-pri)}
.vxa-cat.warn .ct{color:var(--a-warn)}
.vxa-table{min-width:0;padding:12px}
.vxa-filters{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
.vxa-search{position:relative;flex:1 1 220px}
.vxa-search input{width:100%;height:40px;padding:0 38px 0 12px;border:1px solid var(--a-line);border-radius:10px;background:var(--a-bg);color:var(--a-tx);font-size:14px;outline:none}
.vxa-search input:focus,.vxa-sel:focus-within{border-color:var(--a-pri)}
.vxa-search svg{position:absolute;inset-inline-start:12px;top:50%;transform:translateY(-50%);color:var(--a-tx2)}
.vxa-sel{position:relative;display:flex;align-items:center;gap:6px;height:40px;padding:0 10px;border:1px solid var(--a-line);border-radius:10px;background:var(--a-card);font-size:14px;font-weight:600;color:var(--a-tx);cursor:pointer}
.vxa-sel.on{border-color:var(--a-pri)}
.vxa-sel select,.vxa-sel input{appearance:none;background:transparent;border:0;color:inherit;font:inherit;outline:none;padding-inline-end:18px;cursor:pointer;color-scheme:dark}
.vxa-sel select option{background:var(--a-card);color:var(--a-tx)}
.vxa-sel .cv{position:absolute;inset-inline-end:8px;pointer-events:none;color:var(--a-tx2)}
.vxa-ibtn{display:grid;place-items:center;width:40px;height:40px;border:1px solid var(--a-line);border-radius:10px;background:var(--a-card);color:var(--a-pri);cursor:pointer}
.vxa-ibtn.on{border-color:var(--a-pri);background:color-mix(in oklab,var(--a-pri) 12%,transparent)}
.vxa-tbl{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;font-size:13.5px}
.vxa-tbl td{overflow-wrap:anywhere}
.vxa-tbl .rf{display:block;font-size:11.5px;color:var(--a-tx2);font-weight:500;margin-top:2px}
.vxa-tbl thead th{background:var(--a-card);color:var(--a-tx2);font-size:13px;font-weight:700;padding:11px 5px;text-align:start;white-space:normal;line-height:1.3;border-bottom:1px solid var(--a-line)}
.vxa-tbl thead th:first-child{border-start-start-radius:10px}.vxa-tbl thead th:last-child{border-start-end-radius:10px}
.vxa-tbl tbody td{padding:8px 6px;border-bottom:1px solid var(--a-line);vertical-align:middle}
.vxa-tbl td.num{white-space:nowrap;font-size:12px}

.vxa-tbl tbody tr{cursor:pointer;transition:background .15s;outline:none}
.vxa-tbl tbody tr:hover,.vxa-tbl tbody tr:focus-visible{background:color-mix(in oklab,var(--a-pri) 5%,transparent)}
.vxa-tbl tbody tr.on{background:linear-gradient(90deg,color-mix(in oklab,var(--a-pri) 16%,transparent),color-mix(in oklab,var(--a-pri) 8%,transparent));box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--a-pri) 55%,transparent)}
.vxa-tbl .ty{display:flex;align-items:center;gap:8px;font-weight:700;font-size:13.5px;line-height:1.35}
.vxa-tbl .ty svg{color:var(--a-pri);flex:none}
.vxa-tbl .who b{display:block;font-weight:700}
.vxa-tbl .who span{display:block;font-size:12px;color:var(--a-tx2)}
.vxa-tbl .amt{font-weight:700;white-space:nowrap;font-size:12.5px !important}
.vxa-chk{display:grid;place-items:center;width:20px;height:20px;border:1.5px solid var(--a-tx2);border-radius:5px}
.vxa-chk.on{background:var(--a-pri2);border-color:var(--a-pri);color:var(--a-onpri)}
.vxa-badge{display:inline-flex;align-items:center;justify-content:center;min-width:44px;height:24px;padding:0 8px;border-radius:999px;font-size:12px;font-weight:700;border:1px solid;white-space:nowrap}
.vxa-badge.bad{color:var(--a-bad);background:var(--a-bad-bg);border-color:color-mix(in oklab,var(--a-bad) 45%,transparent)}
.dark .vxa-badge.bad{color:#FCA5A5;background:rgba(239,68,68,.16);border-color:rgba(239,68,68,.55)}
.vxa-badge.warn{color:var(--a-warn);background:var(--a-warn-bg);border-color:color-mix(in oklab,var(--a-warn) 45%,transparent)}
.dark .vxa-badge.warn{color:#FCD34D;background:rgba(245,184,46,.15);border-color:rgba(245,184,46,.6)}
.vxa-badge.good{color:var(--a-good);background:var(--a-good-bg);border-color:color-mix(in oklab,var(--a-good) 45%,transparent)}
.dark .vxa-badge.good{color:#6EE7B7;background:rgba(16,185,129,.15);border-color:rgba(16,185,129,.55)}
.vxa-badge.info{color:var(--a-info);background:var(--a-info-bg);border-color:color-mix(in oklab,var(--a-info) 45%,transparent)}
.dark .vxa-badge.info{color:#7DD3FC;background:rgba(14,165,233,.15);border-color:rgba(14,165,233,.55)}
.vxa-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:14px 6px 4px;font-size:14px;color:var(--a-tx2)}
.vxa-pages{display:flex;align-items:center;gap:6px}
.vxa-pages button{display:grid;place-items:center;min-width:34px;height:34px;padding:0 6px;border-radius:9px;border:1px solid transparent;background:transparent;color:var(--a-tx);font-weight:600;cursor:pointer}
.vxa-pages button:hover:not(:disabled){border-color:var(--a-line);background:var(--a-card)}
.vxa-pages button.on{background:var(--a-pri);color:var(--a-onpri);box-shadow:0 0 12px color-mix(in oklab,var(--a-pri) 40%,transparent)}
.vxa-pages button:disabled{opacity:.35;cursor:default}
.vxa-det{display:flex;flex-direction:column;position:sticky;top:4.5rem;max-height:calc(100dvh - 5.5rem);overflow:hidden}
.vxa-det-h{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--a-line)}
.vxa-det-h h2{display:flex;align-items:center;gap:8px;font-size:19px;font-weight:800;margin:0}
.vxa-det-h h2 svg{color:var(--a-pri)}
.vxa-det-h button{color:var(--a-tx2);background:none;border:0;cursor:pointer}
.vxa-det-b{flex:1;overflow-y:auto;padding:14px 16px;display:grid;gap:14px;align-content:start}
.vxa-head{display:flex;align-items:flex-start;gap:10px}
.vxa-head .ic{color:var(--a-pri);flex:none;margin-top:4px}
.vxa-head h3{font-size:19px;font-weight:800;margin:0;line-height:1.35}
.vxa-head .rf{font-size:13px;color:var(--a-tx2);margin:0}
.vxa-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.vxa-fact{display:flex;align-items:center;gap:8px;min-width:0;padding:9px 10px;border:1px solid var(--a-line);border-radius:10px;background:var(--a-card)}
.vxa-fact svg{color:var(--a-pri);flex:none}
.vxa-fact small{display:block;font-size:12px;color:var(--a-tx2)}
.vxa-fact>div{min-width:0}
.vxa-fact b{display:block;font-size:14px;font-weight:700;line-height:1.4;overflow-wrap:anywhere}
.vxa-sec h4{display:flex;align-items:center;gap:6px;font-size:16px;font-weight:800;margin:0 0 8px}
.vxa-sec h4 svg{color:var(--a-pri)}
.vxa-box{padding:10px 12px;border:1px solid var(--a-line);border-radius:10px;background:var(--a-card);font-size:14px;line-height:1.7;white-space:pre-line;max-height:9rem;overflow-y:auto}
.vxa-impact{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);border:1px solid var(--a-line);border-radius:10px;background:var(--a-card)}
.vxa-impact div{padding:10px 12px;text-align:center}
.vxa-impact div+div{border-inline-start:1px solid var(--a-line)}
.vxa-impact small{display:block;font-size:12px;color:var(--a-tx2)}
.vxa-impact b{display:block;font-size:17px;font-weight:700;margin-top:2px}
.vxa-impact b.good{color:var(--a-good)}.vxa-impact b.bad{color:var(--a-bad)}
.vxa-hist{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid var(--a-line);border-radius:10px;background:var(--a-card)}
.vxa-hist .dot{width:14px;height:14px;margin-top:4px;border-radius:50%;background:var(--a-pri);box-shadow:0 0 0 4px color-mix(in oklab,var(--a-pri) 20%,transparent),0 0 12px color-mix(in oklab,var(--a-pri) 60%,transparent);flex:none}
.vxa-hist b{display:block;font-size:14px}
.vxa-hist small{font-size:13px;color:var(--a-tx2)}
.vxa-link{display:inline-flex;align-items:center;gap:4px;font-size:13px;color:var(--a-pri);background:none;border:0;cursor:pointer;padding:0;margin-top:6px}
.vxa-note{width:100%;min-height:72px;padding:10px 12px;border:1px solid var(--a-line);border-radius:10px;background:var(--a-bg);color:var(--a-tx);font:inherit;font-size:14px;resize:vertical;outline:none}
.vxa-note:focus{border-color:var(--a-pri)}
.vxa-acts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:14px 16px;border-top:1px solid var(--a-line)}
.vxa-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:0;overflow:hidden;height:46px;padding:0 8px;white-space:nowrap;border-radius:10px;font-size:15px;font-weight:800;cursor:pointer;border:1px solid;transition:filter .15s,transform .05s}
.vxa-btn:active:not(:disabled){transform:translateY(1px)}
.vxa-btn:disabled{opacity:.4;cursor:not-allowed}
.vxa-btn.ok{background:var(--a-pri);border-color:var(--a-pri);color:#fff}
.dark .vxa-btn.ok{background:linear-gradient(180deg,#FF6A3D,#FF6A3D);border-color:var(--a-pri);color:#171717}
.vxa-btn.ok:hover:not(:disabled){filter:brightness(1.08)}
.vxa-btn.no{background:var(--vx-danger);border-color:var(--vx-danger);color:#fff}
.dark .vxa-btn.no{background:#7A1F25;border-color:#B4383F;color:#fff}
.vxa-btn.no:hover:not(:disabled){filter:brightness(1.12)}
.vxa-btn.ask{background:transparent;border-color:var(--a-pri2);color:var(--a-tx)}
.vxa-empty{padding:56px 16px;text-align:center;color:var(--a-tx2);font-size:14px}
@media (max-width:1439px){.vxa-main{grid-template-columns:minmax(0,1fr)}.vxa-main .vxa-cats{order:-1}.vxa-cats .list{display:flex;flex-wrap:wrap;gap:6px}.vxa-cats .vxa-cat{width:auto;flex:none;border:1px solid var(--a-line);border-radius:999px;padding:5px 10px;white-space:nowrap}}
@media (max-width:1279px){.vxa-grid{grid-template-columns:minmax(340px,34%) minmax(0,1fr)}}
@media (max-width:1023px){
.vxa{padding:12px}.vxa-grid,.vxa-main{grid-template-columns:minmax(0,1fr)}
.vxa-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
.vxa-main .vxa-cats{order:-1}
.vxa-cats .list{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px}
.vxa-cat{width:auto;flex:none;border:1px solid var(--a-line);border-radius:999px;padding:6px 10px;white-space:nowrap}
.vxa-tbl thead{display:none}.vxa-tbl,.vxa-tbl tbody,.vxa-tbl td{display:block;width:100%}
.vxa-tbl tbody tr{display:grid;grid-template-columns:1fr auto;gap:4px 10px;padding:10px;border-bottom:1px solid var(--a-line)}
.vxa-tbl tbody td{padding:0;border:0}.vxa-tbl td.chk{display:none}
.vxa-facts{grid-template-columns:repeat(2,minmax(0,1fr))}
.vxa-det{position:static;max-height:none}}
`;

const CAT_ICON: Record<CatKey | "all", typeof Inbox> = {
  all: Layers,
  transfers: ArrowLeftRight,
  checks: CheckCircle2,
  cashbox: Vault,
  bills: FileText,
  overpaid: Undo2,
  prices: ShieldAlert,
  credit: CreditCard,
  late_pay: AlarmClock,
  checkin_ex: DoorOpen,
  rooms: CalendarClock,
  early_exits: LogOut,
  cancels: Ban,
  leaves: CalendarOff,
  attendance: Clock,
  admin: BookCheck,
  cheques: ScrollText,
  cheque_in: ScrollText,
};

const PAGE = 8;
const fmt = (v: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
const cur = (v: number, c: string) => `${c} ${fmt(v)}`;
const ymd = (iso: string) => iso.slice(0, 10);

const decisionsQuery = {
  queryKey: [...gmKeys.inbox, "decided-today"] as const,
  queryFn: async (): Promise<{ today: number; yesterday: number } | null> => {
    const r = await supabase.rpc("gm_decisions_today");
    if (r.error) return null;
    const d = (r.data ?? {}) as Record<string, unknown>;
    return { today: Number(d["today"]) || 0, yesterday: Number(d["yesterday"]) || 0 };
  },
  staleTime: 30_000,
  refetchInterval: 120_000,
};

function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

// ------------------------------------------------------------------ how each queue is decided
type Decider =
  | {
      kind: "simple";
      /** what «موافقة» / «رفض» mean for this request (shown in the confirmation) */
      yes: string;
      no: string | null;
      noteOn: "no" | "both" | "none";
      run: (ok: boolean, note: string) => Promise<unknown>;
    }
  | { kind: "card"; reject: ((note: string) => Promise<unknown>) | null }
  | { kind: "link"; label: string; to: string; search: Record<string, unknown> };

function deciderOf(it: ApprovalItem): Decider {
  const r = it.raw as Record<string, unknown>;
  const id = String(r["id"] ?? "");
  switch (it.cat) {
    case "transfers":
      return {
        kind: "simple",
        yes: "الموافقة على طلب التحويل (التحويل نفسه بتعمله الحسابات بعد كده)",
        no: "رفض طلب التحويل",
        noteOn: "no",
        run: (ok, note) => decideRequest(id, ok, null, note),
      };
    case "checks":
    case "cashbox": {
      const rows = it.raw as InboxCheck[];
      return {
        kind: "simple",
        yes: "الفلوس وصلت فعلًا",
        no: "الفلوس موصلتش (الإيصال بيتلغي والفلوس بترجع على العميل)",
        noteOn: "no",
        run: async (ok, note) => {
          for (const c of rows)
            await (c.kind === "cashbox"
              ? confirmCashbox(c.doc, ok, note)
              : verifyTransfer(c.doc, ok, note));
        },
      };
    }
    case "bills":
      return {
        kind: "simple",
        yes: "قبول الفاتورة (تكلفة الحجز تتظبط عليها)",
        no: "الاعتراض على الفاتورة",
        noteOn: "both",
        run: (ok, note) => decideBillLine(id, ok ? "accept" : "dispute", note),
      };
    case "prices":
      return {
        kind: "simple",
        yes:
          r["kind"] === "amend"
            ? "الموافقة على التعديل (بيتنفذ والحساب يتغير)"
            : "الموافقة على السعر (الحجز بيتبعت للمورد على طول)",
        no: "رفض السعر (بيرجع للموظف يعدّل)",
        noteOn: "no",
        run: (ok, note) => priceDecide(id, ok, note),
      };
    case "credit":
      return {
        kind: "simple",
        yes: "الموافقة وبعت الحجز للمورد",
        no: null,
        noteOn: "none",
        run: (_ok, note) => creditApprove(String(r["reservation_id"]), note),
      };
    case "checkin_ex":
      return {
        kind: "simple",
        yes: "الموافقة على التسكين من غير ما يدفع",
        no: "رفض الاستثناء",
        noteOn: "no",
        run: (ok, note) => decideCheckinEx(id, ok, note),
      };
    case "leaves":
      return {
        kind: "simple",
        yes: "الموافقة على الإجازة",
        no: "رفض الإجازة",
        noteOn: "no",
        run: (ok, note) => decideLeave(id, ok, note),
      };
    case "attendance":
      return {
        kind: "simple",
        yes: "اعتماد التسجيل",
        no: "رفض التسجيل",
        noteOn: "no",
        run: (ok, note) => decideAttendance(id, ok, note),
      };
    case "rooms": {
      const x = it.raw as RoomNoShowRequest;
      return {
        kind: "card",
        reject: (note) =>
          decideRoomNoShow({
            id: x.id,
            approve: false,
            hotelFee: x.hotel_fee,
            customerFee: x.customer_fee,
            note,
            payDate: null,
          }),
      };
    }
    case "early_exits": {
      const x = it.raw as EarlyExitRequest;
      return {
        kind: "card",
        reject: (note) =>
          decideEarlyExit({
            id: x.id,
            approve: false,
            hotelFee: x.hotel_fee,
            customerFee: x.customer_fee,
            note,
          }),
      };
    }
    case "cancels":
    case "overpaid":
      return { kind: "card", reject: null };
    case "cheques": {
      if (it.key.startsWith("sq:") && (it.raw as SupplierCheque).status === "bounced")
        return { kind: "card", reject: null };
      if (it.key.startsWith("sq:"))
        return {
          kind: "simple",
          yes: "الموافقة على الشيك (الحسابات تسلّمه للمورد، واللي علينا بيقل لما يتصرف)",
          no: "رفض الشيك",
          noteOn: "no",
          run: (ok, note) => decideSupplierCheque(it.key.slice(3), ok, note),
        };
      const c = it.raw as Cheque;
      return c.status === "in_hand"
        ? {
            kind: "simple",
            yes: "الموافقة على إيداع الشيك قبل ميعاده (الحسابات تقدر تودعه)",
            no: "رفض الإيداع بدري (يستنى ميعاده)",
            noteOn: "no",
            run: (ok, note) => decideEarly(c.id, ok, note),
          }
        : { kind: "card", reject: null };
    }
    case "cheque_in": {
      const g = it.raw as Cheque[];
      return {
        kind: "simple",
        yes: "الحسابات استلمت الشيكات (بتدخل الحافظة وكل شيك بيبقى قسط)",
        no: "ما استلمتهاش (الشيكات بتتلغي والموظف بيوصله السبب)",
        noteOn: "no",
        run: (ok, note) => confirmCheques(g[0]!.batch_id, ok, note),
      };
    }
    case "late_pay":
      return {
        kind: "link",
        label: "افتح الحجز",
        to: "/booking-stages",
        search: { open: it.reservationId },
      };
    case "admin": {
      const a = r as { kind?: string; year?: number; month?: string };
      return a.kind === "budget"
        ? { kind: "link", label: "راجع الموازنة", to: "/budgets", search: { year: a.year } }
        : a.kind === "payroll"
          ? {
              kind: "link",
              label: "راجع المرتبات",
              to: "/payroll",
              search: { tab: "month", month: a.month },
            }
          : { kind: "link", label: "افتح قفل السنة", to: "/year-close", search: { year: a.year } };
    }
  }
}

const TITLES: Record<Scope, { h: string; p: string; hEn: string; pEn: string }> = {
  gm: {
    hEn: "Approval Center",
    pEn: "Every request waiting for your review and decision.",
    h: "مركز الموافقات",
    p: "جميع الطلبات التي تنتظر مراجعتك واتخاذ القرار بشأنها.",
  },
  finance: {
    hEn: "Finance approvals",
    pEn: "Transfer checks, cashbox collections, supplier bills and budget / payroll approvals waiting for you.",
    h: "موافقات الحسابات",
    p: "تأكيد التحويلات وتحصيل الخزنة وفواتير الموردين واعتمادات الموازنة والمرتبات اللي مستنية قرارك.",
  },
  bookings: {
    hEn: "Booking approvals",
    pEn: "Check-in exceptions, prices under the minimum, credit over the limit and late payments waiting for you.",
    h: "موافقات الحجوزات",
    p: "استثناءات التسكين وأسعار البيع تحت الحد وتجاوز حد الائتمان والدفعات المتأخرة اللي مستنية قرارك.",
  },
  hr: {
    hEn: "Staff approvals",
    pEn: "Leave requests and attendance waiting for your decision.",
    h: "موافقات الموظفين",
    p: "طلبات الإجازات وتسجيلات الحضور والانصراف اللي مستنية قرارك.",
  },
};

// ------------------------------------------------------------------ page
export function ApprovalCenter({ scope = "gm" }: { scope?: Scope } = {}) {
  const { tr } = useI18n();
  const cats = scopeCats(scope);
  const inbox = useQuery(gmInboxQuery);
  const over = useQuery({ ...overpaidQuery("pending"), retry: false });
  const chqGm = useQuery({ ...chequesGmQuery, enabled: scope === "gm", retry: false });
  const scqGm = useQuery({ ...supplierChequesGmQuery, enabled: scope === "gm", retry: false });
  const chqIn = useQuery({
    ...chequesQuery("registered"),
    enabled: scope === "finance",
    retry: false,
  });
  const decided = useQuery(decisionsQuery);
  const wide = useWide();
  const [f, setF] = useState<Filters>(emptyFilters);
  const [showDates, setShowDates] = useState(false);
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [big, setBig] = useState(false);

  const today = todayCairo();
  const [now] = useState(() => Date.now());
  const items = useMemo(
    () =>
      inbox.data
        ? forScope(
            toItems(inbox.data, (over.data ?? []) as Overpaid[], {
              queue: chqGm.data ?? [],
              registered: chqIn.data ?? [],
              supplier: scqGm.data ?? [],
            }),
            scope,
          )
        : [],
    [inbox.data, over.data, chqGm.data, chqIn.data, scqGm.data, scope],
  );
  const pri = useMemo(() => {
    const m = new Map(items.map((it) => [it.key, priorityOf(it, today, now)]));
    return (it: ApprovalItem): Priority => m.get(it.key) ?? "normal";
  }, [items, today, now]);
  const counts = useMemo(() => catCounts(items, cats), [items, cats]);
  const k = useMemo(() => kpis(items, pri), [items, pri]);
  const shown = useMemo(
    () => sortItems(filterItems(items, f, pri), "priority", "asc", pri),
    [items, f, pri],
  );
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const pg = Math.min(page, pages - 1);
  const rows = shown.slice(pg * PAGE, pg * PAGE + PAGE);
  const selected = items.find((it) => it.key === sel) ?? null;
  const first = rows[0]?.key ?? null;

  // the details panel always shows a request on desktop; after a decision the next one takes its place
  useEffect(() => {
    if (wide && (!sel || !selected)) setSel(first);
    if (!wide && sel && !selected) setSel(null);
  }, [wide, sel, selected, first]);
  const n = items.length;
  const refetchDecided = decided.refetch;
  useEffect(() => {
    void refetchDecided();
  }, [n, refetchDecided]);

  const set = (p: Partial<Filters>) => {
    setF((x) => ({ ...x, ...p }));
    setPage(0);
    if (wide) setSel(null);
  };
  const pick = (key: string) => {
    setSel(key);
    if (!wide) setSheet(true);
  };

  if (inbox.error) return <ErrorBox error={inbox.error} />;
  if (!inbox.data) return <Loading label={tr("بنجمع اللي مستنيك", "Loading your approvals")} />;

  const pct = decided.data ? vsYesterday(decided.data.today, decided.data.yesterday) : null;
  const values = Object.entries(k.value).sort((a, b) =>
    a[0] === "EGP" ? -1 : b[0] === "EGP" ? 1 : a[0].localeCompare(b[0]),
  );
  const filtered = !!(f.q || f.status || f.priority || f.from || f.to);
  const details = (
    <Details it={selected} pri={selected ? pri(selected) : "normal"} onBig={() => setBig(true)} />
  );

  return (
    <div className="vxa" dir="rtl">
      <style>{CSS}</style>
      <header className="vxa-title">
        <ShieldCheck className="ic size-9" strokeWidth={1.8} />
        <div>
          <h1>{tr(TITLES[scope].h, TITLES[scope].hEn)}</h1>
          <p>{tr(TITLES[scope].p, TITLES[scope].pEn)}</p>
        </div>
      </header>

      <div className="vxa-grid">
        {/* right: the details panel, from the KPI row down */}
        {wide && <aside className="vxa-panel vxa-det">{details}</aside>}

        <div className="vxa-left">
          <div className="vxa-kpis">
            <div className="vxa-kpi on">
              <div>
                <p className="lb">{tr("بانتظار موافقتك", "Waiting for you")}</p>
                <p className="v num" style={{ color: "var(--a-pri)" }}>
                  {k.pending}
                </p>
              </div>
              <Inbox className="ic" style={{ color: "var(--a-pri)" }} strokeWidth={1.6} />
            </div>
            <div className="vxa-kpi">
              <div className="min-w-0">
                <p className="lb">
                  {tr("إجمالي القيمة", "Total value")}{" "}
                  <small>{tr("(قيد الموافقة)", "(pending)")}</small>
                </p>
                {values.length === 0 ? (
                  <p className="v num">—</p>
                ) : (
                  values.map(([c, v], i) => (
                    <p
                      key={c}
                      className="v num"
                      style={
                        i
                          ? { fontSize: 14, color: "var(--a-tx2)", marginTop: 2 }
                          : { fontSize: "clamp(16px,1.25vw,22px)" }
                      }
                    >
                      {cur(v, c)}
                    </p>
                  ))
                )}
              </div>
              <Database className="ic" style={{ color: "var(--a-pri)" }} strokeWidth={1.6} />
            </div>
            <div className="vxa-kpi">
              <div>
                <p className="lb">{tr("طلبات عاجلة", "Urgent")}</p>
                <p className="v num" style={{ color: "var(--a-bad)" }}>
                  {k.urgent}
                </p>
              </div>
              <AlertTriangle className="ic" style={{ color: "var(--a-bad)" }} strokeWidth={1.6} />
            </div>
            <div className="vxa-kpi">
              <div>
                <p className="lb">{tr("تمت الموافقة اليوم", "Approved today")}</p>
                <p className="v" style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                  <span className="num">{decided.data ? decided.data.today : "—"}</span>
                  {pct !== null && (
                    <span
                      className="num"
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        color: pct >= 0 ? "var(--a-good)" : "var(--a-bad)",
                      }}
                      title={tr("مقارنة بإمبارح", "vs yesterday")}
                    >
                      {pct >= 0 ? "↑ +" : "↓ −"}
                      {Math.abs(pct)}%
                    </span>
                  )}
                </p>
              </div>
              <CalendarCheck className="ic" style={{ color: "var(--a-pri)" }} strokeWidth={1.6} />
            </div>
          </div>

          <div className="vxa-main">
            {/* center: the requests */}
            <section className="vxa-panel vxa-table">
              <div className="vxa-filters">
                <label className="vxa-search">
                  <Search className="size-4" />
                  <input
                    value={f.q}
                    onChange={(e) => set({ q: e.target.value })}
                    placeholder={tr("بحث برقم الطلب أو المورد أو العميل…", "Search…")}
                    aria-label={tr("بحث", "Search")}
                  />
                </label>
                <Sel
                  value={f.cat === "all" ? "" : f.cat}
                  onChange={(v) => set({ cat: (v || "all") as Filters["cat"] })}
                  options={[
                    ["", tr("نوع الطلب", "Type")],
                    ...cats.map((c) => [c.key, c.label] as [string, string]),
                  ]}
                />
                <Sel
                  value={f.status}
                  onChange={(v) => set({ status: v as Filters["status"] })}
                  options={[
                    ["", tr("الحالة", "Status")],
                    ["pending", STATUS_BADGE.pending.label],
                    ["disputed", STATUS_BADGE.disputed.label],
                    ["warning", STATUS_BADGE.warning.label],
                  ]}
                />
                <Sel
                  value={f.priority}
                  onChange={(v) => set({ priority: v as Filters["priority"] })}
                  options={[
                    ["", tr("الأولوية", "Priority")],
                    ["urgent", PRIORITY_LABEL.urgent],
                    ["medium", PRIORITY_LABEL.medium],
                    ["normal", PRIORITY_LABEL.normal],
                  ]}
                />
                <button
                  type="button"
                  className={cn("vxa-sel", (f.from || f.to) && "on")}
                  onClick={() => setShowDates((v) => !v)}
                  aria-expanded={showDates}
                >
                  <CalendarDays className="size-4" style={{ color: "var(--a-tx2)" }} />
                  {f.from || f.to ? `${f.from || "…"} ← ${f.to || "…"}` : tr("الفترة", "Period")}
                  <ChevronDown className="size-4" style={{ color: "var(--a-tx2)" }} />
                </button>
                <button
                  type="button"
                  className={cn("vxa-ibtn", filtered && "on")}
                  onClick={() => {
                    set({ ...emptyFilters(), cat: f.cat });
                    setShowDates(false);
                  }}
                  title={tr("امسح الفلاتر", "Clear filters")}
                  aria-label={tr("امسح الفلاتر", "Clear filters")}
                >
                  <Filter className="size-4" />
                </button>
              </div>
              {showDates && (
                <div className="vxa-filters">
                  <label className="vxa-sel">
                    {tr("من", "From")}
                    <input
                      type="date"
                      value={f.from}
                      onChange={(e) => set({ from: e.target.value })}
                    />
                  </label>
                  <label className="vxa-sel">
                    {tr("لحد", "To")}
                    <input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
                  </label>
                </div>
              )}

              {shown.length === 0 ? (
                <p className="vxa-empty">
                  {items.length === 0
                    ? tr("مفيش حاجة مستنياك دلوقتي.", "Nothing is waiting for you.")
                    : tr("مفيش طلبات بالفلاتر دي.", "No requests match these filters.")}
                </p>
              ) : (
                <div>
                  <table className="vxa-tbl">
                    <colgroup>
                      <col style={{ width: "24%" }} />
                      <col style={{ width: "20%" }} />
                      <col style={{ width: "18%" }} />
                      <col style={{ width: "13%" }} />
                      <col style={{ width: "10%" }} />
                      <col style={{ width: "11%" }} />
                      <col style={{ width: "4%" }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>{tr("نوع الطلب", "Type")}</th>
                        <th>{tr("مقدم الطلب / الجهة", "Requester")}</th>
                        <th>{tr("القيمة المالية", "Amount")}</th>
                        <th>{tr("تاريخ الطلب", "Date")}</th>
                        <th>{tr("الأولوية", "Priority")}</th>
                        <th>{tr("الحالة", "Status")}</th>
                        <th aria-label={tr("تحديد", "Select")} />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((it) => {
                        const Icon = CAT_ICON[it.cat];
                        const on = it.key === sel;
                        const st = STATUS_BADGE[it.status];
                        return (
                          <tr
                            key={it.key}
                            className={cn(on && "on")}
                            onClick={() => pick(it.key)}
                            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && pick(it.key)}
                            tabIndex={0}
                            aria-selected={on}
                          >
                            <td>
                              <span className="ty">
                                <Icon className="size-5" strokeWidth={1.7} />
                                <span className="min-w-0">
                                  {it.type}
                                  {it.ref && <span className="rf num">{it.ref}</span>}
                                </span>
                              </span>
                            </td>
                            <td className="who">
                              <b>{it.by ?? it.party ?? "—"}</b>
                              {it.party && it.by && it.party !== it.by && <span>{it.party}</span>}
                            </td>
                            <td className="amt num">
                              {it.amount && it.currency ? cur(it.amount, it.currency) : "—"}
                            </td>
                            <td className="num">{ymd(it.at)}</td>
                            <td>
                              <Pri p={pri(it)} />
                            </td>
                            <td>
                              <span className={cn("vxa-badge", st.tone)}>{st.label}</span>
                            </td>
                            <td className="chk">
                              <span className={cn("vxa-chk", on && "on")}>
                                {on && <Check className="size-3.5" strokeWidth={3} />}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {shown.length > 0 && (
                <div className="vxa-foot">
                  <span>
                    {tr(
                      `عرض ${rows.length} من ${shown.length} طلب`,
                      `Showing ${rows.length} of ${shown.length}`,
                    )}
                  </span>
                  <span className="vxa-pages">
                    <button
                      type="button"
                      disabled={pg === 0}
                      onClick={() => setPage(pg - 1)}
                      aria-label={tr("اللي قبل", "Previous")}
                    >
                      <ChevronRight className="size-4 ltr:rotate-180" />
                    </button>
                    {Array.from({ length: pages }, (_, i) => (
                      <button
                        key={i}
                        type="button"
                        className={cn("num", i === pg && "on")}
                        onClick={() => setPage(i)}
                      >
                        {i + 1}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={pg >= pages - 1}
                      onClick={() => setPage(pg + 1)}
                      aria-label={tr("اللي بعد", "Next")}
                    >
                      <ChevronLeft className="size-4 ltr:rotate-180" />
                    </button>
                  </span>
                </div>
              )}
            </section>

            {/* left: the categories */}
            <aside className="vxa-panel vxa-cats">
              <h2>
                <Layers className="size-5" /> {tr("الفئات", "Categories")}
              </h2>
              <div className="list">
                <Cat
                  icon={CAT_ICON.all}
                  label={tr("الكل", "All")}
                  n={counts.all}
                  on={f.cat === "all"}
                  onClick={() => set({ cat: "all" })}
                />
                {cats.map((c) => (
                  <Cat
                    key={c.key}
                    icon={CAT_ICON[c.key]}
                    label={c.label}
                    n={counts[c.key]}
                    warn={c.warn}
                    on={f.cat === c.key}
                    onClick={() => set({ cat: c.key })}
                  />
                ))}
              </div>
            </aside>
          </div>
        </div>
      </div>

      {!wide && (
        <Sheet open={sheet && !!selected} onOpenChange={setSheet}>
          <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto border-0 p-0">
            <SheetTitle className="sr-only">{tr("تفاصيل الطلب", "Request details")}</SheetTitle>
            <div className="vxa" dir="rtl" style={{ borderRadius: 0, padding: 0 }}>
              <style>{CSS}</style>
              <div className="vxa-panel vxa-det" style={{ borderRadius: 0 }}>
                {details}
              </div>
            </div>
          </SheetContent>
        </Sheet>
      )}
      <Dialog open={big && !!selected} onOpenChange={setBig}>
        <DialogContent className="max-h-[94dvh] max-w-4xl overflow-y-auto border-0 p-0">
          <DialogTitle className="sr-only">{tr("تفاصيل الطلب", "Request details")}</DialogTitle>
          <div className="vxa" dir="rtl" style={{ borderRadius: 12, padding: 0 }}>
            <style>{CSS}</style>
            <div className="vxa-panel vxa-det" style={{ position: "static", maxHeight: "none" }}>
              <Details it={selected} pri={selected ? pri(selected) : "normal"} />
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Sel({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <label className={cn("vxa-sel", value && "on")}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <ChevronDown className="cv size-4" />
    </label>
  );
}

function Cat({
  icon: Icon,
  label,
  n,
  on,
  warn,
  onClick,
}: {
  icon: typeof Inbox;
  label: string;
  n: number;
  on: boolean;
  warn?: boolean | undefined;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn("vxa-cat", on && "on", warn && "warn")}
      onClick={onClick}
      aria-pressed={on}
    >
      <Icon className="ic size-5" strokeWidth={1.7} />
      <span className="nm">{label}</span>
      <span className="ct num">{n}</span>
    </button>
  );
}

function Pri({ p }: { p: Priority }) {
  return (
    <span className={cn("vxa-badge", p === "urgent" ? "bad" : p === "medium" ? "warn" : "good")}>
      {PRIORITY_LABEL[p]}
    </span>
  );
}

function Fact({
  icon: Icon,
  k,
  v,
  wide,
}: {
  icon: typeof Inbox;
  k: string;
  v: ReactNode;
  wide?: boolean | undefined;
}) {
  if (v === null || v === undefined || v === "") return null;
  return (
    <div className="vxa-fact" style={wide ? { gridColumn: "1 / -1" } : undefined}>
      <Icon className="size-5" strokeWidth={1.6} />
      <div className="min-w-0">
        <small>{k}</small>
        <b>{v}</b>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ details + decision
function Details({
  it,
  pri,
  onBig,
}: {
  it: ApprovalItem | null;
  pri: Priority;
  onBig?: (() => void) | undefined;
}) {
  const { tr } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [note, setNote] = useState("");
  const [ask, setAsk] = useState<null | "yes" | "no">(null);
  const [card, setCard] = useState(false);
  const key = it?.key;
  const isTransfer = it?.cat === "transfers";
  const trList = useQuery({ ...requestsQuery("approval", ""), enabled: isTransfer, retry: false });
  const fullTransfer = isTransfer
    ? ((trList.data ?? []).find((t) => t.id === (it?.raw as { id?: string } | null)?.id) ?? null)
    : null;
  useEffect(() => {
    setNote("");
    setAsk(null);
    setCard(false);
  }, [key]);

  const head = (
    <div className="vxa-det-h">
      <h2>
        <Layers className="size-5" /> {tr("تفاصيل الطلب", "Request details")}
      </h2>
      {onBig && it && (
        <button type="button" onClick={onBig} aria-label={tr("كبّر", "Expand")}>
          <Maximize2 className="size-5" />
        </button>
      )}
    </div>
  );
  if (!it)
    return (
      <>
        {head}
        <p className="vxa-empty">{tr("اختار طلب من الجدول.", "Pick a request.")}</p>
      </>
    );

  const Icon = CAT_ICON[it.cat];
  const more = detailFacts(it, fullTransfer);
  const cat = [...CATS, ...FIN_CATS, ...BOOK_CATS, ...HR_CATS].find((c) => c.key === it.cat);
  const imp = impactOf(it);
  const d = deciderOf(it);
  const refresh = () =>
    Promise.all(
      [gmKeys.inbox, ["hb"], trKeys.all, fcKeys.all, hrKeys.all, chqKeys.all, scqKeys.all].map(
        (k) => qc.invalidateQueries({ queryKey: k as readonly unknown[] }),
      ),
    );
  const onYes = () => {
    if (d.kind === "link") void navigate({ to: d.to as never, search: d.search as never });
    else if (d.kind === "card") setCard(true);
    else setAsk("yes");
  };
  const canNo = d.kind === "simple" ? !!d.no : d.kind === "card" ? !!d.reject : false;

  return (
    <>
      {head}
      <div className="vxa-det-b">
        <div className="vxa-head">
          <Icon className="ic size-6" strokeWidth={1.7} />
          <div className="min-w-0 flex-1">
            <h3>
              {it.type}
              {it.party ? ` - ${it.party}` : ""}
            </h3>
            {it.ref && <p className="rf num">{it.ref}</p>}
          </div>
          <Pri p={pri} />
        </div>

        <div className="vxa-facts">
          <Fact
            icon={User}
            k={tr("مقدم الطلب", "Requested by")}
            v={it.by ?? tr("السيستم", "System")}
          />
          <Fact icon={Users} k={tr("الفئة", "Category")} v={cat?.label} />
          <Fact
            icon={Database}
            k={tr("القيمة المطلوبة", "Amount")}
            v={
              it.amount && it.currency ? (
                <span className="num">{cur(it.amount, it.currency)}</span>
              ) : null
            }
          />
          <Fact icon={Tag} k={tr("نوع الطلب", "Type")} v={it.type} />
          <Fact
            icon={CalendarDays}
            k={tr("تاريخ الطلب", "Date")}
            v={<span className="num">{ymd(it.at)}</span>}
          />
          <Fact
            icon={Building2}
            k={tr("الجهة", "Party")}
            v={it.party && it.party !== it.by ? it.party : null}
          />
          {/* everything the request carries (owner 2026-12-11: «المعلومات بتجيلي ناقصة») — same tiles */}
          {more.map((x) => (
            <Fact key={x.k} icon={FileText} k={x.k} v={x.v} wide={x.wide} />
          ))}
        </div>

        {it.reason && (
          <div className="vxa-sec">
            <h4>
              <FileText className="size-5" /> {tr("سبب الطلب", "Reason")}
            </h4>
            <div className="vxa-box">{it.reason}</div>
          </div>
        )}

        {imp && (
          <div className="vxa-sec">
            <h4>
              <BarChart3 className="size-5" /> {tr("الأثر المالي", "Financial impact")}
            </h4>
            <div className="vxa-impact">
              {imp.rows.map((r) => (
                <div key={r.label}>
                  <small>{r.label}</small>
                  <b className={cn("num", r.tone)}>{cur(r.value, imp.currency)}</b>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="vxa-sec">
          <h4>
            <Clock className="size-5" /> {tr("سجل الطلب", "History")}
          </h4>
          <div className="vxa-hist">
            <span className="dot" />
            <div>
              <b>
                {it.status === "warning"
                  ? tr("ميعاد الدفع فات", "Payment date passed")
                  : tr("تم إنشاء الطلب", "Request created")}
              </b>
              <small>
                {it.by ? `${tr("بواسطة", "by")} ${it.by} • ` : ""}
                <span className="num">{dateTimeAr(it.at)}</span>
              </small>
            </div>
          </div>
          {it.reservationId && (
            <button
              type="button"
              className="vxa-link"
              onClick={() =>
                void navigate({
                  to: "/booking-stages",
                  search: { open: it.reservationId } as never,
                })
              }
            >
              <ExternalLink className="size-3.5" />{" "}
              {tr("افتح الحجز وسجله كامل", "Open the booking")}
            </button>
          )}
        </div>

        {d.kind !== "link" && (
          <div className="vxa-sec">
            <h4>
              <PencilLine className="size-5" /> {tr("ملاحظات المدير", "Manager notes")}{" "}
              <span style={{ fontWeight: 500, fontSize: 13, color: "var(--a-tx2)" }}>
                {tr("(اختياري)", "(optional)")}
              </span>
            </h4>
            <textarea
              className="vxa-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tr("أضف ملاحظاتك على الطلب...", "Add your notes…")}
              maxLength={300}
            />
          </div>
        )}
      </div>

      <div className="vxa-acts">
        <button type="button" className="vxa-btn ok" onClick={onYes}>
          <Check className="size-5" strokeWidth={2.6} />
          {d.kind === "link" ? d.label : tr("موافقة", "Approve")}
        </button>
        <button type="button" className="vxa-btn no" disabled={!canNo} onClick={() => setAsk("no")}>
          <X className="size-5" strokeWidth={2.6} /> {tr("رفض", "Reject")}
        </button>
        <button
          type="button"
          className="vxa-btn ask"
          disabled
          title={tr("طلب التوضيح لسه مش متاح في السيستم", "Not available yet")}
        >
          <HelpCircle className="size-5" /> {tr("طلب توضيح", "Ask")}
        </button>
      </div>

      {ask && d.kind !== "link" && (
        <ConfirmDialog
          it={it}
          approve={ask === "yes"}
          text={
            d.kind === "simple"
              ? ask === "yes"
                ? d.yes
                : (d.no ?? "")
              : tr("رفض الطلب", "Reject the request")
          }
          noteRequired={
            d.kind === "simple"
              ? d.noteOn === "both" || (d.noteOn === "no" && ask === "no")
              : ask === "no"
          }
          note={note}
          onClose={() => setAsk(null)}
          run={async (n) => {
            if (d.kind === "simple") await d.run(ask === "yes", n);
            else if (d.reject) await d.reject(n);
            await refresh();
          }}
        />
      )}
      {card && (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o) {
              setCard(false);
              void refresh();
            }
          }}
        >
          <DialogContent className="max-h-[92dvh] max-w-2xl overflow-y-auto">
            <DialogTitle>
              {it.type}
              {it.ref ? ` — ${it.ref}` : ""}
            </DialogTitle>
            <DialogDescription>
              {tr(
                "القرار ده محتاج تحدد المبالغ أو طريقة رجوع الفلوس — راجعها واختار من هنا.",
                "This decision needs amounts — review them here.",
              )}
            </DialogDescription>
            {it.cat === "rooms" && <RoomNoShowCard c={it.raw as RoomNoShowRequest} />}
            {it.cat === "early_exits" && <EarlyExitCard c={it.raw as EarlyExitRequest} />}
            {it.cat === "cancels" && <CancellationCard c={it.raw as Cancellation} />}
            {it.cat === "overpaid" && <OverpaidCard o={it.raw as Overpaid} />}
            {it.cat === "cheques" && !it.key.startsWith("sq:") && (
              <ChequeActions c={it.raw as Cheque} size="default" />
            )}
            {it.cat === "cheques" && it.key.startsWith("sq:") && (
              <SupplierChequeActions s={it.raw as SupplierCheque} size="default" />
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function ConfirmDialog({
  it,
  approve,
  text,
  noteRequired,
  note: initial,
  onClose,
  run,
}: {
  it: ApprovalItem;
  approve: boolean;
  text: string;
  noteRequired: boolean;
  note: string;
  onClose: () => void;
  run: (note: string) => Promise<void>;
}) {
  const { tr } = useI18n();
  const [note, setNote] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const imp = impactOf(it);
  const go = async () => {
    if (busy) return;
    if (noteRequired && note.trim().length < 2) {
      setError(
        approve
          ? tr("اكتب السبب الأول.", "Write the reason first.")
          : tr("اكتب سبب الرفض الأول.", "Write the reason first."),
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      await run(note.trim());
      toast.success(approve ? tr("اتوافق عليه", "Approved") : tr("اترفض", "Rejected"));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle>
          {approve
            ? tr("تأكيد الموافقة", "Confirm approval")
            : tr("تأكيد الرفض", "Confirm rejection")}
        </DialogTitle>
        <DialogDescription>{text}</DialogDescription>
        <div className="space-y-1 rounded-lg border p-3 text-sm">
          <p className="font-semibold">
            {it.type}
            {it.party ? ` — ${it.party}` : ""}
          </p>
          {it.ref && (
            <p className="text-xs text-muted-foreground" dir="ltr">
              {it.ref}
            </p>
          )}
          {imp?.rows.map((r) => (
            <p key={r.label} className="flex justify-between gap-2">
              <span className="text-muted-foreground">{r.label}</span>
              <b dir="ltr" className="tabular-nums">
                {cur(r.value, imp.currency)}
              </b>
            </p>
          ))}
        </div>
        <label className="block space-y-1 text-sm">
          <span>
            {noteRequired
              ? approve
                ? tr("السبب (لازم)", "Reason (required)")
                : tr("سبب الرفض (لازم)", "Reason (required)")
              : tr("ملاحظة (اختياري)", "Note (optional)")}
          </span>
          <textarea
            className="min-h-20 w-full rounded-md border bg-background p-2"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
          />
        </label>
        {error && <p className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="rounded-md px-3 py-2 text-sm"
            onClick={onClose}
            disabled={busy}
          >
            {tr("رجوع", "Back")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void go()}
            className={cn(
              "rounded-md px-4 py-2 text-sm font-bold disabled:opacity-50",
              approve ? "bg-primary-solid text-primary-foreground" : "bg-bad text-white",
            )}
          >
            {busy ? tr("لحظة…", "Wait…") : approve ? tr("موافقة", "Approve") : tr("رفض", "Reject")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
