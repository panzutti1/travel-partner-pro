// Valley X finance illustrations (shared; first made for «المركز المالي», extended 2026-12-15 from the owner's
// income-statement design sheets): one consistent soft-3D style (top-left light, rounded shapes, no text inside). Pure drawings: they carry no data and are hidden from screen readers.
import { useId } from "react";

type P = { className?: string };

const Defs = ({ id, stops }: { id: string; stops: [string, string][] }) => (
  <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
    {stops.map(([o, c]) => (
      <stop key={o} offset={o} stopColor={c} />
    ))}
  </linearGradient>
);

/** green classical bank building — company assets */
export function BankIllustration({ className }: P) {
  const u = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 120 100" className={className} aria-hidden="true" focusable="false">
      <defs>
        <Defs
          id={`${u}a`}
          stops={[
            ["0", "#5EE0A8"],
            ["1", "#12A66B"],
          ]}
        />
        <Defs
          id={`${u}b`}
          stops={[
            ["0", "#A7F0CF"],
            ["1", "#34C589"],
          ]}
        />
      </defs>
      <ellipse cx="60" cy="94" rx="50" ry="5" fill="#0f766e" opacity=".12" />
      <rect x="8" y="82" width="104" height="10" rx="3" fill={`url(#${u}a)`} />
      <rect x="14" y="75" width="92" height="8" rx="3" fill={`url(#${u}b)`} />
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <rect x={20 + i * 19} y="40" width="11" height="35" rx="3" fill={`url(#${u}a)`} />
          <rect x={22 + i * 19} y="42" width="3" height="31" rx="1.5" fill="#fff" opacity=".35" />
        </g>
      ))}
      <rect x="13" y="31" width="94" height="10" rx="3" fill={`url(#${u}b)`} />
      <path d="M60 7 L114 31 H6 Z" fill={`url(#${u}a)`} />
      <path d="M60 14 L96 29 H24 Z" fill="#fff" opacity=".28" />
      <circle cx="60" cy="24" r="4" fill="#fff" opacity=".85" />
    </svg>
  );
}

/** red wallet — liabilities */
export function WalletIllustration({ className }: P) {
  const u = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 120 100" className={className} aria-hidden="true" focusable="false">
      <defs>
        <Defs
          id={`${u}a`}
          stops={[
            ["0", "#FF9AA2"],
            ["1", "#EF4F5E"],
          ]}
        />
        <Defs
          id={`${u}b`}
          stops={[
            ["0", "#F26B79"],
            ["1", "#D53545"],
          ]}
        />
      </defs>
      <ellipse cx="60" cy="94" rx="48" ry="5" fill="#9f1239" opacity=".12" />
      <rect
        x="18"
        y="12"
        width="78"
        height="30"
        rx="8"
        fill="#FDBDC4"
        transform="rotate(-8 18 12)"
      />
      <rect x="8" y="24" width="98" height="66" rx="15" fill={`url(#${u}a)`} />
      <path
        d="M16 30 Q60 22 100 30"
        fill="none"
        stroke="#fff"
        strokeOpacity=".4"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <rect
        x="14"
        y="32"
        width="86"
        height="52"
        rx="11"
        fill="none"
        stroke="#fff"
        strokeOpacity=".45"
        strokeWidth="1.6"
        strokeDasharray="4 3"
      />
      <rect x="76" y="45" width="42" height="26" rx="12" fill={`url(#${u}b)`} />
      <circle cx="91" cy="58" r="5" fill="#FFE4E7" />
      <circle cx="91" cy="58" r="2" fill="#EF4F5E" />
    </svg>
  );
}

const COIN = {
  blue: { top: "#8FC4FF", side: "#3B82F6", edge: "#2F6FDB", shine: "#DCEBFF" },
  orange: { top: "#FFD36B", side: "#F59E0B", edge: "#DB8A06", shine: "#FFF0C2" },
  green: { top: "#86EFAC", side: "#16A34A", edge: "#15803D", shine: "#DCFCE7" },
  purple: { top: "#C4B5FD", side: "#8B5CF6", edge: "#7C3AED", shine: "#EDE9FE" },
} as const;
export type CoinTone = keyof typeof COIN;

/** stacks of coins — blue for the net worth, orange for cash and profit */
export function CoinStacksIllustration({
  className,
  tone = "blue",
}: P & { tone?: keyof typeof COIN }) {
  const c = COIN[tone];
  const stack = (cx: number, base: number, n: number, rx: number) => {
    const ry = rx * 0.34;
    const h = 7;
    return (
      <g key={`${cx}-${base}`}>
        {Array.from({ length: n }, (_, i) => {
          const y = base - i * h;
          return (
            <g key={i}>
              <ellipse cx={cx} cy={y} rx={rx} ry={ry} fill={c.side} />
              <rect x={cx - rx} y={y - h} width={rx * 2} height={h} fill={c.side} />
              <ellipse
                cx={cx}
                cy={y - h}
                rx={rx}
                ry={ry}
                fill={c.top}
                stroke={c.edge}
                strokeWidth=".8"
              />
              {i === n - 1 && (
                <ellipse
                  cx={cx}
                  cy={y - h}
                  rx={rx * 0.62}
                  ry={ry * 0.62}
                  fill="none"
                  stroke={c.shine}
                  strokeWidth="1.4"
                />
              )}
            </g>
          );
        })}
      </g>
    );
  };
  return (
    <svg viewBox="0 0 120 100" className={className} aria-hidden="true" focusable="false">
      <ellipse cx="60" cy="95" rx="50" ry="5" fill="#1e293b" opacity=".1" />
      {stack(84, 88, 6, 20)}
      {stack(36, 92, 3, 20)}
      {stack(60, 97, 4, 20)}
    </svg>
  );
}

/** very soft wave along the bottom of a card */
export function WaveDecoration({ color, className }: { color: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 400 60"
      preserveAspectRatio="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M0 38 C60 8 120 8 190 30 S320 56 400 20 V60 H0 Z" fill={color} opacity=".1" />
      <path d="M0 48 C70 24 140 26 210 44 S330 60 400 38 V60 H0 Z" fill={color} opacity=".08" />
    </svg>
  );
}

/** orange rising line with an arrow head — executive summary / growth */
export function TrendArrowIllustration({ className }: P) {
  const u = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 120 90" className={className} aria-hidden="true" focusable="false">
      <defs>
        <Defs
          id={`${u}a`}
          stops={[
            ["0", "#FDBA74"],
            ["1", "#EA580C"],
          ]}
        />
        <linearGradient id={`${u}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FB923C" stopOpacity=".28" />
          <stop offset="1" stopColor="#FB923C" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M8 80 L36 54 L54 64 L82 34 L98 22 V86 H8 Z" fill={`url(#${u}f)`} />
      <path
        d="M8 80 L36 54 L54 64 L82 34 L98 22"
        fill="none"
        stroke={`url(#${u}a)`}
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M86 12 L112 8 L106 34 Z" fill="#EA580C" />
      <path
        d="M8 80 L36 54"
        stroke="#fff"
        strokeOpacity=".45"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** green bars growing on a soft platform with an arrow — recommendations / improvement */
export function GrowthBarsIllustration({ className }: P) {
  const u = useId().replace(/:/g, "");
  const bars = [
    [14, 70, 18],
    [38, 58, 30],
    [62, 44, 44],
    [86, 26, 62],
  ] as const;
  return (
    <svg viewBox="0 0 130 110" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${u}a`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4ADE80" />
          <stop offset="1" stopColor="#15803D" />
        </linearGradient>
        <Defs
          id={`${u}p`}
          stops={[
            ["0", "#DCFCE7"],
            ["1", "#BBF7D0"],
          ]}
        />
      </defs>
      <ellipse cx="62" cy="100" rx="58" ry="8" fill={`url(#${u}p)`} />
      <ellipse cx="62" cy="98" rx="48" ry="5" fill="#86EFAC" opacity=".55" />
      {bars.map(([x, y, h]) => (
        <g key={x}>
          <rect x={x} y={y} width="18" height={h} rx="3" fill={`url(#${u}a)`} />
          <rect x={x + 3} y={y + 3} width="4" height={h - 6} rx="2" fill="#fff" opacity=".3" />
        </g>
      ))}
      <path
        d="M6 66 C30 58 48 46 66 34 S100 14 114 8"
        fill="none"
        stroke="#16A34A"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path d="M104 4 L124 2 L118 20 Z" fill="#16A34A" />
    </svg>
  );
}

/** green money bag — net profit */
export function MoneyBagIllustration({ className }: P) {
  const u = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true" focusable="false">
      <defs>
        <Defs
          id={`${u}a`}
          stops={[
            ["0", "#6EE7B7"],
            ["1", "#059669"],
          ]}
        />
      </defs>
      <ellipse cx="50" cy="94" rx="34" ry="4" fill="#064e3b" opacity=".12" />
      <path d="M38 14 h24 l-6 14 h-12 z" fill={`url(#${u}a)`} />
      <rect x="40" y="26" width="20" height="6" rx="3" fill="#047857" />
      <path
        d="M42 32 C18 44 14 64 18 78 C22 90 78 90 82 78 C86 64 82 44 58 32 Z"
        fill={`url(#${u}a)`}
      />
      <path
        d="M30 50 C26 58 26 66 28 72"
        stroke="#fff"
        strokeOpacity=".4"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <text x="50" y="72" textAnchor="middle" fontSize="26" fontWeight="800" fill="#ECFDF5">
        $
      </text>
    </svg>
  );
}
