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
const PAINTS: ShopPaint[] = [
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
  return (
    <svg viewBox="0 0 150 196" aria-hidden="true" focusable="false">
      <path d="M8 14a8 8 0 0 1 8-8h118a8 8 0 0 1 8 8v182H8z" fill={paint.wall} />
      {lines.map((line, i) => (
        <text
          key={line + i}
          x="75"
          y={lines.length === 1 ? 35 : 28 + i * 14}
          textAnchor="middle"
          fontSize={lines.length === 1 ? 16 : 13}
          fontWeight="700"
          fill="#FFFFFF"
          className="nj-sign"
        >
          {line}
        </text>
      ))}
      <path d="M18 66h76v92H18z" fill="#FFFFFF" />
      <path d="M18 66h76v24H18z" fill="#D8EFED" />
      <svg x="20" y="92" width="72" height="62" viewBox="0 0 120 100">
        {ART[art]}
      </svg>
      <path d="M102 66h32v130h-32z" fill="#00363D" />
      <path d="M107 80h22v58h-22z" fill={open ? "#FFE39A" : "#33565B"} />
      <circle cx="108" cy="150" r="3" fill="#FFC94D" />
      <path
        d="M0 46h30v30a15 15 0 0 1-30 0zM60 46h30v30a15 15 0 0 1-30 0zM120 46h30v30a15 15 0 0 1-30 0z"
        fill={paint.awning}
      />
      <path d="M30 46h30v30a15 15 0 0 1-30 0zM90 46h30v30a15 15 0 0 1-30 0z" fill="#FFFFFF" />
      <path className="nj-snowcap" d="M5 14c0-10 9-13 18-11 10-5 22-4 32 0 12-4 26-4 38 0 10-4 22-4 32 0 11-2 20 1 20 11-8 4-16-1-26 1-14 3-26-3-40 0-14 3-26-2-38 1-14 2-24 2-36-2z" fill="#FFFFFF" />
    </svg>
  );
}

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

/** Low winter sun and the blue foothills north of Gogamukh, behind the street. */
export function WinterSky() {
  return (
    <svg
      className="nj-hills"
      viewBox="0 0 1200 220"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="930" cy="62" r="78" fill="#FFF3D6" opacity="0.55" />
      <circle cx="930" cy="62" r="44" fill="#FFE6AE" />
      <path d="M0 150C90 96 170 82 262 120c70-58 150-76 236-28 66-44 150-50 226 2 78-46 168-48 246 4 76-34 158-30 230 10v112H0z" fill="#B3D0DE" />
      <path d="M0 184c110-46 214-50 330-14 96-44 206-46 306-6 104-38 214-36 318 4 84-24 166-22 246 4v48H0z" fill="#9CC2D1" />
    </svg>
  );
}

export function Mist() {
  return (
    <div className="nj-mist" aria-hidden="true">
      <i />
      <i />
    </div>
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
    <svg className="nj-townsign" viewBox="0 0 132 176" role="img" aria-label="Gogamukh">
      <path d="M30 60h7v116h-7zM95 60h7v116h-7z" fill="#5C7378" />
      <rect x="3" y="34" width="126" height="50" rx="9" fill="#FFFFFF" />
      <rect x="7" y="38" width="118" height="42" rx="6" fill="#1F6B4A" />
      <text x="66" y="69" textAnchor="middle" fontSize="22" fontWeight="700" fill="#FFFFFF" className="nj-sign">Gogamukh</text>
      <path className="nj-snowcap" d="M3 40c0-9 10-11 18-9 8-5 20-4 28 0 12-5 24-4 34 0 10-4 22-3 30 1 9-1 16 1 16 8-10 4-18-2-28 1-14 3-24-3-38 1-14 3-24-3-36 1-10 2-16 1-24-3z" fill="#FFFFFF" />
    </svg>
  );
}
