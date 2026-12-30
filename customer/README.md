# NijoMart – Customer app (Bishnu's module, tasks C1–C9)

Flask + HTML + CSS app for customers: browse, cart, OTP login, checkout with fee breakdown,
mock payment, order history, live tracking, address with map pin, feedback, issue reports, rewards.
It runs fully on a **built-in mock backend**, and talks to Anish's real API when you switch one setting.

## 1. Install
```bash
python -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt
```
## 2. Configure
```bash
cp .env.example .env              # Windows: copy .env.example .env
python -c "import secrets; print(secrets.token_hex(32))"   # paste the result as SECRET_KEY in .env
```
Tip for testing: set `MOCK_FIXED_OTP=123456` in `.env` so the OTP is always known.

## 3. Start and open
```bash
python app.py
```
Open **http://127.0.0.1:5000**

## 4. Test login (C3)
Click *Log in*, enter any valid 10-digit number starting 6–9 (e.g. `9876543210`), then enter the OTP.
No SMS is sent: the OTP appears in a yellow box on the next screen and in the terminal.

## 5. Test the cart (C2)
* Add items from different shops (e.g. Ruled Notebook + Basmati Rice) – allowed.
* Add **Veg Thali** (hot food) while other shops' items are in the cart – blocked with a message.
* With a hot-food item in the cart, adding a product from another shop – blocked.
* Two different hot-food shops (Dhansiri Kitchen vs Maa Tara Fast Food) – blocked; same shop – allowed.

## 6. Test checkout, payment and tracking (C4, C6, C7, C8)
1. Cart → *Go to checkout* → *Add delivery address*. Tap the map inside the mock zone (around 27.42, 94.33), or use
   "Enter coordinates manually" (27.419 / 94.332). A pin far outside (e.g. Guwahati) is rejected.
2. Checkout shows Product subtotal, Platform fee, Delivery fee, GST and Total (from the quote; valid 10 minutes).
3. *Place order* → payment page. **It is a clearly labelled MOCK – no money moves.** Try "Simulate failed payment", then success.
4. *Track my order*: the mock order advances every `MOCK_STEP_SECONDS` (default 15 s) and shows a delivery OTP and moving driver pin.
5. When delivered: rate the order, report an issue, see **Rewards** (mock values).

## 7. Run the automated tests
```bash
python -m pytest
```
Covers fee maths (blueprint example ₹300 → ₹334.22), cart/hot-food rules, OTP login, addresses and zones,
the full order journey, retry-safe order creation, quote/payment expiry, CSRF, every page, and that every CSS/JS/image reference exists.

## 8. Switch from mock to the real API
In `.env`:
```
NIJOMART_API_MODE=real
NIJOMART_API_BASE_URL=https://<anish's api>/v1
```
Then compare **`config.py` → `DEFAULT_ENDPOINTS`** with Anish's OpenAPI file (B11) and fix any path
(or override with `NIJOMART_ENDPOINT_<NAME>` in `.env`). If response JSON differs from the mock's, adapt it **only** in
`services/api_client.py` (`HttpApiClient`). Routes and templates stay untouched.
Full checklist of assumptions: `docs/INTEGRATION_NOTES.md`.

## Where things live (files you will edit)
| What | File |
|---|---|
| All settings, endpoint paths, mock fee/zone placeholders | `config.py` |
| Talk to backend (real client + factory) | `services/api_client.py` |
| Pretend backend | `services/mock_backend.py`, `services/mock_data.py` |
| Cart rules (hot food) | `services/cart_service.py` |
| Input validation | `services/validators.py` |
| Screens | `templates/*.html`, `static/css/style.css` |
| URLs / page logic | `routes/*.py` |

Why this structure differs slightly from the brief: added `cart_service.py` (rules in one testable place),
`mock_backend.py` + `api_client.py` (identical method names so switching is one setting), `validators.py`,
`utils.py`, and routes `feedback.py` / `rewards.py` for C9.

## Rules followed
No database tables or migrations (everything is in memory in mock mode). No secrets in code. Shared header/cart/store
files of other modules are not touched. Screens never calculate fees in real mode – they display the quote.
Leaflet (map library) is bundled in `static/vendor/leaflet` (BSD licence); map **tiles** need internet.
