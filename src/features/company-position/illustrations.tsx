// Decorative SVG illustrations of «المركز المالي»: one consistent soft-3D style (top-left light, rounded shapes,
// no text inside). Pure drawings: they carry no data and are hidden from screen readers.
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
} as const;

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
