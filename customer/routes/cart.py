"""C2 - Cart. Many shops allowed; hot food from ONE shop only (rules in services/cart_service.py)."""
from flask import Blueprint, current_app, flash, redirect, render_template, request, session, url_for

from services import cart_service
from services.errors import ApiError
from utils import api, safe_next

bp = Blueprint("cart", __name__)


def _back(default_endpoint="cart.view"):
    return redirect(safe_next(request.form.get("next"), default_endpoint))


def _qty(raw, default=1):
    try:
        return max(0, min(int(raw), 999))
    except (TypeError, ValueError):
        return default


@bp.route("/cart")
def view():
    cart = cart_service.load(api(), session)
    if cart["removed_count"]:
        flash("Some items are no longer sold and were removed from your cart.", "info")
    return render_template("cart.html", cart=cart, max_qty=current_app.config["CART_MAX_QTY_PER_ITEM"])


def _set_quantity(product_id, new_qty):
    """Apply the cart rules, then save. Returns (ok, message)."""
    client = api()
    product = client.get_product(product_id)
    ids = cart_service.get_ids(session)
    if new_qty <= 0:
        ids.pop(product_id, None)
        cart_service.save_ids(session, ids)
        return True, "Removed %s from your cart." % product["name"]
    others = cart_service.load(client, session)
    existing = [l["product"] for l in others["lines"] if l["product"]["id"] != product_id]
    error = cart_service.validate_add(existing, product, new_qty, current_app.config["CART_MAX_QTY_PER_ITEM"])
    if error:
        return False, error
    ids[product_id] = new_qty
    cart_service.save_ids(session, ids)
    return True, "%s: quantity %d in your cart." % (product["name"], new_qty)


@bp.post("/cart/add")
def add():
    product_id = request.form.get("product_id", "")
    try:
        current = cart_service.get_ids(session).get(product_id, 0)
        ok, message = _set_quantity(product_id, current + _qty(request.form.get("qty")))
    except ApiError as exc:
        ok, message = False, exc.message
    flash(message, "success" if ok else "error")
    return _back("products.listing")


@bp.post("/cart/update")
def update():
    try:
        ok, message = _set_quantity(request.form.get("product_id", ""), _qty(request.form.get("qty"), 1))
    except ApiError as exc:
        ok, message = False, exc.message
    flash(message, "success" if ok else "error")
    return redirect(url_for("cart.view"))


@bp.post("/cart/remove")
def remove():
    try:
        _, message = _set_quantity(request.form.get("product_id", ""), 0)
        flash(message, "info")
    except ApiError as exc:
        flash(exc.message, "error")
    return redirect(url_for("cart.view"))


@bp.post("/cart/clear")
def clear():
    cart_service.clear(session)
    flash("Your cart is now empty.", "info")
    return redirect(url_for("cart.view"))
