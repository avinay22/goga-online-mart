"""
NijoMart customer app - ALL settings live here.

Rules:
* Nothing secret is written in this file. Secrets come from the environment
  (.env file locally, real environment variables in production).
* Every backend endpoint path is listed in DEFAULT_ENDPOINTS and can be
  overridden from .env (NIJOMART_ENDPOINT_<NAME>), so when Anish's API contract
  (B11) is published you only change paths here - not in the code.
* Anything starting with MOCK_ is used ONLY by the fake backend in
  services/mock_backend.py. Real fees, zones and reward rules come from the
  real backend (the blueprint says: "screens never decide prices").
"""
import os
import secrets
from datetime import timedelta

from dotenv import load_dotenv

load_dotenv()


def _env_int(name, default):
    try:
        return int(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


def _env_bool(name, default):
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


# ASSUMED paths: the OpenAPI file (B11) is not available yet.
# {id} is replaced with an id at call time. Change here, or override in .env.
DEFAULT_ENDPOINTS = {
    "otp_request": "/auth/otp/request",      # POST  {mobile}
    "otp_verify": "/auth/otp/verify",        # POST  {mobile, challenge_id, otp}
    "logout": "/auth/logout",                # POST
    "me": "/me",                             # GET / PATCH {name}
    "categories": "/catalogue/categories",   # GET            (B9)
    "shops": "/catalogue/shops",             # GET            (B9)
    "products": "/catalogue/products",       # GET ?q&category&shop_id&sort&in_stock&page (B9)
    "product": "/catalogue/products/{id}",   # GET            (B9)
    "zone_check": "/zones/check",            # POST {lat,lng} (O1 data)
    "addresses": "/addresses",               # GET / POST
    "address": "/addresses/{id}",            # PUT / DELETE
    "quote": "/quotes",                      # POST           (B3)
    "orders": "/orders",                     # GET / POST     (B6)
    "order": "/orders/{id}",                 # GET            (B6)
    "payment_start": "/orders/{id}/payment", # POST           (B6)
    "payment_status": "/orders/{id}/payment",# GET            (B6)
    "tracking": "/orders/{id}/tracking",     # GET            (B13)
    "feedback": "/orders/{id}/feedback",     # POST
    "issues": "/issues",                     # POST
    "rewards": "/rewards",                   # GET            (B12)
}


def load_endpoints():
    return {
        key: os.getenv("NIJOMART_ENDPOINT_" + key.upper(), path)
        for key, path in DEFAULT_ENDPOINTS.items()
    }


class Config:
    APP_NAME = "NijoMart"
    SERVICE_AREA_NAME = "Gogamukh"

    # --- security --------------------------------------------------------
    # Development fallback: a random key per start (logs you out on restart).
    # Set SECRET_KEY in .env for a stable key. Never commit it.
    SECRET_KEY = os.getenv("SECRET_KEY") or secrets.token_hex(32)
    SECRET_KEY_IS_FALLBACK = not os.getenv("SECRET_KEY")
    PERMANENT_SESSION_LIFETIME = timedelta(days=_env_int("SESSION_DAYS", 7))
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = _env_bool("SESSION_COOKIE_SECURE", False)  # True behind HTTPS
    CSRF_ENABLED = True

    # --- backend connection ---------------------------------------------
    API_MODE = os.getenv("NIJOMART_API_MODE", "mock").strip().lower()  # mock | real
    API_BASE_URL = os.getenv("NIJOMART_API_BASE_URL", "http://localhost:4000/v1")
    API_TIMEOUT_SECONDS = _env_int("NIJOMART_API_TIMEOUT", 10)
    ENDPOINTS = load_endpoints()

    # --- UI behaviour (not business rules) ----------------------------
    PAGE_SIZE = 12
    CART_MAX_QTY_PER_ITEM = _env_int("CART_MAX_QTY_PER_ITEM", 10)  # UI guard only
    # Map for address pin (C8). OpenStreetMap tiles are a DEVELOPMENT placeholder
    # until Anish sets up the maps account (O4).
    MAP_TILE_URL = os.getenv("MAP_TILE_URL", "https://tile.openstreetmap.org/{z}/{x}/{y}.png")
    MAP_ATTRIBUTION = os.getenv("MAP_ATTRIBUTION", "&copy; OpenStreetMap contributors")
    MAP_DEFAULT_LAT = float(os.getenv("MAP_DEFAULT_LAT", "27.42"))   # placeholder centre
    MAP_DEFAULT_LNG = float(os.getenv("MAP_DEFAULT_LNG", "94.33"))
    MAP_DEFAULT_ZOOM = _env_int("MAP_DEFAULT_ZOOM", 14)

    # --- order status display (ASSUMED status names, confirm with B6/B13) ---
    ORDER_FLOW = ["placed", "accepted", "ready", "on_the_way", "delivered"]
    ORDER_STATUS_LABELS = {
        "pending_payment": "Waiting for payment",
        "placed": "Order placed",
        "accepted": "Shop accepted",
        "ready": "Packed and ready",
        "on_the_way": "On the way",
        "delivered": "Delivered",
        "cancelled": "Cancelled",
    }

    # ===================================================================
    # MOCK ONLY - used by services/mock_backend.py, ignored in real mode.
    # ===================================================================
    MOCK_EXPOSE_OTP = _env_bool("MOCK_EXPOSE_OTP", True)   # show OTP on screen (dev only!)
    MOCK_FIXED_OTP = os.getenv("MOCK_FIXED_OTP", "")       # e.g. 123456; empty = random
    MOCK_STEP_SECONDS = _env_int("MOCK_STEP_SECONDS", 15)  # seconds per order status step
    MOCK_QUOTE_SECONDS = 600       # blueprint: quote valid 10 minutes
    MOCK_PAY_WINDOW_SECONDS = 600  # blueprint: unpaid order cancels after ~10 minutes
    # Fee numbers below are PLACEHOLDERS (in paise). The platform-fee and GST
    # rules come from the blueprint; the delivery-fee table is invented for the
    # mock because the real one lives in Anish's pricing rules (B3).
    MOCK_PRICING = {
        "platform_min_paise": 900,      # blueprint: higher of Rs 9 ...
        "platform_pct_bp": 100,         # ... and 1% of basket (100 basis points)
        "platform_cap_paise": 4000,     # ... capped at Rs 40
        "gst_bp": 1800,                 # blueprint: 18% on platform + delivery fee
        "road_factor": 1.3,             # blueprint: straight-line x 1.3 fallback
        "free_km": 1.0,
        "town_base_paise": 2000,        # MOCK delivery fee, town core, up to free_km
        "town_extra_per_km_paise": 500, # MOCK
        "out_base_paise": 3000,         # MOCK delivery fee outside town core
        "out_extra_per_km_paise": 700,  # MOCK
    }
    # Placeholder zones ONLY. Real polygons come from O1 (Avinay + Anish).
    # Each polygon is a list of (lat, lng) points.
    MOCK_ZONES = [
        {"name": "Gogamukh Town Core (MOCK)", "town_core": True,
         "polygon": [(27.405, 94.315), (27.405, 94.345), (27.435, 94.345), (27.435, 94.315)]},
        {"name": "Gogamukh Outer Area (MOCK)", "town_core": False,
         "polygon": [(27.36, 94.27), (27.36, 94.39), (27.48, 94.39), (27.48, 94.27)]},
    ]
    # Reward numbers are placeholders - real rules come from B12.
    MOCK_REWARDS = {"points_per_order": 10, "free_delivery_every_n_orders": 5}
