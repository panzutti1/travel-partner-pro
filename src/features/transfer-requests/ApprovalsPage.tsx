// «طلبات التحويل» in the GM desk (`/gm-desk?tab=requests`) — the owner's approved design (2026-11-30, preview
// «transfer-requests-preview»): title, four KPI cards over the requests table on the left, the selected request's
// details on the right with «اعتماد التحويل» / «رفض الطلب» pinned at its bottom. Same data and rules as before:
// `transfer_requests_list('all')`, decisions through `transfer_request_decide` (GM only, checked by the server).
// Approval never pays: an approved request waits for finance in «التحويلات». No «طلب توضيح» (owner's choice).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  Building2,
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Database,
  Download,
  Eye,
  FileText,
  Filter,
  History,
  Inbox,
  Info,
  Landmark,
  Network,
  NotebookPen,
  Paperclip,
  Search,
  Target,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NoAccess, useDebounced } from "@/features/master-data/components";
import { dateTimeAr, formatMoney } from "@/features/operations/model";
import { todayCairo } from "@/features/finance/model";
import { NettingHint } from "@/features/party-net/NettingHint";
import { gmKeys } from "@/features/gm/api";
import {
  decideRequest,
  receiptUrl,
  requestsQuery,
  sourcesQuery,
  trKeys,
  type SourceAccount,
  type TransferRequest,
} from "./api";
import { categoryLabel, purposeLabel } from "./model";
import { RequestWhtLine } from "@/features/wht/RequestWht";
import { PayByLine } from "./QuickDeposit";
import { BatchNote } from "./SupplierBatch";
import {
  STATUS_LOOK,
  cairoDay,
  filterRows,
  kpis,
  pageOf,
  payeeOf,
  sortRows,
  type Filters,
  type Period,
  type SortKey,
  type StatusFilter,
} from "./approvals";

/* The approved design's palette (dark) and a light mapping; scoped to this page and its dialogs. */
export const TR_CSS = `
.vxt,.vxt-modal{--t-bg:var(--vx-bg);--t-in:var(--vx-surface);--t-card:var(--vx-surface);--t-card2:var(--vx-surface-2);--t-up:var(--vx-bg-2);--t-head:var(--vx-bg-2);--t-sel:var(--vx-selected);
--t-acc:var(--vx-teal);--t-acc2:var(--vx-teal-hover);--t-tx:var(--vx-text);--t-tx2:var(--vx-text-2);--t-line:var(--vx-line);--t-row:var(--vx-divider);
--t-warn:var(--vx-warning);--t-bad:var(--vx-danger);--t-good:var(--vx-success);--t-info:var(--vx-info);--t-glow:rgba(8,125,118,.12);--t-okfg:#FFFFFF;
--t-nobg:var(--vx-danger-bg);--t-nofg:var(--vx-danger);--t-shadow:0 6px 20px rgba(5,40,45,.08)}
.dark .vxt,.dark .vxt-modal{--t-bg:#0F0F0F;--t-in:#141414;--t-card:#171717;--t-card2:#141414;--t-up:#1F1F1F;--t-head:#171717;--t-sel:#232323;
--t-acc:#FF6A3D;--t-acc2:#FF6A3D;--t-tx:#F4F4F4;--t-tx2:#A0A0A0;--t-line:#2A2A2A;--t-row:#1F1F1F;
--t-warn:#F2B832;--t-bad:#F04450;--t-good:#13C98B;--t-info:#39B8E9;--t-glow:rgba(255,106,61,.18);--t-okfg:#171717;
--t-nobg:#3A1519;--t-nofg:#F3D6D8;--t-shadow:0 10px 30px rgba(0,0,0,.25)}
.vxt{font-family:"Cairo",var(--font-sans);color:var(--t-tx);background:var(--t-bg);border-radius:16px;padding:16px 16px 24px;display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
.vxt>*{min-width:0}
.vxt .num,.vxt-modal .num{font-family:"Inter",var(--font-sans);direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
.vxt svg{flex:none}
.vxt-title{display:flex;align-items:center;gap:16px;font-size:26px;font-weight:800;line-height:1.2;padding-inline-start:8px}
.vxt-title svg{width:36px;height:36px;color:var(--t-acc)}
.vxt-sub{font-size:13px;color:var(--t-tx2);padding-inline-start:20px}
.vxt-main{display:grid;gap:21px;grid-template-columns:minmax(0,1fr)}
.vxt-main>aside{order:2}
@media(min-width:1280px){.vxt-main{grid-template-columns:minmax(0,1fr) minmax(0,2fr);align-items:stretch}.vxt-main>aside{order:0;margin-top:37px}}
.vxt-left{display:flex;flex-direction:column;gap:27px;min-width:0}
.vxt-kpis{display:grid;gap:15px;grid-template-columns:repeat(2,minmax(0,1fr))}
@media(min-width:1024px){.vxt-kpis{grid-template-columns:repeat(4,minmax(0,1fr))}}
.vxt-kpi{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;justify-content:center;gap:8px;min-height:82px;padding:14px 18px;border-radius:12px;border:1px solid var(--t-line);background:linear-gradient(180deg,var(--t-card),var(--t-card2));min-width:0}
.vxt-kpi:hover{border-color:var(--t-acc2)}
.vxt-kpi:focus-visible{outline:2px solid var(--t-acc);outline-offset:2px}
.vxt-kpi[aria-pressed=true]{border:1.5px solid var(--t-acc);background:color-mix(in oklab,var(--t-acc) 12%,var(--t-card));box-shadow:0 0 18px var(--t-glow)}
.vxt-kpi .h{display:flex;align-items:center;gap:12px;min-width:0}
.vxt-kpi .h b{font-size:13px;font-weight:700}
.vxt-kpi .h svg{width:26px;height:26px;stroke-width:1.7}
.vxt-kpi .sub{display:block;font-size:10.5px;font-weight:500;color:var(--t-tx2)}
.vxt-kpi .v{font-size:21px;font-weight:800;text-align:center;padding-inline-start:38px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vxt-list{flex:1;display:flex;flex-direction:column;border-radius:14px;border:1px solid var(--t-line);background:linear-gradient(180deg,var(--t-card),var(--t-card2));padding:15px 8px;min-width:0}
.vxt-bar{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:0 8px}
.vxt-srch{position:relative;flex:1;min-width:14rem}
.vxt-srch>svg{position:absolute;inset-inline-start:12px;top:50%;transform:translateY(-50%);width:17px;height:17px;color:var(--t-tx2)}
.vxt-in{height:36px;border-radius:9px;border:1px solid var(--t-line);background:var(--t-in);color:var(--t-tx);font-size:12.5px;padding:0 12px;width:100%}
.vxt-in:focus-visible{outline:2px solid var(--t-acc);outline-offset:1px}
.vxt-srch .vxt-in{padding-inline-start:38px;padding-inline-end:34px}
.vxt-sel{position:relative;width:145px}
.vxt-sel select{appearance:none;padding-inline-start:34px;padding-inline-end:28px}
.vxt-sel>svg{position:absolute;top:50%;transform:translateY(-50%);width:16px;height:16px;pointer-events:none;color:var(--t-tx2)}
.vxt-sel>svg.s{inset-inline-start:11px;color:var(--t-tx)}
.vxt-sel>svg.e{inset-inline-end:9px}
.vxt-funnel{display:inline-grid;place-items:center;width:41px;height:36px;border-radius:9px;border:1px solid var(--t-acc);background:color-mix(in oklab,var(--t-acc) 16%,transparent);color:var(--t-acc)}
.vxt-funnel svg{width:17px;height:17px;fill:currentColor}
.vxt-funnel[aria-pressed=false]{border-color:var(--t-line);background:var(--t-in);color:var(--t-tx2)}
.vxt-funnel[aria-pressed=false] svg{fill:none}
.vxt-tablewrap{margin-top:18px;flex:1;overflow-x:auto}
@media(min-width:1280px){.vxt-tablewrap{overflow-x:visible}}
.vxt-table{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}
.vxt-table th{height:49px;background:var(--t-head);font-size:12.5px;font-weight:700;text-align:center;white-space:nowrap;padding:0 8px}
.vxt-table th:first-child{border-start-start-radius:10px;border-end-start-radius:10px;text-align:start;padding-inline-start:20px}
.vxt-table th:last-child{border-start-end-radius:10px;border-end-end-radius:10px}
.vxt-table td{height:50px;text-align:center;white-space:nowrap;border-bottom:1px solid var(--t-row);padding:0 8px}
.vxt-table td:first-child{text-align:start;padding-inline-start:20px}
.vxt-table td.cut{max-width:11rem;overflow:hidden;text-overflow:ellipsis}
.vxt-table tbody tr{cursor:pointer}
.vxt-table tbody tr:hover td{background:color-mix(in oklab,var(--t-acc) 5%,transparent)}
.vxt-table tbody tr:focus-visible{outline:2px solid var(--t-acc);outline-offset:-2px}
.vxt-table tbody tr[aria-selected=true] td{background:var(--t-sel);border-top:1.5px solid var(--t-acc);border-bottom:1.5px solid var(--t-acc)}
.vxt-table tbody tr[aria-selected=true] td:first-child{border-inline-start:1.5px solid var(--t-acc);border-start-start-radius:9px;border-end-start-radius:9px}
.vxt-table tbody tr[aria-selected=true] td:last-child{border-inline-end:1.5px solid var(--t-acc);border-start-end-radius:9px;border-end-end-radius:9px}
.vxt-table td.pick,.vxt-table th.pick{width:58px}
.vxt-sort{display:inline-flex;align-items:center;gap:4px}
.vxt-sort svg{width:12px;height:12px;color:var(--t-tx2)}
.vxt-sort[data-on=true]{color:var(--t-acc)}.vxt-sort[data-on=true] svg{color:var(--t-acc)}
.vxt-check{width:18px;height:18px;accent-color:var(--t-acc);cursor:pointer;vertical-align:middle}
.vxt-chip{display:inline-flex;align-items:center;height:24px;padding:0 11px;border-radius:999px;font-size:11.5px;font-weight:700;border:1px solid;white-space:nowrap}
.vxt-chip.warn{color:var(--t-warn);border-color:color-mix(in oklab,var(--t-warn) 75%,transparent);background:color-mix(in oklab,var(--t-warn) 15%,transparent)}
.vxt-chip.act{color:var(--t-acc);border-color:color-mix(in oklab,var(--t-acc) 60%,transparent);background:color-mix(in oklab,var(--t-acc) 12%,transparent)}
.vxt-chip.good{color:var(--t-good);border-color:color-mix(in oklab,var(--t-good) 60%,transparent);background:color-mix(in oklab,var(--t-good) 12%,transparent)}
.vxt-chip.bad{color:var(--t-bad);border-color:color-mix(in oklab,var(--t-bad) 60%,transparent);background:color-mix(in oklab,var(--t-bad) 12%,transparent)}
.vxt-chip.mute{color:var(--t-tx2);border-color:var(--t-line)}
.vxt-bulk{margin:12px 8px 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;border-radius:10px;border:1px solid var(--t-acc);background:color-mix(in oklab,var(--t-acc) 10%,var(--t-card));padding:8px 12px;font-size:13px}
.vxt-foot{margin-top:auto;border-top:1px solid var(--t-row);padding:16px 16px 0 25px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
.vxt-foot>span{font-size:13px;font-weight:600}
.vxt-pg{display:flex;gap:12px}
.vxt-page{display:inline-grid;place-items:center;min-width:34px;height:31px;border-radius:7px;border:1px solid var(--t-line);background:var(--t-up);font-weight:700;font-size:13px}
.vxt-page[aria-current=true]{background:var(--t-acc);border-color:var(--t-acc);color:var(--t-okfg)}
.vxt-page:disabled{opacity:.45}
.vxt-page svg{width:15px;height:15px}
.vxt-panel{border-radius:14px;border:1px solid var(--t-line);background:linear-gradient(180deg,var(--t-card),var(--t-card2));display:flex;flex-direction:column;gap:16px;padding:18px 14px 26px;box-shadow:var(--t-shadow);min-width:0}
.vxt-ph{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 6px 0}
.vxt-ph h2{display:flex;align-items:center;gap:8px;font-size:17px;font-weight:800}
.vxt-ph h2 svg{width:24px;height:24px;color:var(--t-acc)}
.vxt-ref{display:flex;align-items:center;gap:6px;padding:0 6px;margin-top:-6px;font-size:21px;font-weight:800}
.vxt-ref svg{width:12px;height:12px;color:var(--t-tx2)}
.vxt-facts{display:grid;gap:6px;grid-template-columns:repeat(3,minmax(0,1fr));margin-top:-4px}
.vxt-fact{min-height:58px;border-radius:10px;background:var(--t-up);border:1px solid color-mix(in oklab,var(--t-line) 70%,transparent);display:flex;align-items:center;gap:8px;padding:6px 10px;min-width:0;overflow:hidden}
.vxt-fact>svg{width:22px;height:22px;color:var(--t-acc);stroke-width:1.8}
.vxt-fact .t{display:grid;gap:2px;line-height:1.3;min-width:0}
.vxt-fact .k{font-size:11.5px;color:var(--t-tx2);white-space:nowrap}
.vxt-fact .v{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vxt-fact .x{font-size:11px;color:var(--t-tx2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vxt-fact.wide{grid-column:span 2;justify-content:center}
.vxt-fact.mid{justify-content:center}
@media(max-width:480px){.vxt-facts{grid-template-columns:repeat(2,minmax(0,1fr))}.vxt-fact.wide{grid-column:1/-1}}
.vxt-sec{display:grid;gap:8px}
.vxt-sec h3{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:800;padding:0 6px}
.vxt-sec h3 svg{width:22px;height:22px;color:var(--t-acc)}
.vxt-box{border-radius:10px;background:var(--t-up);border:1px solid color-mix(in oklab,var(--t-line) 70%,transparent);min-height:44px;display:flex;align-items:center;padding:10px 14px;font-size:13.5px;line-height:1.7;white-space:pre-line}
.vxt-meta{display:flex;flex-wrap:wrap;gap:4px 14px;padding:0 6px;font-size:12px;color:var(--t-tx2)}
.vxt-meta span{display:inline-flex;align-items:center;gap:5px}
.vxt-meta svg{width:14px;height:14px;color:var(--t-acc)}
.vxt-files{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
.vxt-file{min-height:54px;border-radius:10px;background:var(--t-up);border:1px solid color-mix(in oklab,var(--t-line) 70%,transparent);display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;min-width:0}
.vxt-file .n{display:flex;align-items:center;gap:8px;min-width:0}
.vxt-file .n b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vxt-file .n span{font-size:11px;color:var(--t-tx2)}
.vxt-doc{width:24px;height:28px;border-radius:3px;background:#D23A3A;color:#fff;display:grid;place-items:end center;padding-bottom:4px;font:700 7px/1 "Inter",sans-serif;flex:none}
.vxt-see{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 10px;border-radius:999px;background:color-mix(in oklab,var(--t-acc) 14%,transparent);color:var(--t-acc);font-size:12px;font-weight:700}
.vxt-see svg{width:15px;height:15px}
.vxt-dl{display:inline-grid;place-items:center;width:28px;height:28px;color:var(--t-acc)}
.vxt-dl svg{width:17px;height:17px}
.vxt-hist summary{list-style:none;cursor:pointer}.vxt-hist summary::-webkit-details-marker{display:none}
.vxt-actions{margin-top:auto;border-top:1px solid var(--t-line);padding-top:20px;display:grid;gap:15px;grid-template-columns:repeat(2,minmax(0,1fr))}
.vxt-btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:44px;border-radius:10px;padding:0 16px;font-size:14px;font-weight:800;border:1px solid}
.vxt-btn svg{width:18px;height:18px}
.vxt-btn:focus-visible{outline:2px solid var(--t-acc);outline-offset:2px}
.vxt-btn:disabled{opacity:.55}
.vxt-btn.ok{background:linear-gradient(90deg,#1FE3CF,#14C4B4);border-color:transparent;color:#032A2C;box-shadow:0 0 16px var(--t-glow)}
.vxt-btn.no{background:var(--t-nobg);border-color:color-mix(in oklab,var(--t-bad) 70%,transparent);color:var(--t-nofg)}
.vxt-btn.no svg{color:var(--t-bad)}
.vxt-btn.ghost{background:transparent;border-color:var(--t-line);color:var(--t-tx);min-width:96px}
.vxt-sk{border-radius:10px;background:linear-gradient(90deg,var(--t-up),var(--t-card),var(--t-up));background-size:200% 100%;animation:vxtsk 1.2s infinite}
@keyframes vxtsk{to{background-position:-200% 0}}
.vxt-modal{font-family:"Cairo",var(--font-sans);color:var(--t-tx);border:1px solid var(--t-line)!important;background:linear-gradient(180deg,var(--t-card),var(--t-card2))!important;border-radius:16px!important}
.vxt-modal .mh{display:flex;align-items:center;gap:12px}
.vxt-modal .ic{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;flex:none}
.vxt-modal .ic svg{width:22px;height:22px}
.vxt-modal .ic.ok{background:color-mix(in oklab,var(--t-acc) 14%,transparent);color:var(--t-acc)}
.vxt-modal .ic.no{background:color-mix(in oklab,var(--t-bad) 14%,transparent);color:var(--t-bad)}
.vxt-modal .sum{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.vxt-modal .sum div{border-radius:10px;background:var(--t-up);border:1px solid color-mix(in oklab,var(--t-line) 70%,transparent);padding:9px 12px;min-width:0}
.vxt-modal .sum dt{font-size:11.5px;color:var(--t-tx2)}
.vxt-modal .sum dd{font-size:13.5px;font-weight:700;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vxt-modal .fld{display:grid;gap:6px;font-size:13px;font-weight:700}
.vxt-modal .fld .lb{display:flex;gap:4px;align-items:baseline}
.vxt-modal .fld small{font-weight:500;color:var(--t-tx2);font-size:11.5px}
.vxt-modal .in{min-height:42px;border-radius:9px;border:1px solid var(--t-line);background:var(--t-in);padding:9px 12px;font-weight:500;font-size:13px;color:var(--t-tx);width:100%}
.vxt-modal textarea.in{min-height:74px}
.vxt-modal .in:focus-visible{outline:2px solid var(--t-acc);outline-offset:1px}
.vxt-modal .in[aria-invalid=true]{border-color:var(--t-bad);box-shadow:0 0 0 3px color-mix(in oklab,var(--t-bad) 15%,transparent)}
.vxt-modal .err{color:var(--t-bad);font-weight:600;font-size:12px}
.vxt-modal .flow{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--t-tx2);flex-wrap:wrap}
.vxt-modal .flow b{padding:3px 9px;border-radius:999px;border:1px solid var(--t-line);font-weight:600}
.vxt-modal .flow b.now{border-color:var(--t-acc);color:var(--t-acc);background:color-mix(in oklab,var(--t-acc) 10%,transparent)}
.vxt-modal .flow svg{width:12px;height:12px}
.vxt-modal .mf{display:flex;gap:10px;flex-wrap:wrap}
.vxt-modal .mf .vxt-btn{min-width:150px}
@media(max-width:767px){.vxt{padding:12px}.vxt-title{font-size:22px}
.vxt-table thead{display:none}.vxt-table,.vxt-table tbody,.vxt-table tr,.vxt-table td{display:block;width:100%}
.vxt-table tbody tr{border:1px solid var(--t-line);border-radius:12px;margin-bottom:8px;padding:8px 4px}
.vxt-table tbody tr[aria-selected=true]{border-color:var(--t-acc);background:var(--t-sel)}
.vxt-table td,.vxt-table tbody tr[aria-selected=true] td{height:auto;padding:3px 10px;border:0!important;text-align:start;background:transparent!important}
.vxt-table td[data-label]::before{content:attr(data-label) ": ";color:var(--t-tx2);font-size:12px}
.vxt-table td.cut{max-width:none;white-space:normal}
.vxt-sel{flex:1}.vxt-files{grid-template-columns:minmax(0,1fr)}}
`;

const PAGE = 10;
const DEPTS_FALLBACK = "بدون جهة";

const money = (t: Pick<TransferRequest, "amount" | "currency">) =>
  formatMoney(Number(t.amount), t.currency);

export function TransferApprovalsPage() {
  const { allows } = useAuth();
  const canApprove = allows("transfer_requests.approve");
  const today = todayCairo();
  const [search, setSearch] = useState("");
  const q = useDebounced(search, 300).trim();
  const all = useQuery({ ...requestsQuery("all", ""), enabled: canApprove });
  const found = useQuery({ ...requestsQuery("all", q), enabled: canApprove && !!q });
  const [f, setF] = useState<Filters>({
    status: "pending",
    department: "",
    period: "",
    custom: { from: "", to: "" },
  });
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({
    key: "date",
    dir: "desc",
  });
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);

  const base = q ? found.data : all.data;
  const loading = !all.data || (!!q && !found.data);
  const k = useMemo(() => kpis(all.data ?? [], today), [all.data, today]);
  const rows = useMemo(
    () => sortRows(filterRows(base ?? [], f, today), sort.key, sort.dir),
    [base, f, today, sort],
  );
  const pg = pageOf(rows, page, PAGE);
  const departments = useMemo(
    () => [...new Set((all.data ?? []).map((t) => t.department || DEPTS_FALLBACK))].sort(),
    [all.data],
  );
  const chosenRows = (all.data ?? []).filter((t) => chosen.has(t.id) && t.status === "pending");
  const pagePending = pg.rows.filter((t) => t.status === "pending");
  const allOnPage = pagePending.length > 0 && pagePending.every((t) => chosen.has(t.id));
  const toggle = (id: string) =>
    setChosen((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const current =
    rows.find((t) => t.id === picked) ?? (all.data ?? []).find((t) => t.id === picked) ?? null;

  // keep a request selected: the first one on the page when nothing (or something gone) is picked
  useEffect(() => {
    if (!rows.length) return;
    if (!picked || !rows.some((t) => t.id === picked)) setPicked(pg.rows[0]?.id ?? null);
  }, [rows, picked, pg.rows]);

  if (!canApprove) return <NoAccess what="موافقة طلبات التحويل" />;

  const setFilter = (patch: Partial<Filters>) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };
  const sortBy = (key: SortKey) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));
  const pick = (id: string) => {
    setPicked(id);
    // on narrow screens the details sit under the table: bring them into view
    if (typeof window !== "undefined" && window.innerWidth < 1280)
      document
        .getElementById("vxt-details")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="vxt" dir="rtl">
      <style>{TR_CSS}</style>
      <header className="space-y-1.5">
        <h1 className="vxt-title">
          طلبات التحويل <ArrowLeftRight aria-hidden />
        </h1>
        <p className="vxt-sub">مراجعة واعتماد طلبات تحويل الأموال قبل تنفيذها في الحسابات.</p>
      </header>

      <div className="vxt-main">
        <aside id="vxt-details" className="vxt-panel" aria-label="تفاصيل طلب التحويل">
          {loading && !current ? (
            <div className="grid gap-3">
              <div className="vxt-sk h-8 w-2/3" />
              <div className="vxt-sk h-28" />
              <div className="vxt-sk h-16" />
              <div className="vxt-sk h-16" />
            </div>
          ) : current ? (
            <Details key={current.id} t={current} />
          ) : (
            <p className="py-10 text-center text-[var(--t-tx2)]">اختار طلب من الجدول.</p>
          )}
        </aside>

        <div className="vxt-left">
          <section className="vxt-kpis" aria-label="ملخص الطلبات">
            <Kpi
              icon={<Inbox aria-hidden className="text-[var(--t-acc)]" />}
              title="بانتظار الموافقة"
              value={all.data ? String(k.pending) : null}
              on={f.status === "pending"}
              onClick={() => setFilter({ status: "pending" })}
            />
            <Kpi
              icon={<Database aria-hidden className="text-[var(--t-acc)]" />}
              title="إجمالي قيمة الطلبات"
              sub="اللي بانتظار الموافقة"
              value={
                all.data
                  ? Object.entries(k.value)
                      .map(([c, v]) => formatMoney(v, c))
                      .join(" + ") || formatMoney(0, "EGP")
                  : null
              }
              on={false}
              onClick={() => setFilter({ status: "pending" })}
            />
            <Kpi
              icon={<CircleCheck aria-hidden className="text-[var(--t-acc)]" />}
              title="معتمد اليوم"
              value={all.data ? String(k.approvedToday) : null}
              on={f.status === "approved_today"}
              onClick={() => setFilter({ status: "approved_today" })}
            />
            <Kpi
              icon={<CircleX aria-hidden className="text-[var(--t-bad)]" />}
              title="مرفوض اليوم"
              value={all.data ? String(k.rejectedToday) : null}
              on={f.status === "rejected_today"}
              onClick={() => setFilter({ status: "rejected_today" })}
            />
          </section>

          {all.error ? (
            <div className="vxt-box text-[var(--t-bad)]">
              تعذر تحميل الطلبات. جرّب تاني بعد شوية.
            </div>
          ) : null}

          <section className="vxt-list" aria-label="الطلبات">
            <div className="vxt-bar">
              <label className="vxt-srch">
                <span className="sr-only">ابحث برقم الطلب أو اسم المستفيد</span>
                <Search aria-hidden />
                <input
                  className="vxt-in"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="ابحث برقم الطلب أو اسم المستفيد..."
                />
                {search ? (
                  <button
                    type="button"
                    className="absolute end-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-[var(--t-tx2)]"
                    onClick={() => setSearch("")}
                    aria-label="امسح البحث"
                  >
                    <X className="size-4" />
                  </button>
                ) : null}
              </label>
              <label className="vxt-sel">
                <span className="sr-only">الفترة</span>
                <CalendarDays className="s" aria-hidden />
                <select
                  className="vxt-in"
                  value={f.period}
                  onChange={(e) => setFilter({ period: e.target.value as Period })}
                >
                  <option value="">الفترة</option>
                  <option value="today">النهارده</option>
                  <option value="week">آخر 7 أيام</option>
                  <option value="month">الشهر ده</option>
                  <option value="custom">من … إلى …</option>
                </select>
                <ChevronDown className="e" aria-hidden />
              </label>
              <label className="vxt-sel">
                <span className="sr-only">الحالة</span>
                <ChevronDown className="s" aria-hidden />
                <select
                  className="vxt-in"
                  value={f.status}
                  onChange={(e) => setFilter({ status: e.target.value as StatusFilter })}
                >
                  <option value="">الحالة: الكل</option>
                  {Object.entries(STATUS_LOOK).map(([s, l]) => (
                    <option key={s} value={s}>
                      {l.short}
                    </option>
                  ))}
                  <option value="approved_today">معتمد اليوم</option>
                  <option value="rejected_today">مرفوض اليوم</option>
                </select>
                <ChevronDown className="e" aria-hidden />
              </label>
              <button
                type="button"
                className="vxt-funnel"
                aria-pressed={showFilters || !!f.department}
                aria-label="فلاتر تانية"
                onClick={() => setShowFilters((v) => !v)}
              >
                <Filter />
              </button>
            </div>
            {showFilters || f.period === "custom" || f.department ? (
              <div className="mt-3 flex flex-wrap items-end gap-2 px-2">
                <label className="grid min-w-[10rem] flex-1 gap-1 text-xs text-[var(--t-tx2)]">
                  جهة الطلب
                  <select
                    className="vxt-in"
                    value={f.department}
                    onChange={(e) => setFilter({ department: e.target.value })}
                  >
                    <option value="">كل الجهات</option>
                    {departments.map((d) => (
                      <option key={d} value={d === DEPTS_FALLBACK ? "" : d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
                {f.period === "custom" ? (
                  <>
                    <label className="grid gap-1 text-xs text-[var(--t-tx2)]">
                      من
                      <input
                        type="date"
                        className="vxt-in num"
                        value={f.custom.from}
                        onChange={(e) =>
                          setFilter({ custom: { ...f.custom, from: e.target.value } })
                        }
                      />
                    </label>
                    <label className="grid gap-1 text-xs text-[var(--t-tx2)]">
                      إلى
                      <input
                        type="date"
                        className="vxt-in num"
                        value={f.custom.to}
                        onChange={(e) => setFilter({ custom: { ...f.custom, to: e.target.value } })}
                      />
                    </label>
                  </>
                ) : null}
              </div>
            ) : null}

            {chosenRows.length ? (
              <div className="vxt-bulk" role="status">
                <span>
                  مختار <span className="num font-bold">{chosenRows.length}</span> طلب —{" "}
                  <span className="num font-bold">{totalsText(chosenRows)}</span>
                </span>
                <span className="flex gap-2">
                  <button
                    type="button"
                    className="vxt-btn ghost !min-h-9"
                    onClick={() => setChosen(new Set())}
                  >
                    الغي الاختيار
                  </button>
                  <button
                    type="button"
                    className="vxt-btn ok !min-h-9"
                    onClick={() => setBulk(true)}
                  >
                    <Check aria-hidden /> اعتمد المختار
                  </button>
                </span>
              </div>
            ) : null}

            <div className="vxt-tablewrap">
              {loading ? (
                <div className="grid gap-2 px-2" aria-label="جاري التحميل">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="vxt-sk h-12" />
                  ))}
                </div>
              ) : !rows.length ? (
                <p className="py-14 text-center text-[var(--t-tx2)]">
                  {q || f.department || f.period
                    ? "لم يتم العثور على طلبات مطابقة لبحثك."
                    : f.status === "pending"
                      ? "لا توجد طلبات تحويل بانتظار الموافقة حالياً."
                      : "مفيش طلبات بالحالة دي."}
                </p>
              ) : (
                <table className="vxt-table">
                  <thead>
                    <tr>
                      <th>
                        <SortHead k="ref" s={sort} on={sortBy}>
                          رقم الطلب
                        </SortHead>
                      </th>
                      <th>
                        <SortHead k="amount" s={sort} on={sortBy}>
                          المبلغ
                        </SortHead>
                      </th>
                      <th>
                        <SortHead k="payee" s={sort} on={sortBy}>
                          المستفيد
                        </SortHead>
                      </th>
                      <th>جهة الطلب</th>
                      <th>الغرض من التحويل</th>
                      <th>
                        <SortHead k="date" s={sort} on={sortBy}>
                          تاريخ الطلب
                        </SortHead>
                      </th>
                      <th>الحالة</th>
                      <th className="pick">
                        <input
                          type="checkbox"
                          className="vxt-check"
                          checked={allOnPage}
                          disabled={!pagePending.length}
                          onChange={() =>
                            setChosen((c) => {
                              const n = new Set(c);
                              for (const t of pagePending) {
                                if (allOnPage) n.delete(t.id);
                                else n.add(t.id);
                              }
                              return n;
                            })
                          }
                          aria-label="اختار كل الطلبات اللي بانتظار الموافقة في الصفحة دي"
                        />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pg.rows.map((t) => (
                      <tr
                        key={t.id}
                        aria-selected={t.id === current?.id}
                        tabIndex={0}
                        onClick={() => pick(t.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            pick(t.id);
                          }
                        }}
                      >
                        <td data-label="رقم الطلب">
                          <span className="num">{t.ref}</span>
                        </td>
                        <td className="font-extrabold" data-label="المبلغ">
                          <span className="num">{money(t)}</span>
                        </td>
                        <td className="cut" data-label="المستفيد">
                          {payeeOf(t)}
                        </td>
                        <td data-label="جهة الطلب">{t.department || "—"}</td>
                        <td className="cut" data-label="الغرض">
                          {purposeLabel(t.purpose)}
                        </td>
                        <td data-label="تاريخ الطلب">
                          <span className="num">{cairoDay(t.created_at)}</span>
                        </td>
                        <td>
                          <StatusChip s={t.status} short />
                        </td>
                        <td className="pick" onClick={(e) => e.stopPropagation()}>
                          {t.status === "pending" ? (
                            <input
                              type="checkbox"
                              className="vxt-check"
                              checked={chosen.has(t.id)}
                              onChange={() => toggle(t.id)}
                              aria-label={`اختار ${t.ref} للاعتماد مع غيره`}
                            />
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="vxt-foot">
              <span>
                عرض <span className="num">{pg.rows.length}</span> من{" "}
                <span className="num">{rows.length}</span> طلبات
              </span>
              <nav className="vxt-pg" aria-label="الصفحات">
                <button
                  type="button"
                  className="vxt-page"
                  disabled={pg.page <= 1}
                  onClick={() => setPage(pg.page - 1)}
                  aria-label="الصفحة اللي قبلها"
                >
                  <ChevronRight />
                </button>
                {Array.from({ length: pg.pages }, (_, i) => i + 1)
                  .filter((n) => Math.abs(n - pg.page) <= 2 || n === 1 || n === pg.pages)
                  .map((n) => (
                    <button
                      key={n}
                      type="button"
                      className="vxt-page num"
                      aria-current={n === pg.page}
                      onClick={() => setPage(n)}
                    >
                      {n}
                    </button>
                  ))}
                <button
                  type="button"
                  className="vxt-page"
                  disabled={pg.page >= pg.pages}
                  onClick={() => setPage(pg.page + 1)}
                  aria-label="الصفحة اللي بعدها"
                >
                  <ChevronLeft />
                </button>
              </nav>
            </div>
          </section>
        </div>
      </div>

      {bulk ? (
        <BulkApproveModal
          rows={chosenRows}
          onClose={() => setBulk(false)}
          onDone={(ok) =>
            setChosen((c) => {
              const n = new Set(c);
              for (const id of ok) n.delete(id);
              return n;
            })
          }
        />
      ) : null}
    </div>
  );
}

const totalsText = (rows: readonly TransferRequest[]) => {
  const by: Record<string, number> = {};
  for (const t of rows) by[t.currency] = (by[t.currency] ?? 0) + Number(t.amount);
  return Object.entries(by)
    .map(([c, v]) => formatMoney(v, c))
    .join(" + ");
};

function Kpi({
  icon,
  title,
  sub,
  value,
  on,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  sub?: string;
  value: string | null;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="vxt-kpi" aria-pressed={on} onClick={onClick}>
      <span className="h">
        {icon}
        <span className="min-w-0">
          <b className="block truncate">{title}</b>
          {sub ? <span className="sub">{sub}</span> : null}
        </span>
      </span>
      {value == null ? (
        <span className="vxt-sk mx-auto block h-7 w-24" />
      ) : (
        <span className="v num block" title={value}>
          {value}
        </span>
      )}
    </button>
  );
}

function SortHead({
  k,
  s,
  on,
  children,
}: {
  k: SortKey;
  s: { key: SortKey; dir: "asc" | "desc" };
  on: (k: SortKey) => void;
  children: ReactNode;
}) {
  const active = s.key === k;
  return (
    <button
      type="button"
      className="vxt-sort"
      data-on={active}
      onClick={() => on(k)}
      aria-label={`رتّب بـ ${String(children)}`}
    >
      {children}
      <ChevronDown aria-hidden className={cn(active && s.dir === "asc" && "rotate-180")} />
    </button>
  );
}

function StatusChip({ s, short }: { s: string; short?: boolean }) {
  const l = STATUS_LOOK[s] ?? { label: s, short: s, tone: "mute" as const };
  return <span className={cn("vxt-chip", l.tone)}>{short ? l.short : l.label}</span>;
}

function Fact({
  icon,
  k,
  v,
  x,
  className,
}: {
  icon: ReactNode;
  k: string;
  v: ReactNode;
  x?: string | null;
  className?: string;
}) {
  return (
    <div className={cn("vxt-fact", className)}>
      {icon}
      <span className="t">
        <span className="k">{k}</span>
        <span className="v">{v}</span>
        {x ? <span className="x">{x}</span> : null}
      </span>
    </div>
  );
}

// ── the selected request ───────────────────────────────────────────────────────────────────────────────
function Details({ t }: { t: TransferRequest }) {
  const [dialog, setDialog] = useState<"approve" | "reject" | null>(null);
  const pending = t.status === "pending";
  const canReject = t.status === "pending" || t.status === "approved";
  const category = categoryLabel(t.category);
  const bank = [t.payee_bank, t.payee_account].filter(Boolean).join(" — ");
  return (
    <>
      <div className="vxt-ph">
        <h2>
          <FileText aria-hidden /> تفاصيل طلب التحويل
        </h2>
        <StatusChip s={t.status} />
      </div>
      <p className="vxt-ref">
        <span className="num">{t.ref}</span>
        <ChevronDown aria-hidden />
      </p>

      <div className="vxt-facts">
        <Fact icon={<User aria-hidden />} k="مقدم الطلب" v={t.requested_by_name || "—"} />
        <Fact icon={<Network aria-hidden />} k="جهة الطلب" v={t.department || "—"} />
        <Fact
          icon={<Database aria-hidden />}
          k="المبلغ المطلوب"
          v={<span className="num">{money(t)}</span>}
        />
        <Fact
          className="wide"
          icon={<Building2 aria-hidden />}
          k="المستفيد"
          v={payeeOf(t)}
          x={bank || null}
        />
        <Fact
          className="mid"
          icon={<CalendarCheck aria-hidden />}
          k="تاريخ الطلب"
          v={<span className="num">{cairoDay(t.created_at)}</span>}
        />
      </div>

      <section className="vxt-sec">
        <h3>
          <Target aria-hidden /> الغرض من التحويل
        </h3>
        <div className="vxt-box">
          {purposeLabel(t.purpose)}
          {category ? ` — ${category}` : ""}
          {t.booking_title ? `\n${t.booking_title}` : ""}
        </div>
        <div className="vxt-meta">
          <span>
            <Landmark aria-hidden /> التحويل من:{" "}
            {t.approved_account_name ||
              t.source_account_name ||
              (t.source_kind === "cashbox" ? "خزينة" : "البنك — تحدده الحسابات")}
          </span>
          {t.booking_ref ? (
            <span>
              <FileText aria-hidden /> الحجز:{" "}
              <Link
                to="/booking-stages"
                search={{ open: t.reservation_id } as never}
                className="num text-[var(--t-acc)] underline-offset-2 hover:underline"
              >
                {t.booking_ref}
              </Link>
            </span>
          ) : null}
          {t.party_name && t.party_name !== payeeOf(t) ? (
            <span>
              <Building2 aria-hidden /> {t.party_name}
            </span>
          ) : null}
        </div>
      </section>

      {t.purpose.startsWith("supplier_") && pending ? (
        <NettingHint party={t.party_id} currency={t.currency} amount={Number(t.amount)} />
      ) : null}
      <RequestWhtLine t={t} />
      <PayByLine t={t} />
      {t.purpose === "supplier_deposit" && (
        <BatchNote id={t.id} currency={t.currency} what="info" />
      )}

      <Attachments t={t} />

      <section className="vxt-sec">
        <h3>
          <NotebookPen aria-hidden /> ملاحظات الطلب
        </h3>
        <div className="vxt-box">
          {t.description?.trim() || "لا توجد ملاحظات مرفقة بهذا الطلب."}
        </div>
      </section>

      <HistoryBlock t={t} />

      {pending || canReject ? (
        <div className="vxt-actions">
          {pending ? (
            <button type="button" className="vxt-btn ok" onClick={() => setDialog("approve")}>
              <Check aria-hidden /> اعتماد التحويل
            </button>
          ) : null}
          <button type="button" className="vxt-btn no" onClick={() => setDialog("reject")}>
            <X aria-hidden /> رفض الطلب
          </button>
        </div>
      ) : null}

      {dialog === "approve" ? <ApproveModal t={t} onClose={() => setDialog(null)} /> : null}
      {dialog === "reject" ? <RejectModal t={t} onClose={() => setDialog(null)} /> : null}
    </>
  );
}

/** Only the finance transfer receipt exists today (uploaded when the money is sent). */
function Attachments({ t }: { t: TransferRequest }) {
  const [view, setView] = useState<string | null>(null);
  const open = useMutation({
    mutationFn: () => receiptUrl(t.receipt_path),
    onError: () => toast.error("تعذر فتح المرفق. جرّب تاني."),
  });
  const files = t.receipt_path ? [t.receipt_path] : [];
  const name = (p: string) => p.split("/").pop() ?? p;
  const ext = (p: string) => (p.split(".").pop() ?? "").slice(0, 4).toUpperCase();
  const isPdf = (p: string) => /\.pdf$/i.test(p);
  return (
    <section className="vxt-sec">
      <h3>
        <Paperclip aria-hidden /> المرفقات (<span className="num">{files.length}</span>)
      </h3>
      {files.length ? (
        <div className="vxt-files">
          {files.map((p) => (
            <div key={p} className="vxt-file">
              <span className="n">
                <span className="vxt-doc" aria-hidden>
                  {ext(p)}
                </span>
                <span className="min-w-0">
                  <b>إيصال التحويل</b>
                  <span className="num block truncate">{name(p)}</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  className="vxt-see"
                  disabled={open.isPending}
                  onClick={() => open.mutate(undefined, { onSuccess: (u) => setView(u) })}
                >
                  <Eye aria-hidden /> عرض
                </button>
                <button
                  type="button"
                  className="vxt-dl"
                  disabled={open.isPending}
                  aria-label="تنزيل"
                  onClick={() =>
                    open.mutate(undefined, {
                      onSuccess: (u) => {
                        const a = document.createElement("a");
                        a.href = u;
                        a.download = name(p);
                        a.target = "_blank";
                        a.rel = "noopener";
                        a.click();
                      },
                    })
                  }
                >
                  <Download />
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="vxt-box text-[var(--t-tx2)]">
          لا توجد مرفقات بهذا الطلب. إيصال التحويل بيتحط هنا لما الحسابات تحوّل.
        </div>
      )}
      {view ? (
        <Dialog open onOpenChange={(o) => !o && setView(null)}>
          <DialogContent className="vxt-modal max-w-3xl" dir="rtl">
            <DialogTitle>إيصال التحويل — {t.ref}</DialogTitle>
            <DialogDescription className="sr-only">معاينة المرفق</DialogDescription>
            {isPdf(t.receipt_path) ? (
              <iframe title="إيصال التحويل" src={view} className="h-[70vh] w-full rounded-lg" />
            ) : (
              <img
                src={view}
                alt="إيصال التحويل"
                className="max-h-[70vh] w-full rounded-lg object-contain"
              />
            )}
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  );
}

/** what happened to the request, from its own dates (created → decided → transferred) */
function HistoryBlock({ t }: { t: TransferRequest }) {
  const steps: [string, string | null, string | null, string | null][] = [
    ["اتطلب", t.created_at, t.requested_by_name, null],
    [
      t.status === "rejected" ? "اترفض" : "اتعتمد",
      t.decided_at,
      t.decided_by_name,
      t.decision_note || null,
    ],
    [
      "اتحوّل",
      t.executed_at,
      t.executed_by_name,
      [t.paid_from, t.transfer_ref ? `رقم التحويل ${t.transfer_ref}` : ""]
        .filter(Boolean)
        .join(" — ") || null,
    ],
  ];
  const done = steps.filter(([, at]) => !!at);
  return (
    <details className="vxt-hist vxt-sec">
      <summary>
        <h3>
          <History aria-hidden /> سجل القرار
        </h3>
      </summary>
      <ol className="vxt-box grid gap-2 !whitespace-normal">
        {done.map(([what, at, by, note]) => (
          <li key={what} className="text-sm">
            <span className="font-bold">{what}</span>{" "}
            <span className="text-[var(--t-tx2)]">
              {by ? `— ${by} ` : ""}· <span className="num">{dateTimeAr(at as string)}</span>
            </span>
            {note ? <span className="block text-[var(--t-tx2)]">{note}</span> : null}
          </li>
        ))}
        {t.status === "approved" ? (
          <li className="text-sm text-[var(--t-acc)]">مستني الحسابات تحوّله في «التحويلات».</li>
        ) : null}
      </ol>
    </details>
  );
}

function useDone() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: trKeys.all });
    void qc.invalidateQueries({ queryKey: gmKeys.inbox });
  };
}

const accountLabel = (a: SourceAccount) =>
  `${a.kind === "cashbox" ? "خزينة" : a.kind === "wallet" ? "محفظة" : "حساب"}: ${a.name}${
    a.bank_name ? ` — ${a.bank_name}` : ""
  } (${a.currency})`;

function Summary({ t, full = true }: { t: TransferRequest; full?: boolean }) {
  const items: [string, ReactNode][] = [
    [
      "رقم الطلب",
      <span key="r" className="num">
        {t.ref}
      </span>,
    ],
    ...(full ? ([["المستفيد", payeeOf(t)]] as [string, ReactNode][]) : []),
    [
      "المبلغ المطلوب",
      <span key="a" className="num">
        {money(t)}
      </span>,
    ],
    ...(full ? ([["جهة الطلب", t.department || "—"]] as [string, ReactNode][]) : []),
  ];
  return (
    <dl className="sum">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ModalHead({ tone, title, text }: { tone: "ok" | "no"; title: string; text: string }) {
  return (
    <div className="mh">
      <span className={cn("ic", tone)}>
        {tone === "ok" ? <CircleCheck aria-hidden /> : <CircleX aria-hidden />}
      </span>
      <div>
        <DialogTitle className="text-[17px] font-extrabold">{title}</DialogTitle>
        <DialogDescription className="mt-0.5 text-[12.5px] text-[var(--t-tx2)]">
          {text}
        </DialogDescription>
      </div>
    </div>
  );
}

function ApproveModal({ t, onClose }: { t: TransferRequest; onClose: () => void }) {
  const done = useDone();
  const sources = useQuery(sourcesQuery);
  const [account, setAccount] = useState(
    t.source_kind === "cashbox" ? (t.source_account_id ?? "") : "",
  );
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const accounts = (sources.data ?? []).filter((a) => a.currency === t.currency);
  const save = useMutation({
    mutationFn: () => decideRequest(t.id, true, account || null, note.trim()),
    onSuccess: () => {
      toast.success(`تم اعتماد الطلب ${t.ref} — هيظهر للحسابات في «التحويلات» للتنفيذ.`);
      done();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الاعتماد"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="vxt-modal max-w-[520px] gap-4" dir="rtl">
        <ModalHead
          tone="ok"
          title="هل أنت متأكد من اعتماد طلب التحويل؟"
          text="الاعتماد مش تحويل — الطلب هيروح للحسابات للتنفيذ."
        />
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            save.mutate();
          }}
        >
          <Summary t={t} />
          <BatchNote id={t.id} currency={t.currency} canReject />
          <label className="fld">
            <span className="lb">التحويل من</span>
            <select className="in" value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">
                {t.source_kind === "cashbox" ? "نفس الخزينة المطلوبة" : "تحدده الحسابات"}
              </option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {accountLabel(a)}
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <span className="lb">
              ملاحظة على الاعتماد <small>(اختياري)</small>
            </span>
            <textarea
              className="in"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              placeholder="اكتب ملاحظة للحسابات…"
            />
          </label>
          <div className="flow" aria-label="مراحل الطلب">
            <b>اتطلب</b>
            <ChevronLeft aria-hidden />
            <b className="now">معتمد — بانتظار التنفيذ المالي</b>
            <ChevronLeft aria-hidden />
            <b>تم التحويل</b>
          </div>
          {error ? <p className="err">{error}</p> : null}
          <div className="mf">
            <button type="submit" className="vxt-btn ok" disabled={save.isPending}>
              <Check aria-hidden />
              {save.isPending ? "بيتحفظ…" : "اعتماد التحويل"}
            </button>
            <button
              type="button"
              className="vxt-btn ghost"
              onClick={onClose}
              disabled={save.isPending}
            >
              رجوع
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RejectModal({ t, onClose }: { t: TransferRequest; onClose: () => void }) {
  const done = useDone();
  const [reason, setReason] = useState("");
  const [more, setMore] = useState("");
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      decideRequest(
        t.id,
        false,
        null,
        [reason.trim(), more.trim()].filter(Boolean).join("\n").slice(0, 1000),
      ),
    onSuccess: () => {
      toast.success(`اترفض الطلب ${t.ref}`);
      done();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "تعذر الرفض"),
  });
  const missing = tried && !reason.trim();
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="vxt-modal max-w-[520px] gap-4" dir="rtl">
        <ModalHead
          tone="no"
          title="هل أنت متأكد من رفض طلب التحويل؟"
          text={
            t.status === "approved"
              ? "الطلب ده اتعتمد قبل كده ولسه ما اتحوّلش — رفضه هيشيله من «التحويلات»."
              : "السبب هيظهر لمقدم الطلب، والقرار بيتسجل في سجل الطلب."
          }
        />
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            setTried(true);
            if (!reason.trim()) return;
            save.mutate();
          }}
        >
          <Summary t={t} full={false} />
          <BatchNote id={t.id} currency={t.currency} />
          <label className="fld">
            <span className="lb">
              سبب الرفض <span className="text-[var(--t-bad)]">*</span>
            </span>
            <input
              className="in"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-required="true"
              aria-invalid={missing}
              maxLength={300}
            />
            {missing ? <span className="err">اكتب سبب الرفض</span> : null}
          </label>
          <label className="fld">
            <span className="lb">
              ملاحظات إضافية <small>(اختياري)</small>
            </span>
            <textarea
              className="in"
              value={more}
              onChange={(e) => setMore(e.target.value)}
              maxLength={700}
            />
          </label>
          {error ? <p className="err">{error}</p> : null}
          <div className="mf">
            <button type="submit" className="vxt-btn no" disabled={save.isPending}>
              <X aria-hidden />
              {save.isPending ? "بيتحفظ…" : "رفض الطلب"}
            </button>
            <button
              type="button"
              className="vxt-btn ghost"
              onClick={onClose}
              disabled={save.isPending}
            >
              رجوع
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** «اعتمد المختار»: one decision per request through the same RPC; each one checked by the server on its own */
function BulkApproveModal({
  rows,
  onClose,
  onDone,
}: {
  rows: readonly TransferRequest[];
  onClose: () => void;
  onDone: (approved: string[]) => void;
}) {
  const done = useDone();
  const [note, setNote] = useState("");
  const [failed, setFailed] = useState<{ ref: string; why: string }[]>([]);
  const save = useMutation({
    mutationFn: async () => {
      const ok: string[] = [];
      const bad: { ref: string; why: string }[] = [];
      for (const t of rows) {
        try {
          await decideRequest(t.id, true, null, note.trim());
          ok.push(t.id);
        } catch (e) {
          bad.push({ ref: t.ref, why: e instanceof Error ? e.message : "تعذر الاعتماد" });
        }
      }
      return { ok, bad };
    },
    onSuccess: ({ ok, bad }) => {
      done();
      onDone(ok);
      if (ok.length)
        toast.success(`اتعتمد ${ok.length} طلب — عند الحسابات في «التحويلات» عشان يتحوّلوا`);
      if (bad.length) setFailed(bad);
      else onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="vxt-modal max-w-xl gap-4" dir="rtl">
        <ModalHead
          tone="ok"
          title={`هل أنت متأكد من اعتماد ${rows.length} طلب تحويل؟`}
          text="كل طلب بيتعتمد بنفس شروطه، والطلب المجمّع بيتعتمد بكل حجوزاته. الاعتماد مش تحويل."
        />
        {rows
          .filter((t) => t.purpose === "supplier_deposit")
          .map((t) => (
            <BatchNote key={t.id} id={t.id} currency={t.currency} />
          ))}
        {failed.length ? (
          <div className="grid gap-2">
            <p className="err">الطلبات دي ما اتعتمدتش:</p>
            <ul className="grid gap-1 text-sm">
              {failed.map((x) => (
                <li key={x.ref} className="rounded-lg border border-[var(--t-line)] p-2">
                  <span className="num font-bold">{x.ref}</span> — {x.why}
                </li>
              ))}
            </ul>
            <div className="mf">
              <button type="button" className="vxt-btn ghost" onClick={onClose}>
                تمام
              </button>
            </div>
          </div>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="max-h-64 overflow-auto rounded-xl border border-[var(--t-line)]">
              <table className="w-full text-sm">
                <tbody>
                  {rows.map((t) => (
                    <tr key={t.id} className="border-b border-[var(--t-line)] last:border-0">
                      <td className="p-2 font-semibold">
                        <span className="num">{t.ref}</span>
                      </td>
                      <td className="p-2">{payeeOf(t)}</td>
                      <td className="p-2">{t.department || "—"}</td>
                      <td className="p-2 text-end font-bold">
                        <span className="num">{money(t)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="flex items-center gap-2 text-sm">
              <Info className="size-4 text-[var(--t-acc)]" aria-hidden /> الإجمالي:{" "}
              <span className="num font-bold">{totalsText(rows)}</span>
            </p>
            <label className="fld">
              <span className="lb">
                ملاحظة على الاعتماد <small>(اختياري، على كل الطلبات)</small>
              </span>
              <textarea
                className="in"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={1000}
              />
            </label>
            <div className="mf">
              <button
                type="submit"
                className="vxt-btn ok"
                disabled={save.isPending || !rows.length}
              >
                <Check aria-hidden />
                {save.isPending ? "بيتعتمد…" : `اعتمد ${rows.length} طلب`}
              </button>
              <button
                type="button"
                className="vxt-btn ghost"
                onClick={onClose}
                disabled={save.isPending}
              >
                رجوع
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
