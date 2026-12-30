"""Re-creates the MOCK category images in static/images/categories/.
Real product photos come from the catalogue API (B9 / O9).   Run: python tools/generate_placeholder_images.py"""
import os

ICONS = {
    "grocery": ("#34d399", "#047857", '<path d="M3 9h18l-2 10H5L3 9z"/><path d="M8 9l3-5M16 9l-3-5"/><path d="M9 13v3M12 13v3M15 13v3"/>'),
    "hot_food": ("#fb923c", "#c2410c", '<path d="M4 11h16a8 8 0 0 1-16 0z"/><path d="M8 3c-1 2 1 3 0 5M12 3c-1 2 1 3 0 5M16 3c-1 2 1 3 0 5"/>'),
    "pharmacy": ("#60a5fa", "#1d4ed8", '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>'),
    "fashion": ("#f472b6", "#be185d", '<path d="M8 3l-5 3 2 4 3-1v11h8V9l3 1 2-4-5-3c-1 2-3 2-4 2s-3 0-4-2z"/>'),
    "electronics": ("#a78bfa", "#5b21b6", '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>'),
    "books": ("#fbbf24", "#b45309", '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>'),
    "hardware": ("#94a3b8", "#334155", '<path d="M14 4l6 6-3 3-6-6z"/><path d="M13 8L4 17l3 3 9-9"/>'),
    "beauty": ("#fb7185", "#9f1239", '<path d="M9 21V11h6v10z"/><path d="M10 11V6l2-3 2 3v5"/>'),
    "gifts": ("#f87171", "#b91c1c", '<rect x="3" y="8" width="18" height="4"/><path d="M5 12v9h14v-9M12 8v13"/><path d="M12 8c-3 0-5-1-5-3s3-2 5 3c2-5 5-5 5-3s-2 3-5 3"/>'),
    "home": ("#2dd4bf", "#0f766e", '<path d="M3 11l9-8 9 8"/><path d="M5 10v11h14V10"/><path d="M10 21v-6h4v6"/>'),
}
T = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300" role="img">'
     '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient></defs>'
     '<rect width="400" height="300" fill="url(#g)"/><circle cx="330" cy="40" r="90" fill="#fff" opacity=".10"/><circle cx="50" cy="270" r="80" fill="#fff" opacity=".10"/>'
     '<g transform="translate(112 62) scale(7)" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">{icon}</g></svg>\n')
out = os.path.join(os.path.dirname(__file__), "..", "static", "images", "categories")
os.makedirs(out, exist_ok=True)
for name, (a, b, icon) in ICONS.items():
    open(os.path.join(out, name + ".svg"), "w", encoding="utf-8").write(T.format(a=a, b=b, icon=icon))
print("wrote", len(ICONS), "images")
