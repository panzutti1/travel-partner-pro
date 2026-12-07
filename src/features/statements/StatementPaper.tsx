// «كشف حساب» as a document — the owner's redesign 2026-11-20 («Premium Travel Account Statement», reference
// «Rose_Travel_Redesigned_Statement.pdf»): A4 LANDSCAPE (1123×794), navy + gold.
//   1. cover (navy, globe + flight route, client / reference / currency / issued / outstanding)
//   2. «01 / FINANCIAL OVERVIEW» — four figures (the balance on navy) + account details + the file card
//   3. «02 / BOOKING REGISTER» — a compact table, ONE ROW PER ROOM (same rows as the Excel statement), the
//      booking's paid / remaining split over its rows; rows are measured and laid on as many pages as needed
//      (header repeated, nothing cut), totals on the last page — made for hundreds of bookings
//   4. «03 / PAYMENT LEDGER» — every payment that counts (no transfer finance hasn't confirmed), then the
//      reconciliation (opening + bookings − payments − discounts = closing) and the 15-day note.
// The same paper serves suppliers (cost side, payments to him, what we owe). The customer's paper never shows
// a stage, «فندق خارجي / داخلي», suppliers or costs. Scoped CSS `.vxs`; every page is `[data-pdf-page]`.
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/montserrat/800.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import { CalendarDays, Coins, FileText, User, Wallet } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { OffscreenStage } from "@/components/app/OffscreenStage";
import { logoUrl, type Company } from "@/features/company/api";
import type { StatementRow } from "@/features/finance/api";
import type { StatementDetail } from "./api";
import {
  countsText,
  countText,
  customerBookings,
  customerMoney,
  period,
  type CustMoneyRow,
} from "./customer-sheet";
import { paperModel } from "./paper";

export const PAGE_W = 1123;
export const PAGE_H = 794;
const PAD_X = 40;
const PAD_TOP = 30;
/** bottom padding + the footer line */
const PAD_BOTTOM = 58;
const BODY = PAGE_H - PAD_TOP - PAD_BOTTOM;

export const STATEMENT_CSS = `
.vxs{--navy:#15233b;--gold:#c4a26b;--gold2:#e2c99a;--cream:#f7f6f1;--card:#ffffff;--beige:#ebe6db;
 --ink:#1d2533;--muted:#8a919e;--line:#e2dfd7;--due:#c06a2b;
 font-family:"Readex Pro Variable","Readex Pro","Noto Sans Arabic",Tahoma,Arial,sans-serif;color:var(--ink);
 font-size:10px;line-height:1.5;font-variant-numeric:tabular-nums;direction:ltr}
.vxs *{box-sizing:border-box}
.vxs .page{width:${PAGE_W}px;height:${PAGE_H}px;position:relative;overflow:hidden;background:var(--cream);
 padding:${PAD_TOP}px ${PAD_X}px 0}
.vxs .ar{direction:rtl;unicode-bidi:isolate}
.vxs .ltr{direction:ltr;unicode-bidi:isolate}
.vxs .caps{text-transform:uppercase;letter-spacing:2.4px;font-size:7.5px}
.vxs .gold{color:var(--gold)}
.vxs .muted{color:var(--muted)}
.vxs .due{color:var(--due)}
.vxs .brand{display:flex;align-items:center;gap:12px}
.vxs .brand img{max-height:46px;max-width:150px;object-fit:contain}
.vxs .wordmark{font-size:13px;letter-spacing:3px;font-weight:500}
.vxs .cover{background:#06172f;color:#f7f8fa;padding:0;font-family:"Inter","Cairo",Arial,sans-serif}
.vxs .cover .bgimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center}
.vxs .cover .mont{font-family:"Montserrat","Inter",Arial,sans-serif}
.vxs .cover .brandBox{position:absolute;left:67px;top:54px}
.vxs .cover .brand{gap:12px}
.vxs .cover .brand img{max-height:40px;max-width:120px}
.vxs .cover .wordmark{font-family:"Montserrat",sans-serif;font-size:32px;font-weight:600;letter-spacing:8px;line-height:1.1;color:#f7f8fa}
.vxs .cover .wordmark .gold{color:#e0b268}
.vxs .cover .wordmark.longBrand{font-size:19px;letter-spacing:1.5px;white-space:nowrap}
.vxs .cover .wordmark.veryLongBrand{font-size:14px;letter-spacing:.7px;white-space:nowrap}
.vxs .cover .tagline{font-family:"Montserrat",sans-serif;font-size:10px;font-weight:500;letter-spacing:4.6px;color:#d9dee8;margin-top:12px;padding-left:2px}
.vxs .cover .meta{position:absolute;left:430px;top:62px;border-left:1.5px solid #d6a65b;padding:0 0 0 22px;height:54px;
 font-family:"Montserrat",sans-serif;font-size:7.8px;font-weight:500;letter-spacing:2.6px;line-height:17px;color:#d9dee8;text-transform:uppercase;text-align:left}
.vxs .cover .eyebrow{position:absolute;left:76px;top:164px;font-family:"Montserrat",sans-serif;font-size:10px;font-weight:500;letter-spacing:5.2px;color:#e0b268;text-transform:uppercase}
.vxs .cover .eyebrow:after{content:"";display:block;width:41px;height:2px;background:#d6a65b;margin-top:15px}
.vxs .cover h1{position:absolute;left:75px;top:206px;margin:0;font-family:"Montserrat",sans-serif;font-size:48px;line-height:1.08;font-weight:700;letter-spacing:.2px;color:#f7f8fa}
.vxs .cover h1 b{display:block;font-weight:800;background:linear-gradient(90deg,#f3c777,#d6a65b 60%,#e8b86a);-webkit-background-clip:text;background-clip:text;color:transparent}
.vxs .cover .arTitle{position:absolute;left:76px;top:322px;margin:0;font-family:"Cairo",sans-serif;font-size:28px;font-weight:700;line-height:1.3;color:#f7f8fa;direction:rtl;unicode-bidi:isolate}
.vxs .cover .tag{position:absolute;left:76px;top:376px;width:445px;margin:0;font-family:"Inter",sans-serif;font-size:13px;line-height:1.55;font-weight:400;color:#e1e6ee}
.vxs .cover .pill{position:absolute;left:76px;top:439px;height:34px;display:flex;align-items:center;gap:12px;padding:0 20px 0 16px;margin:0;
 border:1.2px solid #d6a65b;border-radius:18px;font-family:"Montserrat",sans-serif;font-size:9.3px;font-weight:600;letter-spacing:2.6px;color:#f3c777;white-space:nowrap}
.vxs .cover .pill svg{width:18px;height:18px;flex:none}
.vxs .cover .strip{position:absolute;left:38px;right:38px;top:640px;height:90px;display:grid;
 grid-template-columns:235fr 203fr 160fr 201fr 248fr;gap:0;padding:0;border:0;background:none}
.vxs .cover .strip:before,.vxs .cover .strip:after{content:"";position:absolute;left:0;right:0;height:1px;
 background:linear-gradient(90deg,rgba(214,166,91,0),rgba(214,166,91,.85) 18%,rgba(243,199,119,.95) 50%,rgba(214,166,91,.85) 82%,rgba(214,166,91,0))}
.vxs .cover .strip:before{top:0}.vxs .cover .strip:after{bottom:0}
.vxs .cover .strip>div{position:relative;display:flex;align-items:center;gap:12px;padding:0 16px;margin:18px 0;border-left:1px solid rgba(214,166,91,.7);min-width:0}
.vxs .cover .strip>div:first-child{border-left:0;padding-left:24px}
.vxs .cover .strip svg{width:23px;height:23px;flex:none;color:#e0b268}
.vxs .cover .strip .cell{min-width:0;flex:1}
.vxs .cover .strip label{display:block;margin:0 0 7px;font-family:"Montserrat",sans-serif;font-size:7.6px;font-weight:600;letter-spacing:2.6px;color:#d6a65b;text-transform:uppercase}
.vxs .cover .strip b{display:block;font-family:"Inter","Cairo",sans-serif;font-size:14px;font-weight:700;line-height:1.25;color:#f7f8fa;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vxs .cover .strip b.ar{font-family:"Cairo","Inter",sans-serif;font-size:16px;text-align:left}
.vxs .cover .strip b.sm{font-size:11px;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.3}
.vxs .cover .strip .owe b{color:#f3c777;font-size:19px}
.vxs .cover .strip .owe b.sm{font-size:13px}
.vxs .head{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:14px;
 border-bottom:1px solid var(--line);margin-bottom:16px}
.vxs .head .kicker{color:var(--gold)}
.vxs .head h2{margin:8px 0 2px;font-size:19px;font-weight:700;color:var(--navy)}
.vxs .head .sub{color:var(--muted);font-size:8px;letter-spacing:1.2px;text-transform:uppercase}
.vxs .head .rule{width:52px;height:2px;background:var(--gold);margin-top:10px}
.vxs .head .right{text-align:right;padding-top:16px}
.vxs .head .right .wordmark{color:var(--navy);font-size:11px;font-weight:600}
.vxs .head .right .brand{justify-content:flex-end}
.vxs .head .right .brand img{max-height:30px}
.vxs .head .right .acct{color:var(--muted);margin-top:6px}
.vxs .foot{position:absolute;left:${PAD_X}px;right:${PAD_X}px;bottom:20px;border-top:1px solid var(--line);
 padding-top:8px;display:flex;justify-content:space-between;color:var(--muted);font-size:7px;letter-spacing:1.3px;
 text-transform:uppercase}
.vxs .foot b{color:var(--navy);font-weight:600}
.vxs .cards{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.vxs .fig{background:var(--card);border:1px solid var(--line);border-radius:4px;padding:16px 14px 12px;min-height:84px}
.vxs .fig label{display:block;text-align:right;color:var(--muted);font-size:8.5px}
.vxs .fig .en{display:block;text-align:right;font-size:6.5px;letter-spacing:1.6px;text-transform:uppercase;
 color:var(--muted);margin-top:2px}
.vxs .fig b{display:block;margin-top:12px;font-size:17px;font-weight:500;color:var(--navy)}
.vxs .fig small{color:var(--muted);font-size:7px;letter-spacing:1px}
.vxs .fig.hero{background:var(--navy);border-color:var(--navy)}
.vxs .fig.hero label,.vxs .fig.hero .en,.vxs .fig.hero small{color:#aab3c4}
.vxs .fig.hero b{color:var(--gold2)}
.vxs .split{display:grid;grid-template-columns:2.05fr 1fr;gap:16px;margin-top:18px}
.vxs .details{background:var(--card);border:1px solid var(--line);border-radius:4px;padding:14px 18px}
.vxs .details h3{margin:0 0 6px;text-align:right;font-size:11px;color:var(--navy)}
.vxs .drow{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #efede7;padding:5px 0}
.vxs .drow:last-child{border-bottom:0}
.vxs .drow .k{color:var(--ink);font-size:8.5px}
.vxs .drow .k em{font-style:normal;color:var(--muted);margin-left:6px;font-size:8px}
.vxs .drow .v{font-weight:600;font-size:9.5px}
.vxs .file{background:var(--beige);border-radius:4px;padding:20px 18px;position:relative;overflow:hidden}
.vxs .file .code{font-size:20px;color:var(--navy);margin-top:6px;letter-spacing:1px}
.vxs .file p{text-align:right;color:#5b6170;font-size:8.5px;line-height:1.9;margin:40px 0 0}
.vxs .file .rec{margin-top:26px;color:var(--muted)}
.vxs .file svg{position:absolute;right:16px;bottom:14px;width:46px;height:46px;opacity:.55}
.vxs .metaRow{display:flex;justify-content:space-between;align-items:center;margin-bottom:9px;color:var(--muted);font-size:8px}
.vxs table{width:100%;border-collapse:collapse;table-layout:fixed;direction:rtl;background:var(--card)}
.vxs th{background:var(--navy);color:#fff;font-weight:500;font-size:8px;padding:7px 6px;text-align:right}
.vxs th.num,.vxs td.num{text-align:left;direction:ltr}
.vxs td{padding:3px 6px;border-bottom:1px solid #ecebe5;vertical-align:middle;font-size:8.4px;line-height:1.3;overflow-wrap:anywhere}
.vxs tbody tr:nth-child(even) td{background:#f8f8f5}
.vxs td .s{display:block;color:var(--muted);font-size:6.9px;margin-top:0}
.vxs td.ref{font-weight:600;color:var(--navy);direction:ltr;text-align:right}
.vxs tr.start td:first-child{box-shadow:inset -3px 0 0 var(--gold)}
.vxs td.cont{color:#a7adb8;font-size:7.4px;font-weight:400}
.vxs td.neg{color:var(--due)}
.vxs tfoot td{background:var(--beige)!important;font-weight:700;font-size:9px;border-bottom:0}
.vxs .empty{background:var(--card);border:1px dashed var(--line);padding:30px;text-align:center;color:var(--muted)}
.vxs .recon{margin-top:16px}
.vxs .recon .cards{grid-template-columns:repeat(3,1fr)}
.vxs .formula{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:flex-start;margin-top:12px;
 color:#5b6170;font-size:8.5px;direction:rtl}
.vxs .formula b{color:var(--navy)}
.vxs .note{margin-top:10px;text-align:right;color:var(--muted);font-size:7.8px;direction:rtl}

/* Premium financial overview: strictly presentation-only; other pages inherit original styling. */
.vxs .overviewLuxury{background:radial-gradient(ellipse at 63% 11%,#203a59 0%,#0c223b 28%,#06172f 75%);color:#f7f8fa;font-family:"Inter","Cairo",sans-serif}
.vxs .overviewLuxury:before{content:"";position:absolute;left:285px;top:65px;width:510px;height:93px;background:radial-gradient(ellipse at center,rgba(234,171,91,.16),transparent 70%);pointer-events:none}
.vxs .overviewLuxury .ovFlight{position:absolute;left:378px;top:21px;width:370px;height:122px;pointer-events:none;opacity:.86}
.vxs .overviewLuxury .ovFlight svg{width:100%;height:100%}
.vxs .overviewLuxury .head{position:relative;z-index:1;border-bottom:0;margin-bottom:19px;padding-bottom:0}
.vxs .overviewLuxury .head .kicker{font-family:"Montserrat",sans-serif;font-size:9px;letter-spacing:3px;color:#e8b866;font-weight:600}
.vxs .overviewLuxury .head h2{font-family:"Cairo",sans-serif;color:#fff;font-size:29px;margin:7px 0 3px;line-height:1.35}
.vxs .overviewLuxury .head .sub{font-family:"Montserrat","Cairo",sans-serif;color:#e5e8ef;font-size:9px;letter-spacing:2.2px}
.vxs .overviewLuxury .head .rule{width:58px;height:2px;background:#f3c777;margin-top:12px}
.vxs .overviewLuxury .head .right{padding-top:11px}
.vxs .overviewLuxury .head .right .wordmark{font-family:"Montserrat",sans-serif;font-size:15px;font-weight:700;letter-spacing:3px;color:#fff}
.vxs .overviewLuxury .head .right .acct{color:#cdd5e0;font-family:"Montserrat",sans-serif;letter-spacing:2.1px;font-size:7.2px}
.vxs .overviewLuxury .cards{position:relative;z-index:1;gap:12px}
.vxs .overviewLuxury .fig{border:1px solid rgba(219,166,92,.64);border-radius:12px;background:linear-gradient(135deg,rgba(32,52,76,.7),rgba(9,27,48,.87));height:118px;min-height:118px;padding:14px 17px;box-shadow:inset 0 1px rgba(255,255,255,.075);position:relative;overflow:hidden}
.vxs .overviewLuxury .fig:before{content:"";position:absolute;top:16px;left:16px;width:25px;height:25px;border:1.5px solid #e6b463;border-radius:6px;opacity:.95;transform:rotate(-9deg)}
.vxs .overviewLuxury .fig:after{content:"";position:absolute;top:22px;left:24px;width:9px;height:9px;border-top:1px solid #e6b463;border-bottom:1px solid #e6b463;opacity:.8}
.vxs .overviewLuxury .fig label{font-family:"Cairo",sans-serif;font-weight:700;color:#f4f6fa;font-size:10px}
.vxs .overviewLuxury .fig .en{font-family:"Montserrat",sans-serif;letter-spacing:1.8px;color:#e1e3ea;font-weight:600;font-size:6.5px}
.vxs .overviewLuxury .fig b{font-family:"Inter",sans-serif;color:#f8f9fc;font-size:25px;font-weight:700;margin-top:18px;line-height:1.0}
.vxs .overviewLuxury .fig small{display:block;margin-top:6px;color:#e7e9f1;font-family:"Montserrat",sans-serif;font-weight:600;font-size:8px}
.vxs .overviewLuxury .fig.hero{border-color:#f0be70;background:linear-gradient(125deg,#3d3540 0%,#13243b 50%,#091c32 100%);box-shadow:inset 0 1px 0 #ffdea7,0 0 13px rgba(225,166,82,.12)}
.vxs .overviewLuxury .fig.hero b,.vxs .overviewLuxury .fig.hero small{color:#f3c777}
.vxs .overviewLuxury .fig.hero:after{width:110px;height:70px;left:auto;right:-14px;top:auto;bottom:-43px;border:0;border-radius:50%;box-shadow:0 -4px 0 #d5a056,0 -9px 0 rgba(213,160,86,.7),0 -15px 0 rgba(213,160,86,.4),0 -23px 0 rgba(213,160,86,.2);transform:rotate(-17deg)}
.vxs .overviewLuxury .split{position:relative;z-index:1;grid-template-columns:2.05fr 1fr;margin-top:19px;gap:14px}
.vxs .overviewLuxury .details{height:380px;overflow:hidden;padding:16px 18px 10px;border:1px solid #cba46c;border-radius:12px;background:linear-gradient(125deg,rgba(22,42,66,.89),rgba(5,22,42,.87));box-shadow:inset 0 1px rgba(245,221,175,.13)}
.vxs .overviewLuxury .details h3{font-family:"Cairo",sans-serif;font-size:14px;color:#f7f8fa;margin-bottom:16px}
.vxs .overviewLuxury .drow{padding:7px 12px;min-height:29px;border:0}
.vxs .overviewLuxury .drow:nth-of-type(even){background:rgba(46,75,109,.27)}
.vxs .overviewLuxury .drow .k{font-family:"Inter",sans-serif;color:#fff;font-size:9.5px;font-weight:500}
.vxs .overviewLuxury .drow .k em{font-family:"Cairo",sans-serif;color:#e8edf5;font-size:9px;margin-left:14px}
.vxs .overviewLuxury .drow .v{font-family:"Inter","Cairo",sans-serif;color:#f7f8fa;font-size:10.4px;font-weight:700}
.vxs .overviewLuxury .file{height:380px;border:1px solid #d7ac70;border-radius:12px;background:linear-gradient(180deg,#e7ddd0 0%,#d8bba0 59%,#826d65 100%);padding:24px 24px;isolation:isolate}
.vxs .overviewLuxury .file:before{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(234,222,208,.98) 0%,rgba(232,211,187,.94) 52%,rgba(237,193,141,.25) 69%,rgba(17,30,53,.05) 100%);z-index:-1}
.vxs .overviewLuxury .file .code{font-family:"Cairo","Inter",sans-serif;font-weight:700;font-size:20px;color:#071c37;letter-spacing:0;margin-top:11px;line-height:1.5;direction:rtl;text-align:left;overflow-wrap:anywhere;max-height:65px;overflow:hidden}
.vxs .overviewLuxury .file .caps{font-family:"Montserrat",sans-serif;color:#192b42;font-weight:600;font-size:8px}
.vxs .overviewLuxury .file p{font-family:"Cairo",sans-serif;color:#0c1c34;font-weight:700;font-size:9.5px;line-height:1.9;margin:15px 0 0}
.vxs .overviewLuxury .file .rec{margin-top:13px}
.vxs .overviewLuxury .file .fileWing{position:absolute;bottom:0;left:0;right:0;height:163px;background:url("/customer-profile/statement-overview-wing.svg") center bottom/100% 100% no-repeat;z-index:-1;pointer-events:none}
.vxs .overviewLuxury .file>svg{display:none}
.vxs .overviewLuxury .ovWaves{position:absolute;left:0;right:0;bottom:51px;height:61px;pointer-events:none}
.vxs .overviewLuxury .ovWaves svg{width:100%;height:100%}
.vxs .overviewLuxury .foot{border-top:1px solid rgba(233,181,107,.65);color:#e5e9f0;bottom:19px;font-family:"Montserrat",sans-serif;font-size:7px;letter-spacing:1.7px}
.vxs .overviewLuxury .foot b{color:#f3c777}

/* NAVY/GOLD statement register and payment pages. Decorative backgrounds never replace financial data. */
.vxs .ledgerLuxury{background:radial-gradient(ellipse at 65% 22%,#132f4f 0%,#081d36 44%,#06172f 86%);color:#f9faff;font-family:"Inter","Cairo",sans-serif}
.vxs .ledgerLuxury:before{content:"";position:absolute;top:110px;left:300px;width:470px;height:50px;background:radial-gradient(ellipse,rgba(214,166,91,.18),transparent 70%);pointer-events:none}
.vxs .ledgerLuxury .head{position:relative;z-index:2;border:0;margin-bottom:14px;padding-bottom:3px}
.vxs .ledgerLuxury .head .kicker{font-family:"Montserrat",sans-serif;font-size:9px;letter-spacing:2.9px;color:#f3c777;font-weight:600}
.vxs .ledgerLuxury .head h2{font-family:"Cairo",sans-serif;font-size:27px;line-height:1.3;color:#fff;margin:7px 0 3px}
.vxs .ledgerLuxury .head .sub{font-family:"Montserrat","Cairo",sans-serif;font-size:9px;color:#f0f2f7;letter-spacing:1.25px}
.vxs .ledgerLuxury .head .rule{background:#f3c777;width:62px;height:2px;margin-top:10px}
.vxs .ledgerLuxury .head .right{padding-top:8px}
.vxs .ledgerLuxury .head .right .wordmark{font-family:"Montserrat",sans-serif;font-weight:700;font-size:15px;letter-spacing:2.7px;color:#f8faff}
.vxs .ledgerLuxury .head .right .acct{color:#dce2ed;font-size:7.4px}
.vxs .ledgerLuxury .ledgerFlight{position:absolute;left:360px;top:15px;width:370px;height:111px;opacity:.95;pointer-events:none}
.vxs .ledgerLuxury .ledgerFlight svg,.vxs .ledgerLuxury .ledgerWaves svg{width:100%;height:100%}
.vxs .ledgerLuxury .ledgerWaves{position:absolute;left:0;right:0;bottom:58px;height:63px;pointer-events:none}
.vxs .ledgerLuxury .ledgerFrame{position:absolute;z-index:0;left:27px;right:27px;top:162px;bottom:76px;border:1px solid #d6a65b;border-radius:14px;background:linear-gradient(145deg,rgba(4,18,38,.6),rgba(13,36,60,.38));box-shadow:inset 0 1px rgba(252,224,163,.22);pointer-events:none}
.vxs .ledgerLuxury .metaRow{position:relative;z-index:1;color:#edf0f6;gap:16px;margin:15px 6px 20px;font-size:9px}
.vxs .ledgerLuxury .metaRow .caps{font-family:"Montserrat",sans-serif;color:#f0c575;letter-spacing:1.5px;font-size:8px;white-space:nowrap}
.vxs .ledgerLuxury .ledgerTable{position:relative;z-index:1;width:calc(100% - 16px);margin:0 8px;table-layout:fixed;direction:rtl;border-collapse:separate;border-spacing:0;border:1px solid rgba(214,166,91,.65);border-radius:8px;overflow:hidden;background:transparent}
.vxs .ledgerLuxury .ledgerTable th{font-family:"Cairo",sans-serif;font-size:7.4px;font-weight:700;color:#fff;line-height:1.35;padding:9px 5px;background:linear-gradient(#705937,#272c33);border-left:1px solid rgba(246,202,131,.24);text-align:right;overflow-wrap:anywhere}
.vxs .ledgerLuxury .ledgerTable td{font-family:"Cairo","Inter",sans-serif;color:#edf1f8;font-size:8.5px;line-height:1.4;padding:7px 5px;border-bottom:1px solid rgba(196,162,107,.22);border-left:1px solid rgba(241,207,145,.09);background:rgba(5,24,45,.68)}
.vxs .ledgerLuxury .ledgerTable tbody tr:nth-child(even) td{background:rgba(29,55,83,.74)}
.vxs .ledgerLuxury .ledgerTable td.ref{color:#fff;font-weight:700}
.vxs .ledgerLuxury .ledgerTable td .s{color:#c5d0e0}
.vxs .ledgerLuxury .ledgerTable td.due{color:#f3c777}
.vxs .ledgerLuxury .ledgerTable td.neg{color:#ffb89b}
.vxs .ledgerLuxury .ledgerTable td.cont{color:#ccd4df}
.vxs .ledgerLuxury .ledgerTable tfoot td{font-weight:700;font-size:9px;color:#fff;background:linear-gradient(95deg,#51463c,#3b3531)!important;border-top:1px solid #d6a65b}
.vxs .ledgerLuxury .empty{position:relative;z-index:1;margin:18px 14px;background:rgba(12,31,56,.7);border:1px dashed rgba(214,166,91,.65);border-radius:10px;color:#f8f9fc;font-family:"Cairo",sans-serif;font-size:13px;padding:40px 18px}
.vxs .ledgerLuxury .foot{z-index:2;border-top:1px solid rgba(214,166,91,.7);color:#e5ebf5;font-family:"Montserrat",sans-serif;letter-spacing:1.8px;bottom:19px}
.vxs .ledgerLuxury .foot b{color:#f3c777}
.vxs .ledgerLuxury .recon .cards{display:none}
.vxs .ledgerLuxury .payHighlights{position:relative;z-index:1;display:grid;grid-template-columns:repeat(3,1fr);gap:15px;margin:8px 6px 20px}
.vxs .ledgerLuxury .payHighlights .fig{position:relative;min-height:114px;border:1px solid rgba(232,184,106,.7);border-radius:11px;padding:14px 19px 11px;background:linear-gradient(125deg,rgba(34,53,77,.8),rgba(5,23,44,.9));overflow:hidden}
.vxs .ledgerLuxury .payHighlights .fig label{font-family:"Cairo",sans-serif;color:#f6f8fc;font-size:11px;font-weight:700}
.vxs .ledgerLuxury .payHighlights .fig .en{color:#e3e8f1;font-size:7px;letter-spacing:1.7px}
.vxs .ledgerLuxury .payHighlights .fig b{font-family:"Inter",sans-serif;color:#fff;font-size:24px;margin-top:13px;font-weight:700}
.vxs .ledgerLuxury .payHighlights .fig small{font-size:8px;color:#e4e9ef}
.vxs .ledgerLuxury .payHighlights .fig.hero{border-color:#f6c370;box-shadow:inset 0 1px #f8d99d,0 0 12px rgba(234,175,80,.12);background:linear-gradient(115deg,#504335,#172a43 60%,#06172f)}
.vxs .ledgerLuxury .payHighlights .fig.hero b,.vxs .ledgerLuxury .payHighlights .fig.hero small{color:#f3c777}
.vxs .ledgerLuxury .payHighlights .fig.hero:after{content:"";position:absolute;right:-10px;bottom:-26px;width:100px;height:65px;border-top:1px solid #e6b466;border-radius:50%;box-shadow:0 -6px 0 rgba(214,166,91,.4),0 -12px 0 rgba(214,166,91,.24)}
.vxs .ledgerLuxury .recon{position:relative;z-index:1;margin:16px 9px 0}
.vxs .ledgerLuxury .recon .formula,.vxs .ledgerLuxury .recon .note{color:#e9edf4;font-family:"Cairo",sans-serif;font-size:9px}
.vxs .ledgerLuxury .recon .formula b{color:#f3c777}
.vxs .ledgerLuxury .recon .note{text-align:right}
`;

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** «17 NOV 2026» */
export function dayEn(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}
/** «15 – 20 NOV 2026» / «28 OCT – 3 NOV 2026» */
export function rangeEn(from: string, to: string): string {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(from);
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(to);
  if (!a || !b) return [dayEn(from), dayEn(to)].filter(Boolean).join(" — ");
  if (from === to) return dayEn(to);
  if (a[1] === b[1] && a[2] === b[2]) return `${Number(a[3])} – ${dayEn(to)}`;
  if (a[1] === b[1]) return `${Number(a[3])} ${MONTHS[Number(a[2]) - 1]} – ${dayEn(to)}`;
  return `${dayEn(from)} – ${dayEn(to)}`;
}
const money = (n: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/** Fill pages greedily: each page takes rows while their heights fit `cap`. */
export function fillPages(heights: number[], cap: number): number[][] {
  const pages: number[][] = [];
  let cur: number[] = [];
  let used = 0;
  heights.forEach((h, i) => {
    if (cur.length && used + h > cap) {
      pages.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(i);
    used += h;
  });
  if (cur.length || !pages.length) pages.push(cur);
  return pages;
}

type RegRow = {
  n: number;
  ref: string;
  start: boolean;
  name: string;
  title: string;
  service: string;
  checkIn: string;
  checkOut: string;
  roomType: string;
  meal: string;
  rooms: number | null;
  countWord: string;
  nights: number | null;
  total: number;
  paid: number;
  remaining: number;
};

const REG_COLS = [34, 92, 150, 180, 100, 90, 64, 48, 95, 95, 95];
const PAY_COLS = [100, 110, 100, 80, 150, 150, 130, 110, 113];

function Cols({ w }: { w: number[] }) {
  return (
    <colgroup>
      {w.map((x, i) => (
        <col key={i} style={{ width: x }} />
      ))}
    </colgroup>
  );
}

function RegRowView({ r, cont }: { r: RegRow; cont: boolean }) {
  return (
    <tr className={r.start ? "start" : ""}>
      <td>{r.n}</td>
      {r.start || cont ? (
        <td className="ref">{r.ref}</td>
      ) : (
        <td className="cont">تابع للحجز السابق</td>
      )}
      <td>{r.name || "—"}</td>
      <td>
        {r.title}
        {r.service && <span className="s">{r.service}</span>}
      </td>
      <td>
        <span className="ltr">{dayEn(r.checkIn) || "—"}</span>
        {r.checkOut && <span className="s ltr">{dayEn(r.checkOut)}</span>}
      </td>
      <td>
        {r.roomType || "—"}
        {r.meal && <span className="s">{r.meal}</span>}
      </td>
      <td>{countText(r.rooms, r.countWord) || "—"}</td>
      <td>{r.nights ?? "—"}</td>
      <td className={`num ${r.total < 0 ? "neg" : ""}`}>{money(r.total)}</td>
      <td className="num">{money(r.paid)}</td>
      <td className={`num ${r.remaining > 0.005 ? "due" : ""}`}>{money(r.remaining)}</td>
    </tr>
  );
}

function PayRowView({ x }: { x: CustMoneyRow }) {
  return (
    <tr>
      <td>
        <span className="ltr">{dayEn(x.date)}</span>
      </td>
      <td className="ref">{x.ref}</td>
      <td>{x.doc}</td>
      <td>{x.move}</td>
      <td>{x.way || "—"}</td>
      <td>{x.account || "—"}</td>
      <td>
        <span className="ltr">{x.transferRef || "—"}</span>
      </td>
      <td className={`num ${x.refund ? "neg" : ""}`}>
        {x.refund ? "-" : ""}
        {money(x.amount)}
      </td>
      <td>{x.notes || "—"}</td>
    </tr>
  );
}

export type StatementTail = {
  kicker: string;
  title: string;
  sub: ReactNode;
  acct?: string;
  section: string;
  body: (k: {
    fig: (label: string, en: string, v: number, hero?: boolean) => ReactNode;
  }) => ReactNode;
};

export function StatementPaper({
  d,
  rows,
  company,
  today,
  noCover = false,
  tail,
}: {
  d: StatementDetail;
  rows: readonly StatementRow[];
  company: Company;
  today: string;
  /** the second part of a combined customer + supplier statement starts at its overview (owner 2026-11-22) */
  noCover?: boolean;
  /** one more page in the same ledger look after the payments (the combined statement's net page) */
  tail?: StatementTail;
}) {
  const cust = d.side === "customer";
  const m = paperModel(d, rows, today);
  const per = period(d, today);
  const books = useMemo(() => customerBookings(d), [d]);
  const pays = useMemo(() => customerMoney(d), [d]);
  const reg: RegRow[] = useMemo(() => {
    const out: RegRow[] = [];
    let n = 0;
    for (const b of books)
      b.rows.forEach((r, i) => {
        n += 1;
        out.push({ ...r, n, ref: b.ref, start: i === 0 });
      });
    return out;
  }, [books]);
  // rooms, seats, tickets… each counted in its own word (owner 2026-11-25)
  const rooms = countsText(books.flatMap((b) => b.rows)) || "0";
  const body = m.ledger.filter((l) => !l.opening);
  const debit = body.reduce((s, l) => s + l.debit, 0);
  const credit = body.reduce((s, l) => s + l.credit, 0);
  const refunds = pays.filter((x) => x.refund).reduce((s, x) => s + x.amount, 0);
  const sum = (k: "total" | "paid" | "remaining") => reg.reduce((s, r) => s + r[k], 0);
  const owe = m.closing >= -0.005;
  const cur = d.currency;
  const year = per.to.slice(0, 4);
  const logo = logoUrl(company.logo_path);
  const nameEn = (company.name_en || company.name).trim();
  const [w1, ...wr] = nameEn.split(/\s+/);
  const brand = (
    <span className="brand">
      {logo && <img src={logo} alt="" crossOrigin="anonymous" />}
      <span
        className={cn(
          "wordmark",
          nameEn.length > 11 && "longBrand",
          nameEn.length > 24 && "veryLongBrand",
        )}
      >
        {w1?.toUpperCase()}{" "}
        {wr.length > 0 && <span className="gold">{wr.join(" ").toUpperCase()}</span>}
      </span>
    </span>
  );
  const W = {
    who: cust ? "Client" : "Supplier",
    title: cust ? "كشف حساب العميل" : "كشف حساب المورد",
    charged: cust ? "إجمالي قيمة الحجوزات" : "إجمالي المستحق للمورد",
    chargedEn: cust ? "Total bookings" : "Total payable",
    paid: cust ? "المبالغ المسددة" : "المبالغ المدفوعة للمورد",
    paidEn: cust ? "Payments received" : "Payments made",
    disc: cust ? "خصومات الحساب" : "خصومات من المورد",
    balance: owe
      ? cust
        ? "الرصيد المستحق على العميل"
        : "الرصيد المستحق للمورد"
      : cust
        ? "رصيد العميل لدينا"
        : "رصيدنا لدى المورد",
    balanceEn: owe ? "Outstanding balance" : "Credit balance",
  };

  // ---- measure the tables offscreen, then lay the rows on pages
  const regRef = useRef<HTMLTableSectionElement>(null);
  const payRef = useRef<HTMLTableSectionElement>(null);
  const regHeadRef = useRef<HTMLDivElement>(null);
  const payHeadRef = useRef<HTMLDivElement>(null);
  const reconRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ reg: number[][]; pay: number[][]; reconAlone: boolean }>(
    () => ({ reg: [reg.map((_, i) => i)], pay: [pays.map((_, i) => i)], reconAlone: false }),
  );
  const sig = `${d.generated_at}|${d.party.id}|${d.side}|${cur}|${d.from}|${d.to}|${reg.length}|${pays.length}`;
  useLayoutEffect(() => {
    const run = () => {
      const regCap = BODY - (regHeadRef.current?.offsetHeight ?? 150);
      const payCap = BODY - (payHeadRef.current?.offsetHeight ?? 110);
      const rh = Array.from(regRef.current?.children ?? []).map(
        (c) => (c as HTMLElement).offsetHeight,
      );
      const ph = Array.from(payRef.current?.children ?? []).map(
        (c) => (c as HTMLElement).offsetHeight,
      );
      // the last measured register row is the totals row: it must fit on the last page too
      const regPages = fillPages(rh, regCap).map((p) => p.filter((i) => i < reg.length));
      if (regPages.length > 1 && !regPages[regPages.length - 1]!.length) {
        // only the totals spilled over: move the last row with them
        const prev = regPages[regPages.length - 2]!;
        regPages[regPages.length - 1]!.push(prev.pop()!);
      }
      const payPages = fillPages(ph, payCap);
      const recon = reconRef.current?.offsetHeight ?? 220;
      const lastUsed = (payPages[payPages.length - 1] ?? []).reduce((s, i) => s + (ph[i] ?? 0), 0);
      setLayout({
        reg: regPages,
        pay: payPages,
        reconAlone: ph.length > 0 && lastUsed + recon > payCap,
      });
    };
    run();
    void document.fonts?.ready.then(run);
    const t = setTimeout(run, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const regPages = layout.reg.length ? layout.reg : [[]];
  const payPages = layout.pay.length ? layout.pay : [[]];
  const total =
    2 + regPages.length + payPages.length + (layout.reconAlone ? 1 : 0) + (tail ? 1 : 0);
  let pageNo = 0;
  const foot = (section: string) => {
    pageNo += 1;
    return (
      <div className="foot">
        <span>
          {nameEn} · Confidential {W.who.toLowerCase()} statement
        </span>
        <span>
          {section} &nbsp;|&nbsp; <b>{String(pageNo).padStart(2, "0")}</b> /{" "}
          {String(total).padStart(2, "0")}
        </span>
      </div>
    );
  };
  const head = (kicker: string, title: string, sub: ReactNode, acct?: string) => (
    <div className="head">
      <div>
        <div className="caps kicker">{kicker}</div>
        <h2 className="ar">{title}</h2>
        <div className="sub">{sub}</div>
        <div className="rule" />
      </div>
      <div className="right">
        {brand}
        <div className="caps acct">{acct ?? `${W.who} account / ${d.party.code}`}</div>
      </div>
    </div>
  );
  const regHead = (from: number, to: number) => (
    <>
      {head(
        "02 / Booking register",
        "سجل الحجوزات",
        <>
          Items {String(from).padStart(2, "0")}–{String(to).padStart(2, "0")} ·{" "}
          <bdi>{d.party.name}</bdi>
        </>,
      )}
      <div className="metaRow">
        <span className="caps">
          {reg.length} service line items · {books.length} bookings
        </span>
        <span className="ar">
          {cust
            ? "تفاصيل الحجوزات والبنود التابعة لها — كل غرفة في سطر (النقل بعدد الكراسي)، والمدفوع موزع على بنود الحجز."
            : "الحجوزات المسجلة على حساب المورد — كل غرفة في سطر (النقل بعدد الكراسي)، بالتكلفة."}
        </span>
      </div>
    </>
  );
  const regTableHead = (
    <thead>
      <tr>
        <th>#</th>
        <th>رقم الحجز</th>
        <th>مستلم الخدمة</th>
        <th>الفندق / الخدمة</th>
        <th>الدخول / الخروج</th>
        <th>الغرفة / النوع</th>
        <th>العدد</th>
        <th>الليالي</th>
        <th className="num">{cust ? "الإجمالي" : "التكلفة"}</th>
        <th className="num">المدفوع</th>
        <th className="num">المتبقي</th>
      </tr>
    </thead>
  );
  const regFoot = (
    <tr>
      <td colSpan={6}>الإجمالي</td>
      <td>{rooms}</td>
      <td />
      <td className="num">{money(sum("total"))}</td>
      <td className="num">{money(sum("paid"))}</td>
      <td className="num">{money(sum("remaining"))}</td>
    </tr>
  );
  const payTableHead = (
    <thead>
      <tr>
        <th>التاريخ</th>
        <th>المرجع</th>
        <th>النوع</th>
        <th>الحركة</th>
        <th>طريقة الدفع</th>
        <th>الحساب</th>
        <th>رقم التحويل</th>
        <th className="num">المبلغ ({cur})</th>
        <th>ملاحظات</th>
      </tr>
    </thead>
  );
  const payHead = head(
    "03 / Payment ledger",
    "سجل المدفوعات والتسوية",
    "Payments, adjustments & balance",
  );
  const fig = (label: string, en: string, v: number, hero = false) => (
    <div className={`fig ${hero ? "hero" : ""}`}>
      <label className="ar">{label}</label>
      <span className="en">{en}</span>
      <b>{money(v)}</b>
      <small>{cur}</small>
    </div>
  );
  const recon = (
    <div className="recon">
      <div className="cards">
        {fig(W.paid, W.paidEn, m.paid)}
        {fig(W.disc, "Adjustments & discounts", m.discounts)}
        {m.wht > 0.005 && fig("خصم تحت حساب الضريبة", "Withholding tax", m.wht)}
        {fig(W.balance, W.balanceEn, Math.abs(m.closing), true)}
        {m.insurance > 0.005 && fig("تأميننا عند المورد", "Insurance held", m.insurance)}
      </div>
      <div className="formula">
        <span>
          الرصيد الافتتاحي <b className="ltr">{money(m.opening)}</b>
        </span>
        <span>+</span>
        <span>
          {cust ? "قيمة الحجوزات" : "المستحق للمورد"} <b className="ltr">{money(m.charged)}</b>
        </span>
        {m.openingDue > 0.005 && (
          <>
            <span>+</span>
            <span>
              رصيد افتتاحي <b className="ltr">{money(m.openingDue)}</b>
            </span>
          </>
        )}
        {m.additions > 0.005 && (
          <>
            <span>+</span>
            <span>
              الإضافات <b className="ltr">{money(m.additions)}</b>
            </span>
          </>
        )}
        <span>−</span>
        <span>
          {cust ? "المسدد" : "المدفوع"} <b className="ltr">{money(m.paid)}</b>
        </span>
        <span>−</span>
        <span>
          الخصومات <b className="ltr">{money(m.discounts)}</b>
        </span>
        {m.wht > 0.005 && (
          <>
            <span>−</span>
            <span>
              خصم تحت حساب الضريبة <b className="ltr">{money(m.wht)}</b>
            </span>
          </>
        )}
        <span>=</span>
        <span>
          الرصيد الختامي{" "}
          <b className="ltr">
            {money(m.closing)} {cur}
          </b>
        </span>
      </div>
      <p className="note">
        يرجى مراجعة الكشف وإبلاغنا بأي ملاحظات خلال 15 يومًا من تاريخه، وإلا يعتبر الكشف صحيحًا.
      </p>
    </div>
  );

  const pages: ReactNode[] = [];
  // 1. cover
  if (!noCover) {
    pageNo += 1;
    pages.push(
      <section key="cover" className="page cover" data-pdf-page>
        <CoverBg />
        <div className="brandBox">
          {brand}
          <div className="tagline">TRAVEL &amp; TOURISM</div>
        </div>
        <div className="meta">
          {W.who} file / {d.party.code}
          <br />
          Egypt · {year}
          <br />
          Financial record
        </div>
        <div className="eyebrow">Exclusive {W.who.toLowerCase()} document</div>
        <h1>
          ACCOUNT
          <b>STATEMENT.</b>
        </h1>
        <div className="arTitle">{W.title}</div>
        <p className="tag">
          Official summary of {W.who.toLowerCase()} transactions, balances and financial activity
          for the selected reporting period.
        </p>
        <div className="pill">
          <CalendarDays aria-hidden strokeWidth={1.5} color="#e0b268" />
          <span>REPORT PERIOD &nbsp;|&nbsp; {rangeEn(per.from, per.to).toUpperCase()}</span>
        </div>
        <div className="strip">
          <div>
            <User aria-hidden strokeWidth={1.3} />
            <span className="cell">
              <label>Prepared for</label>
              <b className={cn("ar", d.party.name.length > 22 && "sm")}>{d.party.name}</b>
            </span>
          </div>
          <div>
            <FileText aria-hidden strokeWidth={1.3} />
            <span className="cell">
              <label>{W.who} reference</label>
              <b>{d.party.code}</b>
            </span>
          </div>
          <div>
            <Coins aria-hidden strokeWidth={1.3} />
            <span className="cell">
              <label>Currency</label>
              <b>{cur}</b>
            </span>
          </div>
          <div>
            <CalendarDays aria-hidden strokeWidth={1.3} />
            <span className="cell">
              <label>Issued</label>
              <b>{dayEn(today).toUpperCase()}</b>
            </span>
          </div>
          <div className="owe">
            <Wallet aria-hidden strokeWidth={1.3} />
            <span className="cell">
              <label>{W.balanceEn}</label>
              <b className={cn(`${money(Math.abs(m.closing))} ${cur}`.length > 15 && "sm")}>
                {money(Math.abs(m.closing))} {cur}
              </b>
            </span>
          </div>
        </div>
      </section>,
    );
  }

  // 2. overview
  pages.push(
    <section key="overview" className="page overviewLuxury" data-pdf-page>
      <div className="ovFlight" aria-hidden="true">
        <svg viewBox="0 0 370 122" fill="none">
          <defs>
            <linearGradient id="flightGold" x1="0" y1="1" x2="1" y2="0">
              <stop stopColor="#d49c54" stopOpacity="0" />
              <stop offset=".75" stopColor="#f5cc82" />
              <stop offset="1" stopColor="#f9d38b" />
            </linearGradient>
          </defs>
          <path d="M10 105 Q124 15 282 32" stroke="url(#flightGold)" strokeWidth="1.4" />
          <g transform="translate(282 26) rotate(70) scale(1.25)" fill="#e2bc7b">
            <path d={PLANE} />
          </g>
        </svg>
      </div>
      {head(
        "01 / Financial overview",
        "ملخص الحساب",
        <>
          <bdi>{d.party.name}</bdi> · {rangeEn(per.from, per.to)}
        </>,
      )}
      <div className="cards">
        {fig(W.charged, W.chargedEn, m.charged)}
        {m.openingDue > 0.005 && fig("رصيد افتتاحي", "Opening balance", m.openingDue)}
        {m.additions > 0.005 && fig("إضافات على الحساب", "Additions", m.additions)}
        {fig(W.paid, W.paidEn, m.paid)}
        {fig(W.disc, "Adjustments", m.discounts)}
        {m.wht > 0.005 && fig("خصم تحت حساب الضريبة", "Withholding tax", m.wht)}
        {fig(W.balance, W.balanceEn, Math.abs(m.closing), true)}
        {m.insurance > 0.005 && fig("تأميننا عند المورد", "Insurance held", m.insurance)}
      </div>
      {m.coming > 0.005 && (
        <p className="note">
          حجوزات جاية لسه ما اتسكنتش ({m.comingRefs.join("، ")}): {money(m.coming)} {cur} — مش
          محسوبة في المستحق لحد التسكين.
          {m.insurance > 0.005 ? " التأمين ضمان ومش محسوب كدفع على الحجوزات." : ""}
        </p>
      )}
      {m.coming <= 0.005 && m.insurance > 0.005 && (
        <p className="note">التأمين ضمان ومش محسوب كدفع على الحجوزات.</p>
      )}
      <div className="split">
        <div className="details">
          <h3 className="ar">تفاصيل الحساب</h3>
          {(
            [
              [`${W.who} name`, cust ? "العميل" : "المورد", d.party.name],
              ["Account code", "الكود", d.party.code],
              ["Bookings", "عدد الحجوزات", String(books.length)],
              ["Units", "العدد", rooms],
              ["Transactions", "عدد الحركات المالية", String(pays.length)],
              ["Opening balance", "الرصيد الافتتاحي", `${money(m.opening)} ${cur}`],
              ["Total debit", "إجمالي المدين", `${money(debit)} ${cur}`],
              ["Total credit", "إجمالي الدائن", `${money(credit)} ${cur}`],
              ["Refunds", "المبالغ المستردة", `${money(refunds)} ${cur}`],
              ["Period", "الفترة", rangeEn(per.from, per.to)],
            ] as const
          ).map(([en, ar, v]) => (
            <div key={en} className="drow">
              <span className="k">
                {en}
                <em className="ar">{ar}</em>
              </span>
              <span className={`v ${/[\u0600-\u06FF]/.test(v) ? "ar" : "ltr"}`}>{v}</span>
            </div>
          ))}
        </div>
        <div className="file">
          <div className="caps muted">FINANCIAL STATEMENT FILE</div>
          <div className="code ar">{d.party.name}</div>
          <p>
            {cust
              ? "ملخص الحساب يشمل الحجوزات والمدفوعات والخصومات المسجلة على حسابكم خلال الفترة المحددة."
              : "ملخص الحساب يشمل الحجوزات المسجلة على حساب المورد والمدفوعات والخصومات خلال الفترة المحددة."}
          </p>
          <div className="caps rec">
            Record · {year} / {cur}
          </div>
          <div className="fileWing" aria-hidden="true" />
        </div>
      </div>
      <div className="ovWaves" aria-hidden="true">
        <svg viewBox="0 0 1123 61" preserveAspectRatio="none" fill="none">
          {Array.from({ length: 9 }, (_, i) => (
            <path
              key={i}
              d={`M-20 ${25 + i * 3} C175 ${-13 + i * 2},315 ${59 + i * 2},535 ${49 + i} S885 ${-17 + i * 2},1143 ${23 + i * 3}`}
              stroke="#e0a957"
              strokeWidth={i === 0 ? 1.5 : 0.6}
              opacity={0.8 - i * 0.07}
            />
          ))}
        </svg>
      </div>
      {foot("Overview")}
    </section>,
  );

  const ledgerDecor = (
    <>
      <div className="ledgerFlight" aria-hidden="true">
        <svg viewBox="0 0 370 111" fill="none">
          <path d="M4 106 Q124 23 288 39" stroke="#f0bd69" strokeWidth="1.5" />
          <g transform="translate(294 36) rotate(72) scale(1.25)" fill="#eac07e">
            <path d={PLANE} />
          </g>
        </svg>
      </div>
      <div className="ledgerFrame" aria-hidden="true" />
      <div className="ledgerWaves" aria-hidden="true">
        <svg viewBox="0 0 1123 63" preserveAspectRatio="none" fill="none">
          {Array.from({ length: 9 }, (_, i) => (
            <path
              key={i}
              d={`M-20 ${21 + i * 2.5} C205 ${-14 + i * 2},340 ${81 - i},570 ${49 + i} S928 ${-11 + i * 2},1145 ${25 + i * 3}`}
              stroke="#e6b365"
              strokeWidth={i === 0 ? 1.7 : 0.55}
              opacity={0.8 - i * 0.07}
            />
          ))}
        </svg>
      </div>
    </>
  );

  // 3. booking register
  regPages.forEach((idx, pi) => {
    const first = reg[idx[0] ?? -1];
    const last = reg[idx[idx.length - 1] ?? -1];
    pages.push(
      <section key={`reg-${pi}`} className="page ledgerLuxury" data-pdf-page>
        {ledgerDecor}
        {regHead(first?.n ?? 0, last?.n ?? 0)}
        {reg.length === 0 ? (
          <div className="empty ar">لا توجد حجوزات في هذه الفترة.</div>
        ) : (
          <table className="ledgerTable">
            <Cols w={REG_COLS} />
            {regTableHead}
            <tbody>
              {idx.map((i, k) => (
                <RegRowView key={i} r={reg[i]!} cont={k === 0} />
              ))}
            </tbody>
            {pi === regPages.length - 1 && <tfoot>{regFoot}</tfoot>}
          </table>
        )}
        {foot("Bookings")}
      </section>,
    );
  });
  // 4. payments + reconciliation
  payPages.forEach((idx, pi) => {
    pages.push(
      <section key={`pay-${pi}`} className="page ledgerLuxury" data-pdf-page>
        {ledgerDecor}
        {payHead}
        <div className="payHighlights">
          {fig(W.paid, W.paidEn, m.paid)}
          {fig(W.disc, "Adjustments & discounts", m.discounts)}
          {m.wht > 0.005 && fig("خصم تحت حساب الضريبة", "Withholding tax", m.wht)}
          {fig(W.balance, W.balanceEn, Math.abs(m.closing), true)}
        </div>
        {pays.length === 0 ? (
          <div className="empty ar">لا توجد مدفوعات مسجلة في هذه الفترة.</div>
        ) : (
          <table className="ledgerTable">
            <Cols w={PAY_COLS} />
            {payTableHead}
            <tbody>
              {idx.map((i) => (
                <PayRowView key={i} x={pays[i]!} />
              ))}
            </tbody>
          </table>
        )}
        {pi === payPages.length - 1 && !layout.reconAlone && recon}
        {foot("Payments")}
      </section>,
    );
  });
  if (layout.reconAlone)
    pages.push(
      <section key="recon" className="page ledgerLuxury" data-pdf-page>
        {ledgerDecor}
        {head("03 / Reconciliation", "التسوية والرصيد الختامي", "Payments, adjustments & balance")}
        {recon}
        {foot("Payments")}
      </section>,
    );

  if (tail)
    pages.push(
      <section key="tail" className="page ledgerLuxury" data-pdf-page>
        {ledgerDecor}
        {head(tail.kicker, tail.title, tail.sub, tail.acct)}
        {tail.body({ fig: (label, en, v, hero) => fig(label, en, v, hero) })}
        {foot(tail.section)}
      </section>,
    );

  return (
    <div className="vxs">
      <style>{STATEMENT_CSS}</style>
      <OffscreenStage width={PAGE_W}>
        <div className="vxs">
          <div className="page ledgerLuxury" style={{ height: "auto" }}>
            <div ref={regHeadRef}>
              {regHead(1, 1)}
              <table className="ledgerTable">
                <Cols w={REG_COLS} />
                {regTableHead}
              </table>
            </div>
            <table className="ledgerTable">
              <Cols w={REG_COLS} />
              <tbody ref={regRef}>
                {reg.map((r, i) => (
                  <RegRowView key={i} r={r} cont={false} />
                ))}
                {regFoot}
              </tbody>
            </table>
            <div ref={payHeadRef} className="ledgerLuxury">
              {payHead}
              <div className="payHighlights">
                {fig(W.paid, W.paidEn, m.paid)}
                {fig(W.disc, "Adjustments & discounts", m.discounts)}
                {m.wht > 0.005 && fig("خصم تحت حساب الضريبة", "Withholding tax", m.wht)}
                {fig(W.balance, W.balanceEn, Math.abs(m.closing), true)}
              </div>
              <table className="ledgerTable">
                <Cols w={PAY_COLS} />
                {payTableHead}
              </table>
            </div>
            <table className="ledgerTable">
              <Cols w={PAY_COLS} />
              <tbody ref={payRef}>
                {pays.map((x, i) => (
                  <PayRowView key={i} x={x} />
                ))}
              </tbody>
            </table>
            <div ref={reconRef}>{recon}</div>
          </div>
        </div>
      </OffscreenStage>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 24 }}>
        {pages}
      </div>
    </div>
  );
}

const PLANE =
  "M0 -26 C3 -26 4 -22 4 -18 L4 -6 L26 6 L26 11 L4 5 L4 16 L10 21 L10 25 L0 22 L-10 25 L-10 21 L-4 16 L-4 5 L-26 11 L-26 6 L-4 -6 L-4 -18 C-4 -22 -3 -26 0 -26 Z";

/** the cover's line globe with a dotted flight route */
/** the cover picture (public/customer-profile/statement-cover-bg.webp); the line-drawn globe stays if it is missing */
function CoverBg() {
  const [ok, setOk] = useState(true);
  return ok ? (
    <img
      className="bgimg"
      src="/customer-profile/statement-cover-bg.webp"
      alt=""
      onError={() => setOk(false)}
    />
  ) : (
    <Globe />
  );
}

function Globe() {
  return (
    <svg className="globe" viewBox="0 0 440 440" fill="none" aria-hidden>
      <g stroke="#4c5a75" strokeWidth="1">
        <circle cx="220" cy="220" r="175" />
        <circle cx="220" cy="220" r="160" />
        <ellipse cx="220" cy="220" rx="70" ry="175" />
        <ellipse cx="220" cy="220" rx="130" ry="175" />
        <line x1="45" y1="220" x2="395" y2="220" />
        <line x1="70" y1="135" x2="370" y2="135" />
        <line x1="70" y1="305" x2="370" y2="305" />
        <path d="M30 330 L110 300 L160 320 L230 285 L280 312 L350 278 L420 300" />
      </g>
      <path
        d="M58 282 C120 220 160 190 205 150 C250 105 280 60 330 70 C370 78 395 110 425 140"
        stroke="#c4a26b"
        strokeWidth="2"
        strokeDasharray="5 6"
      />
      <circle cx="58" cy="282" r="6" fill="#c4a26b" />
      <circle cx="425" cy="140" r="7" stroke="#c4a26b" strokeWidth="2" />
      <g transform="translate(212 140) rotate(40)" fill="#c4a26b">
        <path d={PLANE} />
      </g>
    </svg>
  );
}

function Plane() {
  return (
    <svg viewBox="-28 -28 56 56" fill="#b49b72" aria-hidden>
      <g transform="rotate(55)">
        <path d={PLANE} />
      </g>
    </svg>
  );
}
