// The branded account card of «أرصدة الخزائن والحسابات» (owner 2026-12-08, his picture): the brand's picture on the
// left (logo + illustration, `public/brand/accounts`), the text on the right — title, subtitle, masked number, the
// balance, and the status badge. Sizes follow the card's own width (container units), so the card keeps the picture's
// proportions in any column. UI only: the balance is the one the page already had.
import { FileText, RefreshCw, User, Vault } from "lucide-react";
import { cn } from "@/lib/utils";
import { type AccountTheme, cardLines, maskedNumber } from "./account-theme";

export function AccountCard({
  theme,
  name,
  code,
  number,
  balance,
  negative = false,
  active,
  selected,
  wait,
  onSelect,
}: {
  theme: AccountTheme;
  name: string;
  code: string;
  number: string | null | undefined;
  /** already formatted («EGP 1,500.00») */
  balance: string;
  negative?: boolean;
  active: boolean;
  selected: boolean;
  /** money waiting for finance, already formatted */
  wait?: string | null;
  onSelect: () => void;
}) {
  const { title, sub: sub0 } = cardLines(theme, name);
  // a long name (a safe's own name) takes two lines; the fixed subtitle («Cash Safe») gives it the room
  const long = theme.title === null && title.length > 18;
  const sub = long && theme.sub ? "" : sub0;
  const third = theme.key === "safe" ? code : theme.number ? maskedNumber(number) : "";
  const Icon =
    theme.icon === "person"
      ? User
      : theme.icon === "safe"
        ? Vault
        : theme.icon === "clearing"
          ? RefreshCw
          : theme.icon === "tax"
            ? FileText
            : null;
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        "ac-card",
        `ac-${theme.key}`,
        selected && "on",
        !active && "off",
        negative && "neg",
      )}
      style={
        {
          "--ac-ink": theme.ink,
          "--ac-sub": theme.subInk,
          "--ac-edge": theme.edge,
          backgroundImage: `url(${theme.art})`,
        } as React.CSSProperties
      }
    >
      <span className="ac-body">
        <span className="ac-title">
          <span className={cn("ac-t", long && "long")} title={title}>
            {title}
          </span>
          {Icon && (
            <span className="ac-ic" aria-hidden>
              <Icon />
            </span>
          )}
        </span>
        {sub ? (
          <span className="ac-sub" title={sub}>
            {sub}
          </span>
        ) : null}
        {third ? (
          <span className="ac-no" dir="ltr">
            {third}
          </span>
        ) : null}
        <b className="ac-bal" dir="ltr">
          {balance}
        </b>
      </span>
      {wait ? <span className="ac-wait">+ {wait} مستني تأكيد</span> : null}
      <span className={cn("ac-badge", !active && "stop")}>{active ? "نشط" : "موقوف"}</span>
    </button>
  );
}

// the card's own CSS (scoped by `.ac-card`); sizes in cqw of the card's width, from the 528 px picture
export const ACCOUNT_CARD_CSS = `
.ac-card{position:relative;container-type:inline-size;display:block;width:100%;aspect-ratio:520/245;min-width:0;padding:0;
  border:1px solid var(--ac-edge);border-radius:16px;background-color:#fff;background-size:cover;background-position:left center;
  background-repeat:no-repeat;box-shadow:0 6px 18px -10px rgba(20,30,60,.28),0 1px 2px rgba(20,30,60,.06);overflow:hidden;
  text-align:right;cursor:pointer;transition:box-shadow .15s,transform .15s,border-color .15s;color:var(--ac-ink)}
.ac-card:hover{box-shadow:0 10px 26px -12px rgba(20,30,60,.36),0 1px 2px rgba(20,30,60,.08);transform:translateY(-1px)}
.ac-card:focus-visible{outline:2px solid #ea6a1c;outline-offset:2px}
.ac-card.on{border:2px solid #ea6a1c;box-shadow:0 0 0 3px rgba(234,106,28,.16),0 12px 28px -14px rgba(234,106,28,.55)}
.ac-card.off{filter:grayscale(.55);opacity:.75}
.ac-body{position:absolute;inset:4cqw 4.4cqw 4cqw 47%;display:flex;flex-direction:column;align-items:flex-start;gap:1cqw;min-width:0;direction:rtl}
.ac-body>*{flex:none}
.ac-title{display:flex;align-items:center;gap:1.6cqw;max-width:100%;min-width:0}
.ac-t{font-size:4.2cqw;font-weight:800;line-height:1.4;padding-block:.1em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.ac-t.long{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;font-size:3.9cqw;line-height:1.35}
.ac-ic{flex:none;display:grid;place-items:center;width:7cqw;height:7cqw;border-radius:1.5cqw}
.ac-ic svg{width:5cqw;height:5cqw}
.ac-cib_personal .ac-ic{color:#1f3f8f}
.ac-safe .ac-ic{background:#f3e4c8;border:.35cqw solid #b88a4a;color:#8a5a22}
.ac-clearing .ac-ic{color:#1f9a8a}
.ac-clearing .ac-ic svg{width:6.4cqw;height:6.4cqw;stroke-width:2.6}
.ac-tax .ac-ic{background:#f6e7cc;border:.35cqw solid #c08a3e;color:#9a6322}
.ac-sub{font-size:3.4cqw;line-height:1.5;padding-block:.12em;font-weight:500;color:var(--ac-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;direction:auto}
.ac-no{font-size:3.8cqw;line-height:1.4;font-weight:500;color:#2a3350;letter-spacing:.02em}
.ac-bal{margin-top:auto;font-size:6.2cqw;font-weight:800;line-height:1.2;color:#0f1630;white-space:nowrap}
.ac-card.neg .ac-bal{color:#c0262d}
.ac-wait{position:absolute;right:23cqw;bottom:5.2cqw;padding:.6cqw 2cqw;border-radius:99px;background:rgba(255,248,236,.94);font-size:2.9cqw;color:#a35d00;font-weight:700;white-space:nowrap}
.ac-badge{position:absolute;right:4.4cqw;bottom:4cqw;display:grid;place-items:center;min-width:15.5cqw;height:7.2cqw;padding:0 3cqw;
  border-radius:99px;background:#c9f3d0;color:#126b2b;font-size:3.6cqw;font-weight:800;box-shadow:inset 0 0 0 .3cqw rgba(18,107,43,.12)}
.ac-badge.stop{background:#eceef2;color:#5a6172}
.ac-bal{margin-bottom:7.8cqw}
.ac-clearing .ac-body,.ac-tax .ac-body{left:36%}
`;
