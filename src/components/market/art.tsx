/** Original NijoMart drawings. Plain SVG, no outside images. */
import type { CSSProperties, ReactNode } from "react";

const ART = {
  shoe: (
    <>
      <path d="M12 38c10 6 22 4 28-6l8 4c10 14 24 20 44 24 12 2 18 8 18 18H12z" fill="#FF7D9C"/>
      <path d="M12 38c10 6 22 4 28-6l8 4c2 4 5 7 8 10-14 12-28 14-44 12z" fill="#D94F72"/>
      <path d="M8 74h104v6a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z" fill="#FFFFFF"/>
      <path d="M8 80h104a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6z" fill="#C9DDDF"/>
      <path d="M54 44l-8 8M63 50l-8 8M73 54l-7 9" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round"/>
    </>
  ),
  lip: (
    <>
      <path d="M30 46h26v42H30z" fill="#00505A"/>
      <path d="M30 46h9v42h-9z" fill="#00363D"/>
      <path d="M33 34h20v12H33z" fill="#FFC94D"/>
      <path d="M36 34V20l14-10v24z" fill="#E8436C"/>
      <path d="M36 34V20l5-3.500v17.500z" fill="#B92C52"/>
      <rect x="66" y="38" width="30" height="50" rx="6" fill="#FFFFFF"/>
      <rect x="66" y="38" width="9" height="50" rx="4" fill="#C9DDDF"/>
      <rect x="72" y="22" width="18" height="16" rx="3" fill="#FF7D9C"/>
      <rect x="74" y="56" width="16" height="14" rx="2" fill="#FFC94D"/>
    </>
  ),
  buds: (
    <>
      <path d="M24 50a36 36 0 0 1 72 0" fill="none" stroke="#10292D" strokeWidth="8"/>
      <rect x="14" y="46" width="22" height="38" rx="11" fill="#00505A"/>
      <rect x="84" y="46" width="22" height="38" rx="11" fill="#00505A"/>
      <rect x="28" y="46" width="12" height="38" rx="6" fill="#FFC94D"/>
      <rect x="80" y="46" width="12" height="38" rx="6" fill="#FFC94D"/>
      <path d="M34 34a32 32 0 0 1 20-15" fill="none" stroke="#5C8A90" strokeWidth="3" strokeLinecap="round"/>
    </>
  ),
  book: (
    <>
      <path d="M18 70h80v16H18z" fill="#FF7D9C"/>
      <path d="M26 73h72v10H26z" fill="#FFFFFF"/>
      <path d="M26 50h72v18H26z" fill="#FFC94D"/>
      <path d="M26 53h64v12H26z" fill="#FFFFFF"/>
      <path d="M20 30h72v18H20z" fill="#00505A"/>
      <path d="M28 33h64v12H28z" fill="#FFFFFF"/>
      <path d="M72 28l26-18 5 7-26 18-8 2z" fill="#E8436C"/>
      <path d="M72 28l5 7-8 2z" fill="#10292D"/>
    </>
  ),
  gift: (
    <>
      <path d="M22 44h76v44H22z" fill="#7FD3D0"/>
      <path d="M22 44h22v44H22z" fill="#55B6B3"/>
      <path d="M16 30h88v16H16z" fill="#A6E5E1"/>
      <path d="M53 30h14v58H53z" fill="#E8436C"/>
      <path d="M60 30c-22 2-30-8-24-16s20 0 24 16c4-16 18-24 24-16s-2 18-24 16z" fill="#FF7D9C"/>
    </>
  ),
  shirt: (
    <>
      <path d="M44 12l-26 12-8 24 16 6 4-8v44h60V46l4 8 16-6-8-24-26-12c-6 10-26 10-32 0z" fill="#FFC94D"/>
      <path d="M44 12l-26 12-8 24 16 6 4-8v44h14V12z" fill="#E9AC23"/>
      <path d="M58 20h4v26h-4z" fill="#FFFFFF"/>
      <circle cx="60" cy="27" r="2" fill="#10292D"/>
      <circle cx="60" cy="38" r="2" fill="#10292D"/>
    </>
  ),
  phone: (
    <>
      <rect x="38" y="6" width="44" height="84" rx="8" fill="#10292D"/>
      <rect x="42" y="11" width="36" height="74" rx="4" fill="#A6E5E1"/>
      <path d="M42 56l14-14 22 24v15a4 4 0 0 1-4 4H46a4 4 0 0 1-4-4z" fill="#00505A"/>
      <circle cx="66" cy="28" r="7" fill="#FFC94D"/>
    </>
  ),
  bear: (
    <>
      <circle cx="42" cy="20" r="10" fill="#C98A55"/>
      <circle cx="78" cy="20" r="10" fill="#C98A55"/>
      <circle cx="60" cy="34" r="25" fill="#DDA26E"/>
      <ellipse cx="60" cy="74" rx="27" ry="22" fill="#C98A55"/>
      <ellipse cx="60" cy="76" rx="16" ry="14" fill="#F3D0AE"/>
      <ellipse cx="60" cy="42" rx="11" ry="8" fill="#F3D0AE"/>
      <circle cx="51" cy="30" r="3" fill="#10292D"/>
      <circle cx="69" cy="30" r="3" fill="#10292D"/>
      <ellipse cx="60" cy="39" rx="4" ry="3" fill="#10292D"/>
      <path d="M48 56h24l-6 6 6 6H48l6-6z" fill="#E8436C"/>
    </>
  ),
} satisfies Record<string, ReactNode>;

export type ArtName = keyof typeof ART;

export function Art({ name, className }: { name: ArtName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 120 100" aria-hidden="true" focusable="false">
      {ART[name]}
    </svg>
  );
}

/** Striped awning. `count` should be odd so both ends match. */
export function Awning({
  color,
  pale = "#FFFFFF",
  count = 9,
  height = 28,
  className,
}: {
  color: string;
  pale?: string;
  count?: number;
  height?: number;
  className?: string;
}) {
  const w = 40;
  const r = w / 2;
  const flap = (i: number) =>
    `M${i * w} 0h${w}v${height}a${r} ${r} 0 0 1-${w} 0z`;
  const flaps = Array.from({ length: count }, (_, i) => i);
  return (
    <svg
      className={className}
      viewBox={`0 0 ${count * w} ${height + r}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d={flaps.filter((i) => i % 2 === 0).map(flap).join("")} fill={color} />
      <path d={flaps.filter((i) => i % 2 === 1).map(flap).join("")} fill={pale} />
    </svg>
  );
}

export type ShopPaint = { wall: string; awning: string; pale: string };
export const PAINTS: ShopPaint[] = [
  { wall: "#B92C52", awning: "#FF7D9C", pale: "#FFE1E9" },
  { wall: "#00505A", awning: "#FFC94D", pale: "#FFF1CC" },
  { wall: "#3D62C4", awning: "#8FB0FF", pale: "#E6EEFF" },
  { wall: "#8A3A76", awning: "#F2A6D8", pale: "#FBE6F4" },
  { wall: "#B5501A", awning: "#FFB07A", pale: "#FFE7D5" },
  { wall: "#2E6B4F", awning: "#8FD3AE", pale: "#E1F4E9" },
];

/** A shop keeps the same colours everywhere, worked out from its own ID. */
export function paintFor(shopId: string): ShopPaint {
  let sum = 0;
  for (let i = 0; i < shopId.length; i += 1) sum = (sum * 31 + shopId.charCodeAt(i)) >>> 0;
  return PAINTS[sum % PAINTS.length];
}

function signLines(name: string): string[] {
  const max = 15;
  if (name.length <= max) return [name];
  const lines = ["", ""];
  let row = 0;
  for (const word of name.split(/\s+/)) {
    const next = lines[row] ? lines[row] + " " + word : word;
    if (next.length <= max || !lines[row]) lines[row] = next;
    else if (row === 0) lines[(row = 1)] = word;
    else {
      lines[1] += "…";
      break;
    }
  }
  return lines.filter(Boolean).map((l) => (l.length > max + 2 ? l.slice(0, max) + "…" : l));
}

export function Shopfront({
  name,
  paint,
  art,
  open = true,
}: {
  name: string;
  paint: ShopPaint;
  art: ArtName;
  open?: boolean;
}) {
  const lines = signLines(name);
  const roof = ROOFS[(name.length + (name.charCodeAt(0) || 0)) % ROOFS.length];
  return (
    <svg viewBox="0 -30 150 226" aria-hidden="true" focusable="false">
      <path d={roof + "V196H8z"} fill={paint.wall} />
      <path d={roof + "V54H8z"} fill="#FFFFFF" opacity="0.1" />
      {name && <rect x="13" y="15" width="124" height="31" rx="6" fill="#FFF6DF" />}
      {lines.map((line, i) => (
        <text
          key={line + i}
          x="75"
          y={lines.length === 1 ? 36 : 28 + i * 13}
          textAnchor="middle"
          fontSize={lines.length === 1 ? 16 : 12.5}
          fontWeight="700"
          fill={paint.wall}
          className="nj-sign"
        >
          {line}
        </text>
      ))}
      <path d="M16 66h80v94H16z" fill="#00363D" opacity="0.35" />
      <path d="M20 66h72v90H20z" fill={open ? "#FFF0BF" : "#C5D4D6"} />
      {open && <path d="M34 66h44l14 60v30H20v-30z" fill="#FFFFFF" opacity="0.7" />}
      <svg x="20" y="88" width="72" height="60" viewBox="0 0 120 100">
        {ART[art]}
      </svg>
      <path d="M20 148h72v8H20z" fill={paint.awning} />
      <path d="M102 66h32v130h-32z" fill="#00363D" />
      <path d="M107 80h22v62h-22z" fill={open ? "#FFD36B" : "#33565B"} />
      <path d="M118 80v62M107 111h22" stroke="#00363D" strokeWidth="2.5" />
      <circle cx="108" cy="156" r="3" fill="#FFC94D" />
      <path d="M16 168h80v28H16z" fill="#00363D" opacity="0.22" />
      <path d="M26 182h22l-3 14H29z" fill="#D9734A" />
      <path d="M37 183c-14-2-14-13-8-15 1 5 5 7 8 8-3-8 0-13 3-14 2 5 1 10 0 14 3-3 7-4 9-2 0 6-6 9-12 9z" fill="#4FA477" />
      <path d="M0 46h150v7H0z" fill="#00363D" opacity="0.25" />
      <path
        d="M0 46h30v30a15 15 0 0 1-30 0zM60 46h30v30a15 15 0 0 1-30 0zM120 46h30v30a15 15 0 0 1-30 0z"
        fill={paint.awning}
      />
      <path d="M30 46h30v30a15 15 0 0 1-30 0zM90 46h30v30a15 15 0 0 1-30 0z" fill="#FFFFFF" />
      <path className="nj-snowcap" d={roof} fill="none" stroke="#FFFFFF" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* Three roof shapes, so the street does not look copied and pasted. */
const ROOFS = [
  "M8 8h22c14-32 76-32 90 0h22",
  "M8 8L75-22 142 8",
  "M8 8h26v-20h82v20h26",
];

export function Scooter({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 98 66" aria-hidden="true" focusable="false">
      <path d="M72 48L78 14h-9" fill="none" stroke="#10292D" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M30 6h34v28H30z" fill="#E8436C" />
      <path d="M30 6h34v8H30z" fill="#FFC94D" />
      <path d="M14 34h50l10 14H12z" fill="#FFFFFF" />
      <circle cx="22" cy="52" r="10" fill="#10292D" />
      <circle cx="78" cy="52" r="10" fill="#10292D" />
      <circle cx="22" cy="52" r="4" fill="#FFFFFF" />
      <circle cx="78" cy="52" r="4" fill="#FFFFFF" />
    </svg>
  );
}

/** A betel nut palm, the tree in almost every yard in Assam. */
function Palm({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <path d="M-3 0C-1-50-2-90 2-128h4C4-90 5-50 5 0z" />
      <path d="M4-126C-10-146-30-146-44-126c16-6 30-6 48 0zM4-126c14-20 34-20 48 0-16-6-30-6-48 0zM4-126C-12-136-32-128-38-104c12-14 24-20 42-22zM4-126c16-10 36-2 42 22-12-14-24-20-42-22zM4-126C-2-146-14-158-28-156c14 6 22 16 32 30zM4-126c6-20 18-32 32-30-14 6-22 16-32 30z" />
    </g>
  );
}

/** The last sun behind the foothills, with palms and village roofs in front. */
export function DuskSky() {
  return (
    <svg className="nj-dusk" viewBox="0 0 1200 320" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="nj-glow">
          <stop offset="0" stopColor="#FFE2A0" stopOpacity="0.95" />
          <stop offset="0.45" stopColor="#FFC98A" stopOpacity="0.45" />
          <stop offset="1" stopColor="#FFC98A" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="640" cy="176" r="190" fill="url(#nj-glow)" />
      <circle cx="640" cy="176" r="62" fill="#FFF3CF" />
      <path d="M0 214c80-10 130-62 214-62 92 0 128 50 214 46 80-4 122-44 204-44 88 0 128 50 216 48 78-2 118-54 200-54 70 0 104 36 152 44v128H0z" fill="#C9826F" />
      <path d="M0 246c120-2 170-44 280-40 116 4 172 40 292 36 112-4 168-38 286-36 122 2 208 40 342 32v82H0z" fill="#6E6E78" />
      <path d="M0 274c160-22 290-18 440-6 180 14 330-14 500-10 100 2 180 10 260 12v50H0z" fill="#24505E" />
      <g fill="#1B4350">
        <Palm x={96} y={324} size={1.15} />
        <Palm x={142} y={324} size={0.85} />
        <Palm x={468} y={324} size={1} />
        <Palm x={760} y={324} size={1.2} />
        <Palm x={806} y={324} size={0.9} />
        <Palm x={1106} y={324} size={1.1} />
        <path d="M232 300v-34l-14 2 48-34 48 34-14-2v34zM884 300v-30l-12 2 42-30 42 30-12-2v30z" />
      </g>
      <path d="M256 276h18v16h-18zM906 278h16v14h-16z" fill="#FFD36B" />
    </svg>
  );
}

const BULBS = ["#FFD36B", "#FF7D9C", "#FFF6DF", "#8FE0C2"];

/** Bazaar lights hung over the street. */
export function StreetLights() {
  return (
    <svg className="nj-lights" height="58" width="100%" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="nj-lights" width="240" height="58" patternUnits="userSpaceOnUse">
          <path d="M0 6Q120 54 240 6" fill="none" stroke="#0A333D" strokeWidth="2" />
          {[20, 60, 100, 140, 180, 220].map((x, i) => {
            const t = x / 240;
            const y = 6 + 96 * t * (1 - t);
            const color = BULBS[i % BULBS.length];
            return (
              <g key={x}>
                <circle cx={x} cy={y + 9} r="12" fill={color} opacity="0.28" />
                <path d={`M${x - 2.5} ${y}h5v5h-5z`} fill="#0A333D" />
                <circle cx={x} cy={y + 9} r="5.5" fill={color} />
              </g>
            );
          })}
        </pattern>
      </defs>
      <rect width="100%" height="58" fill="url(#nj-lights)" />
    </svg>
  );
}

/* Fixed list, so the server and the browser draw the same flakes. */
const FLAKES = Array.from({ length: 30 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 3 + ((i * 7) % 4) * 1.3,
  time: 11 + ((i * 5) % 9),
  start: (i * 13) % 20,
  sway: ((i * 17) % 5) * 9 - 18,
}));

/** A very light snowfall. */
export function Snow() {
  return (
    <div className="nj-snow" aria-hidden="true">
      {FLAKES.map((f, i) => (
        <i
          key={i}
          style={
            {
              left: f.left + "%",
              top: (i * 29) % 88 + "%",
              width: f.size,
              height: f.size,
              animationDuration: f.time + "s",
              animationDelay: -f.start + "s",
              "--sway": f.sway + "px",
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Road sign for the crossroads in the middle of town. */
export function TownSign() {
  return (
    <svg className="nj-townsign" viewBox="0 0 132 138" role="img" aria-label="Gogamukh">
      <path d="M28 60h9v78h-9zM95 60h9v78h-9z" fill="#0A333D" />
      <rect x="3" y="20" width="126" height="56" rx="11" fill="#FFF6DF" />
      <rect x="8" y="25" width="116" height="46" rx="7" fill="#1F6B4A" />
      <text x="66" y="55" textAnchor="middle" fontSize="22" fontWeight="700" fill="#FFFFFF" className="nj-sign">Gogamukh</text>
      <path className="nj-snowcap" d="M12 19h108" fill="none" stroke="#FFFFFF" strokeWidth="9" strokeLinecap="round" />
      <path className="nj-snowcap" d="M12 138c2-12 16-15 24-8 8-8 24-4 26 8zM78 138c4-10 18-12 26-6 8-4 18-2 20 6z" fill="#FFFFFF" />
    </svg>
  );
}
