"""C7 (part 1) - Order history and individual order details."""
from flask import Blueprint, render_template

from utils import api, current_token, login_required

bp = Blueprint("orders", __name__)


@bp.route("/orders")
@login_required
def history():
    return render_template("orders.html", orders=api().list_orders(current_token()))


@bp.route("/orders/<order_id>")
@login_required
def detail(order_id):
    return render_template("order_detail.html", order=api().get_order(current_token(), order_id))
