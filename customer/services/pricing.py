"""
Price maths and geometry helpers.

IMPORTANT (blueprint rule): the REAL backend is the only authority for prices.
This module is used ONLY by the mock backend (services/mock_backend.py) so the
screens can be built before B3/B6 are connected. The real-mode screens never
calculate fees - they just display what the quote API returns.

All money is whole paise (integers). Never use floats for money.
"""
import math


def platform_fee(subtotal_paise, cfg):
    pct = (subtotal_paise * cfg["platform_pct_bp"] + 5000) // 10000  # round half up
    return min(max(cfg["platform_min_paise"], pct), cfg["platform_cap_paise"])


def delivery_fee(distance_km, in_town_core, cfg):
    base = cfg["town_base_paise"] if in_town_core else cfg["out_base_paise"]
    per_km = cfg["town_extra_per_km_paise"] if in_town_core else cfg["out_extra_per_km_paise"]
    extra_km = max(0, math.ceil(distance_km - cfg["free_km"]))
    return base + extra_km * per_km


def gst(taxable_paise, cfg):
    # GST rounding is an OPEN question (blueprint O7). Mock: round half up.
    return (taxable_paise * cfg["gst_bp"] + 5000) // 10000


def compute_breakdown(subtotal_paise, distance_km, in_town_core, cfg):
    platform = platform_fee(subtotal_paise, cfg)
    delivery = delivery_fee(distance_km, in_town_core, cfg)
    tax = gst(platform + delivery, cfg)
    return {
        "subtotal_paise": subtotal_paise,
        "platform_fee_paise": platform,
        "delivery_fee_paise": delivery,
        "gst_paise": tax,
        "total_paise": subtotal_paise + platform + delivery + tax,
    }


# ----------------------------- geometry -----------------------------------
def haversine_km(lat1, lng1, lat2, lng2):
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def point_in_polygon(lat, lng, polygon):
    """Ray-casting test. polygon = [(lat, lng), ...]"""
    inside = False
    n = len(polygon)
    j = n - 1
    for i in range(n):
        yi, xi = polygon[i]
        yj, xj = polygon[j]
        if (xi > lng) != (xj > lng) and lat < (yj - yi) * (lng - xi) / (xj - xi) + yi:
            inside = not inside
        j = i
    return inside
