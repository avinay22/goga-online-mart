"""
The ONE place where the customer app talks to the backend.

Two clients with the SAME method names:
  * MockBackend   (services/mock_backend.py) - pretend backend, default
  * HttpApiClient (this file)                - the real backend by Anish

Switching: set NIJOMART_API_MODE=real and NIJOMART_API_BASE_URL in .env.
No route or template has to change. If the real API's JSON looks different from
what the mock returns, adjust it ONLY inside HttpApiClient (a "normalise" step).

ASSUMED contract: the OpenAPI file (B11) was not available when this was
written. Every assumption is listed in docs/INTEGRATION_NOTES.md.
"""
import requests

from .errors import ApiError
from .mock_backend import MockBackend


class HttpApiClient:
    is_mock = False

    def __init__(self, base_url, endpoints, timeout=10):
        self.base_url = base_url.rstrip("/")
        self.endpoints = endpoints
        self.timeout = timeout
        self.http = requests.Session()

    # -------------------------------------------------------------- plumbing
    def _call(self, method, key, token=None, path_args=None, params=None, body=None,
              headers=None, retries=0):
        url = self.base_url + self.endpoints[key].format(**(path_args or {}))
        hdrs = {"Accept": "application/json"}
        if token:
            hdrs["Authorization"] = "Bearer " + token
        hdrs.update(headers or {})
        last = None
        for _ in range(retries + 1):          # only GETs are retried (safe)
            try:
                resp = self.http.request(method, url, params=params, json=body,
                                         headers=hdrs, timeout=self.timeout)
                break
            except requests.Timeout:
                last = ApiError("TIMEOUT", "The server took too long to answer. Please try again.", 504)
            except requests.ConnectionError:
                last = ApiError("NETWORK", "Could not reach NijoMart servers. Check your network and try again.", 503)
        else:
            raise last
        try:
            data = resp.json() if resp.content else {}
        except ValueError:
            data = {}
        if resp.status_code >= 400:
            err = data.get("error", {}) if isinstance(data, dict) else {}
            raise ApiError(err.get("code", "HTTP_%d" % resp.status_code),
                           err.get("message", "Something went wrong. Please try again."),
                           resp.status_code, err.get("details"))
        return data

    def _get(self, key, **kw):
        return self._call("GET", key, retries=2, **kw)

    # ------------------------------------------------------------------ auth
    def request_otp(self, mobile):
        return self._call("POST", "otp_request", body={"mobile": mobile})

    def verify_otp(self, mobile, challenge_id, otp):
        return self._call("POST", "otp_verify", body={"mobile": mobile, "challenge_id": challenge_id, "otp": otp})

    def logout(self, token):
        return self._call("POST", "logout", token=token)

    def get_me(self, token):
        return self._get("me", token=token)

    def update_me(self, token, name):
        return self._call("PATCH", "me", token=token, body={"name": name})

    # ------------------------------------------------------------- catalogue
    def list_categories(self):
        return self._get("categories")

    def list_shops(self):
        return self._get("shops")

    def list_products(self, q="", category="", shop_id="", sort="", in_stock_only=False,
                      page=1, page_size=12):
        params = {"q": q, "category": category, "shop_id": shop_id, "sort": sort,
                  "in_stock": "1" if in_stock_only else "", "page": page, "page_size": page_size}
        return self._get("products", params={k: v for k, v in params.items() if v not in ("", None)})

    def get_product(self, product_id):
        return self._get("product", path_args={"id": product_id})

    # ----------------------------------------------------------------- zones
    def check_zone(self, lat, lng):
        return self._call("POST", "zone_check", body={"lat": lat, "lng": lng})

    # ------------------------------------------------------------- addresses
    def list_addresses(self, token):
        return self._get("addresses", token=token)

    def save_address(self, token, data, address_id=None):
        if address_id:
            return self._call("PUT", "address", token=token, path_args={"id": address_id}, body=data)
        return self._call("POST", "addresses", token=token, body=data)

    def delete_address(self, token, address_id):
        return self._call("DELETE", "address", token=token, path_args={"id": address_id})

    # ---------------------------------------------------------- quote / order
    def create_quote(self, token, items, address_id, delivery_mode="on_demand"):
        return self._call("POST", "quote", token=token, body={
            "items": items, "address_id": address_id, "delivery_mode": delivery_mode})

    def create_order(self, token, quote_id, address_id, idempotency_key):
        # Idempotency-Key makes a retry safe (blueprint section 10/11).
        return self._call("POST", "orders", token=token,
                          body={"quote_id": quote_id, "address_id": address_id},
                          headers={"Idempotency-Key": idempotency_key})

    def list_orders(self, token):
        return self._get("orders", token=token)

    def get_order(self, token, order_id):
        return self._get("order", token=token, path_args={"id": order_id})

    def get_tracking(self, token, order_id):
        return self._get("tracking", token=token, path_args={"id": order_id})

    # --------------------------------------------------------------- payment
    def start_payment(self, token, order_id, method="upi"):
        """Real backend should answer with {"payment_url": "...gateway page..."}."""
        return self._call("POST", "payment_start", token=token, path_args={"id": order_id},
                          body={"method": method})

    def get_payment_status(self, token, order_id):
        return self._get("payment_status", token=token, path_args={"id": order_id})

    # --------------------------------------------------- feedback and rewards
    def submit_feedback(self, token, order_id, rating, comment):
        return self._call("POST", "feedback", token=token, path_args={"id": order_id},
                          body={"rating": rating, "comment": comment})

    def submit_issue(self, token, order_id, category, description):
        return self._call("POST", "issues", token=token,
                          body={"order_id": order_id, "category": category, "description": description})

    def get_rewards(self, token):
        return self._get("rewards", token=token)


def create_client(config):
    """Pick the client from config. Called once when the app starts."""
    mode = config["API_MODE"]
    if mode == "real":
        return HttpApiClient(config["API_BASE_URL"], config["ENDPOINTS"], config["API_TIMEOUT_SECONDS"])
    if mode == "mock":
        return MockBackend(config)
    raise ValueError("NIJOMART_API_MODE must be 'mock' or 'real', got %r" % mode)
