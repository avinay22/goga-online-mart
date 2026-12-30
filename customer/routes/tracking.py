"""C7 (part 2) - Tracking screen and its small JSON feed (the page refreshes itself every few seconds)."""
from flask import Blueprint, current_app, jsonify, render_template

from services.errors import ApiError
from utils import api, current_token, login_required

bp = Blueprint("tracking", __name__)


@bp.route("/orders/<order_id>/tracking")
@login_required
def page(order_id):
    token = current_token()
    order = api().get_order(token, order_id)
    return render_template("tracking.html", order=order, tracking=api().get_tracking(token, order_id))


@bp.route("/orders/<order_id>/status.json")
@login_required
def status_json(order_id):
    try:
        t = api().get_tracking(current_token(), order_id)
    except ApiError as exc:
        return jsonify(error=exc.message), (exc.status if exc.status < 600 else 500)
    flow = current_app.config["ORDER_FLOW"]
    return jsonify(
        status=t["status"],
        label=current_app.config["ORDER_STATUS_LABELS"].get(t["status"], t["status"]),
        step=flow.index(t["status"]) if t["status"] in flow else -1,
        finished=t["status"] in ("delivered", "cancelled"),
        delivery_otp=t.get("delivery_otp"),
        driver=t.get("driver"),
        driver_location=t.get("driver_location"),
    )
