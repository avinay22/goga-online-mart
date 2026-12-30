"""Login, address, checkout, payment, tracking, feedback, rewards - the whole customer journey."""
import re

from helpers import MOBILE, OTP, OUT_OF_ZONE, add, address_form


def test_login_validation_wrong_otp_and_logout(client):
    assert b"valid 10-digit" in client.post("/login", data={"mobile": "12345"}).data
    client.post("/login", data={"mobile": MOBILE})
    assert b"Enter the 6-digit" in client.post("/login/verify", data={"otp": "12"}).data
    assert b"Wrong OTP" in client.post("/login/verify", data={"otp": "000000"}).data
    assert client.post("/login/verify", data={"otp": OTP}).status_code == 302
    assert client.get("/profile").status_code == 200
    client.post("/logout")
    assert client.get("/profile").status_code == 302


def test_protected_pages_redirect_to_login(client):
    for url in ("/checkout", "/orders", "/addresses", "/rewards", "/profile"):
        r = client.get(url)
        assert r.status_code == 302 and "/login" in r.headers["Location"]


def test_address_zone_validation_and_edit(logged_in):
    r = logged_in.post("/addresses/new", data=address_form(**OUT_OF_ZONE))
    assert r.status_code == 200 and b"outside our delivery area" in r.data
    assert b"pin your location" in logged_in.post("/addresses/new", data=address_form(lat="", lng="")).data
    assert logged_in.post("/addresses/new", data=address_form()).status_code == 302
    page = logged_in.get("/addresses").data
    aid = re.search(rb"/addresses/(a_\w+)/edit", page).group(1).decode()
    assert logged_in.post("/addresses/%s/edit" % aid, data=address_form(line1="New house 99")).status_code == 302
    assert b"New house 99" in logged_in.get("/addresses").data
    assert logged_in.get("/addresses/check-zone?lat=27.419&lng=94.332").get_json()["serviceable"] is True
    assert logged_in.get("/addresses/check-zone?lat=26.1&lng=91.7").get_json()["serviceable"] is False


def checkout_form(client):
    html = client.get("/checkout").data.decode()
    return {n: re.search(r'name="%s" value="([^"]+)"' % n, html).group(1)
            for n in ("quote_id", "address_id", "idempotency_key")}, html


def test_full_order_flow(with_address, backend):
    c = with_address
    add(c, "p-016", 2)                                   # 2 x Rs 55 = Rs 110, one shop
    form, html = checkout_form(c)
    for label in ("Product subtotal", "Platform fee", "Delivery fee", "GST", "Total payable"):
        assert label in html
    q = backend.quotes[form["quote_id"]]
    assert q["subtotal_paise"] == 11000 and q["platform_fee_paise"] == 900          # min Rs 9
    assert q["total_paise"] == sum(q[k] for k in ("subtotal_paise", "platform_fee_paise", "delivery_fee_paise", "gst_paise"))
    r = c.post("/checkout/place", data=form)
    oid = r.headers["Location"].rsplit("/", 1)[1]
    assert c.post("/checkout/place", data=form).headers["Location"].endswith(oid)   # retry-safe (same key)
    with c.session_transaction() as s:
        assert not s.get("cart")
    r = c.post("/payment/%s/pay" % oid, data={"method": "upi", "result": "failure"}, follow_redirects=True)
    assert b"Payment failed" in r.data
    r = c.post("/payment/%s/pay" % oid, data={"method": "upi", "result": "success"}, follow_redirects=True)
    assert b"Order placed!" in r.data
    # time travel: tracking moves forward, delivered after 4 steps
    t0 = backend.clock()
    backend.clock = lambda: t0 + 35
    assert c.get("/orders/%s/status.json" % oid).get_json()["status"] == "on_the_way"
    assert c.get("/orders/%s/status.json" % oid).get_json()["delivery_otp"]
    backend.clock = lambda: t0 + 45
    assert c.get("/orders/%s/status.json" % oid).get_json()["finished"] is True
    assert b"Delivered" in c.get("/orders/%s" % oid).data
    assert b"Delivered" in c.get("/orders/%s/tracking" % oid).data
    assert c.post("/orders/%s/feedback" % oid, data={"rating": "5", "comment": "Great"}).status_code == 302
    assert b"star rating" in c.post("/orders/%s/feedback" % oid, data={"rating": ""}).data
    assert c.post("/orders/%s/report" % oid, data={"category": "item_missing", "description": "One pen missing"}).status_code == 302
    assert b"at least 10" in c.post("/orders/%s/report" % oid, data={"category": "other", "description": "x"}).data
    assert b"MOCK" in c.get("/rewards").data and b"Order NM100001 delivered" in c.get("/rewards").data


def test_unpaid_order_cancels_and_quote_expires(with_address, backend):
    c = with_address
    add(c, "p-016")
    form, _ = checkout_form(c)
    oid = c.post("/checkout/place", data=form).headers["Location"].rsplit("/", 1)[1]
    backend.clock = lambda t0=backend.clock(): t0 + 601
    assert b"cancelled" in c.get("/payment/%s" % oid).data
    add(c, "p-016")
    form, _ = checkout_form(c)
    backend.clock = lambda t0=backend.clock(): t0 + 700
    assert b"expired" in c.post("/checkout/place", data=dict(form, idempotency_key="new-key"), follow_redirects=True).data


def test_hot_food_checkout_single_shop(with_address):
    add(with_address, "p-011"); add(with_address, "p-012")
    html = with_address.get("/checkout").data
    assert b"On-demand" in html and b"Total payable" in html


def test_every_page_renders_and_static_files_exist(with_address, app):
    import os
    add(with_address, "p-016")
    urls = ["/", "/products", "/products?sort=price_asc&stock=1&page=2", "/products/p-001", "/cart", "/checkout",
            "/orders", "/addresses", "/addresses/new", "/profile", "/feedback", "/rewards", "/login"]
    for u in urls:
        r = with_address.get(u, follow_redirects=True)
        assert r.status_code == 200, u
        for ref in re.findall(rb'(?:src|href)="/static/([^"]+)"', r.data):
            assert os.path.exists(os.path.join(app.static_folder, ref.decode())), (u, ref)
    assert with_address.get("/products/nope").status_code == 404


def test_csrf_blocks_forms_without_token():
    from app import create_app
    app = create_app({"TESTING": True, "CSRF_ENABLED": True, "SECRET_KEY": "k"})
    assert app.test_client().post("/cart/add", data={"product_id": "p-001"}).status_code == 400
