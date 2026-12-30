# Integration notes – things ASSUMED because the OpenAPI file (B11) was not available

Source of truth used: NijoMart Project Blueprint (saved page). Please confirm each item with Anish / Avinay.

## Rules taken from the blueprint (kept)
- Money = whole paise (integers). Backend alone prices; screens only display the quote.
- Platform fee = higher of ₹9 or 1% of basket, capped ₹40. GST 18% on platform + delivery fee. Worked example ₹300 → ₹334.22 (tested).
- Hot food: one shop only, on-demand only. Quote valid 10 min. Unpaid order cancels after ~10 min.
- Order creation is retry-safe with an idempotency key (`Idempotency-Key` header).
- OTP login; real SMS is later (mock now). No real payment faked – mock page is clearly labelled.

## Questions for Anish (backend)
1. Real paths and JSON shapes for every key in `config.py → DEFAULT_ENDPOINTS` (auth, catalogue, zones, addresses, quote, orders, payment, tracking, feedback, issues, rewards).
2. Standard error shape (assumed `{"error": {"code","message"}}`) and status codes (401 = logged out).
3. Auth: assumed `{challenge_id}` on OTP request and `{access_token, user}` on verify; Bearer token.
4. Product fields assumed: `id, shop_id, shop_name, category, name, unit, description, mrp_paise, price_paise, stock_qty, in_stock, is_hot_food, image`.
5. Quote: assumed `quote_id, items[], subtotal/platform_fee/delivery_fee/gst/total _paise, expires_at, expires_in_seconds, distance_km`.
6. Order statuses assumed: `pending_payment, placed, accepted, ready, on_the_way, delivered, cancelled` (config `ORDER_FLOW`).
7. Payment: real mode expects `POST payment_start` to return `{"payment_url": "..."}` and the gateway to return to `/payment/<id>/return`.
8. Tracking (B13): assumed `driver`, `driver_location {lat,lng}`, `delivery_otp`, `timeline[]`.
9. Is there a batch product lookup? The cart currently fetches each product by id.
10. Rewards (B12): blueprint describes free-delivery counters; screen shows `points_balance` (optional), `free_delivery{orders_counted, orders_needed, free_deliveries_available}` and `history[]` – confirm.

## Questions for Avinay
- Delivery zone polygons / town-core flag (O1). Mock zones are placeholders around Gogamukh.
- Window delivery slots (O2) – not offered yet; only on-demand.
- Catalogue: how hot food is flagged, image URLs, categories.

## Open blueprint items that affect this module
O4 maps account (OpenStreetMap tiles are a dev placeholder), O6 payment gateway, O7 GST rounding (mock rounds half-up),
O10 terms/privacy text, O12 support/issue handling, English-only vs Assamese UI.

## Not built (outside C1–C9 or undecided)
Order cancellation/refunds, email login, real SMS, Assamese language, window-delivery slot picker.

## Placeholders to replace (all marked MOCK)
Fee table, zone polygons, shop coordinates, reward numbers, OTP display, mock payment buttons, sample products/images.
