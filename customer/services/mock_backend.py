"""
MOCK BACKEND  -  a pretend version of Anish's API that lives inside this app.

It has exactly the same methods as HttpApiClient in api_client.py, so the
screens do not know (or care) which one they talk to. Switch with
NIJOMART_API_MODE=mock|real in .env.

It keeps everything in memory (a restart forgets it). It creates NO database
tables - Anish owns the database.

Everything that is "pretend" is marked MOCK. Do not copy business rules from
here: fees, zones and rewards are placeholders until B3 / O1 / B12 are real.
"""
import hashlib
import secrets
import time
import uuid

from . import mock_data, pricing
from .errors import ApiError


def _iso(ts):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts))


class MockBackend:
    is_mock = True

    def __init__(self, cfg):
        self.cfg = cfg
        self.clock = time.time          # tests replace this to "travel in time"
        self.challenges = {}            # challenge_id -> dict (OTP stored as a hash)
        self.last_challenge = {}        # mobile -> challenge_id
        self.otp_requests = {}          # mobile -> [timestamps]
        self.tokens = {}                # token -> mobile
        self.users = {}                 # mobile -> user dict
        self.addresses = {}             # user_id -> [address]
        self.quotes = {}
        self.orders = {}
        self.idempotency = {}           # (user_id, key) -> order_id
        self.feedback = []
        self.issues = []
        self._order_seq = 100000

    # ------------------------------------------------------------------ auth
    def request_otp(self, mobile):
        now = self.clock()
        recent = [t for t in self.otp_requests.get(mobile, []) if now - t < 3600]
        if len(recent) >= 5:
            raise ApiError("OTP_RATE_LIMIT", "Too many OTP requests. Please try again after some time.", 429)
        prev_id = self.last_challenge.get(mobile)
        if prev_id and now - self.challenges[prev_id]["created"] < 30:
            raise ApiError("OTP_RESEND_TOO_SOON", "Please wait 30 seconds before asking for a new OTP.", 429)
        otp = self.cfg.get("MOCK_FIXED_OTP") or "%06d" % secrets.randbelow(1000000)
        salt = secrets.token_hex(8)
        cid = "ch_" + uuid.uuid4().hex[:12]
        self.challenges[cid] = {
            "mobile": mobile, "salt": salt, "hash": hashlib.sha256((salt + otp).encode()).hexdigest(),
            "created": now, "expires": now + 300, "attempts": 0, "used": False,
        }
        self.last_challenge[mobile] = cid
        self.otp_requests[mobile] = recent + [now]
        print("[MOCK SMS] OTP for %s is %s  (development only)" % (mobile, otp))
        result = {"challenge_id": cid, "expires_in": 300, "resend_after": 30}
        if self.cfg.get("MOCK_EXPOSE_OTP"):
            result["dev_otp"] = otp
        return result

    def verify_otp(self, mobile, challenge_id, otp):
        ch = self.challenges.get(challenge_id)
        if not ch or ch["mobile"] != mobile:
            raise ApiError("OTP_INVALID", "This OTP request is not valid. Please request a new OTP.", 400)
        now = self.clock()
        if ch["used"] or now > ch["expires"]:
            raise ApiError("OTP_EXPIRED", "This OTP has expired. Please request a new one.", 400)
        if ch["attempts"] >= 5:
            raise ApiError("OTP_TOO_MANY_ATTEMPTS", "Too many wrong attempts. Please request a new OTP.", 429)
        ch["attempts"] += 1
        if hashlib.sha256((ch["salt"] + otp).encode()).hexdigest() != ch["hash"]:
            left = 5 - ch["attempts"]
            raise ApiError("OTP_WRONG", "Wrong OTP. %d attempt(s) left." % left, 400)
        ch["used"] = True
        user = self.users.setdefault(mobile, {
            "id": "u_" + hashlib.sha1(mobile.encode()).hexdigest()[:8], "mobile": mobile, "name": "",
        })
        token = secrets.token_urlsafe(24)
        self.tokens[token] = mobile
        return {"access_token": token, "user": dict(user)}

    def logout(self, token):
        self.tokens.pop(token, None)
        return {}

    def _user(self, token):
        mobile = self.tokens.get(token)
        if not mobile:
            raise ApiError("UNAUTHENTICATED", "Please log in again.", 401)
        return self.users[mobile]

    def get_me(self, token):
        return dict(self._user(token))

    def update_me(self, token, name):
        user = self._user(token)
        user["name"] = name
        return dict(user)

    # ------------------------------------------------------------- catalogue
    def list_categories(self):
        return list(mock_data.CATEGORIES)

    def list_shops(self):
        return [dict(s) for s in mock_data.SHOPS]

    def list_products(self, q="", category="", shop_id="", sort="", in_stock_only=False,
                      page=1, page_size=12):
        items = mock_data.PRODUCTS
        words = [w for w in (q or "").lower().split() if w]
        if words:
            def hay(p):
                return " ".join([p["name"], p["description"], p["shop_name"],
                                 mock_data.CATEGORY_NAMES.get(p["category"], "")]).lower()
            items = [p for p in items if all(w in hay(p) for w in words)]
        if category:
            items = [p for p in items if p["category"] == category]
        if shop_id:
            items = [p for p in items if p["shop_id"] == shop_id]
        if in_stock_only:
            items = [p for p in items if p["in_stock"]]
        if sort == "price_asc":
            items = sorted(items, key=lambda p: p["price_paise"])
        elif sort == "price_desc":
            items = sorted(items, key=lambda p: -p["price_paise"])
        elif sort == "name":
            items = sorted(items, key=lambda p: p["name"].lower())
        total = len(items)
        page_size = max(1, page_size)
        pages = max(1, -(-total // page_size))
        page = min(max(1, page), pages)
        chunk = items[(page - 1) * page_size: page * page_size]
        return {"items": [dict(p) for p in chunk], "total": total, "page": page,
                "pages": pages, "page_size": page_size}

    def get_product(self, product_id):
        for p in mock_data.PRODUCTS:
            if p["id"] == product_id:
                return dict(p)
        raise ApiError("PRODUCT_NOT_FOUND", "We could not find that product.", 404)

    # ----------------------------------------------------------------- zones
    def check_zone(self, lat, lng):
        for zone in self.cfg["MOCK_ZONES"]:
            if pricing.point_in_polygon(lat, lng, zone["polygon"]):
                core = any(z["town_core"] and pricing.point_in_polygon(lat, lng, z["polygon"])
                           for z in self.cfg["MOCK_ZONES"])
                name = next(z["name"] for z in self.cfg["MOCK_ZONES"]
                            if z["town_core"] and pricing.point_in_polygon(lat, lng, z["polygon"])) if core else zone["name"]
                return {"serviceable": True, "zone_name": name, "in_town_core": core,
                        "message": "We deliver here."}
        return {"serviceable": False, "zone_name": None, "in_town_core": False,
                "message": "Sorry, this location is outside our delivery area."}

    # ------------------------------------------------------------- addresses
    def list_addresses(self, token):
        user = self._user(token)
        return [dict(a) for a in self.addresses.get(user["id"], [])]

    def save_address(self, token, data, address_id=None):
        user = self._user(token)
        zone = self.check_zone(data["lat"], data["lng"])
        if not zone["serviceable"]:
            raise ApiError("ADDRESS_OUT_OF_ZONE", zone["message"], 422)
        book = self.addresses.setdefault(user["id"], [])
        record = dict(data)
        record["zone_name"] = zone["zone_name"]
        record["in_town_core"] = zone["in_town_core"]
        if address_id:
            for i, a in enumerate(book):
                if a["id"] == address_id:
                    record["id"] = address_id
                    record["is_default"] = bool(data.get("is_default", a.get("is_default")))
                    book[i] = record
                    break
            else:
                raise ApiError("ADDRESS_NOT_FOUND", "We could not find that address.", 404)
        else:
            record["id"] = "a_" + uuid.uuid4().hex[:8]
            record["is_default"] = bool(data.get("is_default")) or not book
            book.append(record)
        if record["is_default"]:
            for a in book:
                a["is_default"] = a["id"] == record["id"]
        return dict(record)

    def delete_address(self, token, address_id):
        user = self._user(token)
        book = self.addresses.get(user["id"], [])
        new = [a for a in book if a["id"] != address_id]
        if len(new) == len(book):
            raise ApiError("ADDRESS_NOT_FOUND", "We could not find that address.", 404)
        if new and not any(a["is_default"] for a in new):
            new[0]["is_default"] = True
        self.addresses[user["id"]] = new
        return {}

    # ----------------------------------------------------------------- quote
    def create_quote(self, token, items, address_id, delivery_mode="on_demand"):
        user = self._user(token)
        if not items:
            raise ApiError("EMPTY_CART", "Your cart is empty.", 400)
        address = next((a for a in self.addresses.get(user["id"], []) if a["id"] == address_id), None)
        if not address:
            raise ApiError("ADDRESS_NOT_FOUND", "Please choose a delivery address.", 404)
        lines, shop_ids, hot = [], set(), False
        for it in items:
            p = self.get_product(it["product_id"])
            qty = int(it["qty"])
            if qty < 1:
                raise ApiError("VALIDATION_ERROR", "Quantity must be at least 1.", 400)
            if not p["in_stock"] or qty > p["stock_qty"]:
                raise ApiError("OUT_OF_STOCK", "%s is not available in that quantity." % p["name"], 409)
            shop_ids.add(p["shop_id"])
            hot = hot or p["is_hot_food"]
            lines.append({"product_id": p["id"], "name": p["name"], "shop_id": p["shop_id"],
                          "shop_name": p["shop_name"], "qty": qty, "unit": p["unit"],
                          "unit_price_paise": p["price_paise"], "line_total_paise": p["price_paise"] * qty,
                          "is_hot_food": p["is_hot_food"], "image": p["image"]})
        if hot and len(shop_ids) > 1:   # server-side copy of rule C2
            raise ApiError("CART_HOT_FOOD_MULTI_SHOP",
                           "Hot food can only be ordered from one shop at a time.", 409)
        zone = self.check_zone(address["lat"], address["lng"])
        if not zone["serviceable"]:
            raise ApiError("ADDRESS_OUT_OF_ZONE", zone["message"], 422)
        shops = {s["id"]: s for s in mock_data.SHOPS}
        road = self.cfg["MOCK_PRICING"]["road_factor"]
        distance = max(pricing.haversine_km(shops[s]["lat"], shops[s]["lng"],
                                            address["lat"], address["lng"]) for s in shop_ids) * road
        shops_in_core = all(self.check_zone(shops[s]["lat"], shops[s]["lng"])["in_town_core"] for s in shop_ids)
        in_core = zone["in_town_core"] and shops_in_core
        subtotal = sum(l["line_total_paise"] for l in lines)
        quote = {"quote_id": "q_" + uuid.uuid4().hex[:12], "user_id": user["id"], "items": lines,
                 "address_id": address_id, "delivery_mode": "on_demand",
                 "distance_km": round(distance, 2), "in_town_core": in_core,
                 "expires_ts": self.clock() + self.cfg["MOCK_QUOTE_SECONDS"], "order_id": None}
        quote.update(pricing.compute_breakdown(subtotal, distance, in_core, self.cfg["MOCK_PRICING"]))
        self.quotes[quote["quote_id"]] = quote
        out = {k: v for k, v in quote.items() if k not in ("user_id", "expires_ts", "order_id")}
        out["expires_at"] = _iso(quote["expires_ts"])
        out["expires_in_seconds"] = self.cfg["MOCK_QUOTE_SECONDS"]
        return out

    # ---------------------------------------------------------------- orders
    def create_order(self, token, quote_id, address_id, idempotency_key):
        user = self._user(token)
        if not idempotency_key:
            raise ApiError("VALIDATION_ERROR", "Missing idempotency key.", 400)
        existing = self.idempotency.get((user["id"], idempotency_key))
        if existing:                              # retry-safe: same key = same order
            return self.get_order(token, existing)
        quote = self.quotes.get(quote_id)
        if not quote or quote["user_id"] != user["id"]:
            raise ApiError("QUOTE_NOT_FOUND", "We could not find that price quote. Please review your cart again.", 404)
        if self.clock() > quote["expires_ts"]:
            raise ApiError("QUOTE_EXPIRED", "Your price quote expired (quotes last 10 minutes). Please review again.", 409)
        if quote["order_id"]:
            raise ApiError("QUOTE_ALREADY_USED", "This quote was already used for an order.", 409)
        address = next((a for a in self.addresses.get(user["id"], []) if a["id"] == address_id), None)
        if not address or address_id != quote["address_id"]:
            raise ApiError("ADDRESS_NOT_FOUND", "Please choose a delivery address.", 404)
        self._order_seq += 1
        now = self.clock()
        order = {
            "id": "o_" + uuid.uuid4().hex[:10], "number": "NM%d" % self._order_seq, "user_id": user["id"],
            "items": quote["items"], "created_ts": now, "pay_by_ts": now + self.cfg["MOCK_PAY_WINDOW_SECONDS"],
            "status": "pending_payment", "payment_status": "pending", "paid_ts": None,
            "address": {k: address[k] for k in ("label", "name", "phone", "line1", "landmark",
                                                "locality", "pincode", "lat", "lng")},
            "delivery_mode": quote["delivery_mode"], "cancel_reason": None,
            "distance_km": quote["distance_km"],
        }
        for k in ("subtotal_paise", "platform_fee_paise", "delivery_fee_paise", "gst_paise", "total_paise"):
            order[k] = quote[k]
        self.orders[order["id"]] = order
        quote["order_id"] = order["id"]
        self.idempotency[(user["id"], idempotency_key)] = order["id"]
        return self._public(order)

    def _order(self, token, order_id):
        user = self._user(token)
        order = self.orders.get(order_id)
        if not order or order["user_id"] != user["id"]:
            raise ApiError("ORDER_NOT_FOUND", "We could not find that order.", 404)
        self._progress(order)
        return order

    def _progress(self, order):
        """Move the pretend order forward based on the clock (MOCK)."""
        now = self.clock()
        if order["status"] == "cancelled":
            return
        if order["payment_status"] != "paid":
            if now > order["pay_by_ts"]:
                order["status"] = "cancelled"
                order["cancel_reason"] = "Payment was not completed within 10 minutes."
            return
        flow = self.cfg["ORDER_FLOW"]
        step = max(1, self.cfg["MOCK_STEP_SECONDS"])
        order["status"] = flow[min(int((now - order["paid_ts"]) // step), len(flow) - 1)]

    def _public(self, order):
        flow = self.cfg["ORDER_FLOW"]
        step = max(1, self.cfg["MOCK_STEP_SECONDS"])
        shops = {}
        for it in order["items"]:
            so = shops.setdefault(it["shop_id"], {"shop_id": it["shop_id"], "shop_name": it["shop_name"],
                                                  "status": order["status"], "items": []})
            so["items"].append(dict(it))
        data = {k: v for k, v in order.items()
                if k not in ("user_id", "items", "created_ts", "pay_by_ts", "paid_ts")}
        data["created_at"] = _iso(order["created_ts"])
        data["pay_by"] = _iso(order["pay_by_ts"])
        data["shop_orders"] = list(shops.values())
        data["items"] = [dict(i) for i in order["items"]]
        data["driver"] = None
        data["driver_location"] = None
        data["delivery_otp"] = None
        data["timeline"] = []
        if order["paid_ts"]:
            idx = flow.index(order["status"]) if order["status"] in flow else 0
            data["timeline"] = [{"status": s, "at": _iso(order["paid_ts"] + i * step)}
                                for i, s in enumerate(flow[: idx + 1])]
            if idx >= flow.index("ready"):
                data["driver"] = {"name": "Rajib Gogoi (mock driver)", "vehicle": "Bike"}
            if order["status"] == "on_the_way":
                data["delivery_otp"] = "%04d" % (int(hashlib.sha1(order["id"].encode()).hexdigest(), 16) % 10000)
                start = order["paid_ts"] + flow.index("on_the_way") * step
                frac = min(1.0, max(0.0, (self.clock() - start) / step))
                first = next(s for s in mock_data.SHOPS if s["id"] == order["items"][0]["shop_id"])
                a = order["address"]
                data["driver_location"] = {
                    "lat": first["lat"] + (a["lat"] - first["lat"]) * frac,
                    "lng": first["lng"] + (a["lng"] - first["lng"]) * frac,
                    "updated_at": _iso(self.clock())}
        return data

    def list_orders(self, token):
        user = self._user(token)
        mine = [o for o in self.orders.values() if o["user_id"] == user["id"]]
        for o in mine:
            self._progress(o)
        return [self._public(o) for o in sorted(mine, key=lambda o: -o["created_ts"])]

    def get_order(self, token, order_id):
        return self._public(self._order(token, order_id))

    def get_tracking(self, token, order_id):
        o = self.get_order(token, order_id)
        return {k: o[k] for k in ("id", "number", "status", "payment_status", "timeline",
                                  "driver", "driver_location", "delivery_otp", "cancel_reason")}

    # --------------------------------------------------------------- payment
    def start_payment(self, token, order_id, method="upi"):
        order = self._order(token, order_id)
        if order["status"] == "cancelled":
            raise ApiError("ORDER_CANCELLED", "This order was cancelled, so it cannot be paid.", 409)
        if order["payment_status"] == "paid":
            raise ApiError("ALREADY_PAID", "This order is already paid.", 409)
        # MOCK: a real backend returns a gateway page link here (payment_url).
        return {"mode": "mock", "payment_id": "pay_mock_" + order["id"], "amount_paise": order["total_paise"]}

    def get_payment_status(self, token, order_id):
        order = self._order(token, order_id)
        return {"order_id": order["id"], "payment_status": order["payment_status"]}

    def mock_complete_payment(self, token, order_id, success):
        """MOCK ONLY: pretend the gateway told us the result. No real money."""
        order = self._order(token, order_id)
        if order["status"] == "cancelled":
            raise ApiError("ORDER_CANCELLED", "This order was cancelled, so it cannot be paid.", 409)
        if order["payment_status"] == "paid":
            return {"payment_status": "paid"}
        if success:
            order["payment_status"] = "paid"
            order["paid_ts"] = self.clock()
            order["status"] = "placed"
        else:
            order["payment_status"] = "failed"
        return {"payment_status": order["payment_status"]}

    # --------------------------------------------------- feedback and rewards
    def submit_feedback(self, token, order_id, rating, comment):
        order = self._order(token, order_id)
        if order["status"] != "delivered":
            raise ApiError("ORDER_NOT_DELIVERED", "You can rate an order after it is delivered.", 409)
        self.feedback.append({"order_id": order_id, "rating": rating, "comment": comment})
        return {"ok": True}

    def submit_issue(self, token, order_id, category, description):
        self._order(token, order_id)
        ref = "IS%04d" % (len(self.issues) + 1)
        self.issues.append({"ref": ref, "order_id": order_id, "category": category, "description": description})
        return {"reference": ref}

    def get_rewards(self, token):
        user = self._user(token)
        rules = self.cfg["MOCK_REWARDS"]
        delivered = [o for o in self.orders.values() if o["user_id"] == user["id"]]
        for o in delivered:
            self._progress(o)
        delivered = sorted([o for o in delivered if o["status"] == "delivered"], key=lambda o: o["created_ts"])
        n = rules["free_delivery_every_n_orders"]
        return {
            "is_mock": True,
            "points_balance": len(delivered) * rules["points_per_order"],
            "free_delivery": {"orders_counted": len(delivered) % n, "orders_needed": n,
                              "free_deliveries_available": len(delivered) // n},
            "history": [{"at": _iso(o["created_ts"]), "description": "Order %s delivered" % o["number"],
                         "points": rules["points_per_order"]} for o in reversed(delivered)],
        }
