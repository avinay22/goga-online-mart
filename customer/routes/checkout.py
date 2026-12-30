"""
C4  Cart -> quote -> fee breakdown      (checkout page)
C6  Place order and pay                 (payment page, confirmation)

The fee numbers shown here ALWAYS come from the quote API (mock or real).
This file never adds up fees itself - that is the backend's job.
"""
import uuid
from urllib.parse import urlparse

from flask import Blueprint, flash, redirect, render_template, request, session, url_for

from services import cart_service
from services.errors import ApiError
from utils import api, current_token, login_required

bp = Blueprint("checkout", __name__)
PAYMENT_METHODS = [("upi", "UPI", "Pay with any UPI app"), ("card", "Debit / Credit card", "Visa, Mastercard, RuPay"),
                   ("netbanking", "Net banking", "Pay from your bank account")]


@bp.route("/checkout")
@login_required
def checkout():
    client, token = api(), current_token()
    cart = cart_service.load(client, session)
    if not cart["lines"]:
        flash("Your cart is empty. Add something first.", "info")
        return redirect(url_for("cart.view"))
    if cart["has_problem"]:
        flash("Please fix the items marked in your cart before checkout.", "error")
        return redirect(url_for("cart.view"))
    addresses = client.list_addresses(token)
    wanted = request.args.get("address")
    selected = (next((a for a in addresses if a["id"] == wanted), None)
                or next((a for a in addresses if a.get("is_default")), None)
                or (addresses[0] if addresses else None))
    quote, quote_error = None, None
    if selected:
        try:
            quote = client.create_quote(
                token, [{"product_id": l["product"]["id"], "qty": l["qty"]} for l in cart["lines"]],
                selected["id"])
        except ApiError as exc:
            if exc.status == 401:
                raise
            quote_error = exc
    return render_template("checkout.html", cart=cart, addresses=addresses, selected=selected, quote=quote,
                           quote_error=quote_error, idempotency_key=uuid.uuid4().hex)


@bp.post("/checkout/place")
@login_required
def place_order():
    try:
        order = api().create_order(current_token(), request.form.get("quote_id", ""),
                                   request.form.get("address_id", ""), request.form.get("idempotency_key", ""))
    except ApiError as exc:
        if exc.status == 401:
            raise
        flash(exc.message, "error")
        return redirect(url_for("checkout.checkout", address=request.form.get("address_id", "")))
    cart_service.clear(session)       # the order exists now; payment can be retried from the order
    return redirect(url_for("checkout.payment", order_id=order["id"]))


@bp.route("/payment/<order_id>")
@login_required
def payment(order_id):
    order = api().get_order(current_token(), order_id)
    if order["payment_status"] == "paid":
        return redirect(url_for("checkout.confirmation", order_id=order_id))
    return render_template("payment.html", order=order, methods=PAYMENT_METHODS)


@bp.post("/payment/<order_id>/pay")
@login_required
def pay(order_id):
    client, token = api(), current_token()
    method = request.form.get("method", "upi")
    if method not in [m[0] for m in PAYMENT_METHODS]:
        method = "upi"
    try:
        started = client.start_payment(token, order_id, method)
        if client.is_mock:
            # MOCK payment: the buttons on the page decide the result. No real money.
            outcome = request.form.get("result")
            if outcome not in ("success", "failure"):
                flash("Please choose how the mock payment should end.", "error")
                return redirect(url_for("checkout.payment", order_id=order_id))
            status = client.mock_complete_payment(token, order_id, outcome == "success")["payment_status"]
            if status == "paid":
                return redirect(url_for("checkout.confirmation", order_id=order_id))
            flash("Payment failed (simulated). No money was taken. You can try again.", "error")
            return redirect(url_for("checkout.payment", order_id=order_id))
        url = (started or {}).get("payment_url", "")
        if urlparse(url).scheme in ("https", "http") and urlparse(url).netloc:
            return redirect(url)                       # hosted gateway page (real mode)
        flash("The payment page could not be opened. Please try again.", "error")
    except ApiError as exc:
        if exc.status == 401:
            raise
        flash(exc.message, "error")
    return redirect(url_for("checkout.payment", order_id=order_id))


@bp.route("/payment/<order_id>/return")
@login_required
def payment_return(order_id):
    """The real gateway sends the customer back here. We ask the backend for the truth."""
    status = api().get_payment_status(current_token(), order_id)["payment_status"]
    if status == "paid":
        return redirect(url_for("checkout.confirmation", order_id=order_id))
    flash("Payment failed. You can try again." if status == "failed"
          else "We are still confirming your payment. Please check again in a moment.",
          "error" if status == "failed" else "info")
    return redirect(url_for("checkout.payment", order_id=order_id))


@bp.route("/order/<order_id>/confirmation")
@login_required
def confirmation(order_id):
    order = api().get_order(current_token(), order_id)
    if order["payment_status"] != "paid":
        return redirect(url_for("checkout.payment", order_id=order_id))
    return render_template("order_confirmation.html", order=order)
