"""C9 - Feedback and 'Report an issue'. Issue types are ASSUMED (see docs/INTEGRATION_NOTES.md)."""
from flask import Blueprint, flash, redirect, render_template, request, url_for

from services.errors import ApiError
from services.validators import clean_rating, clean_text
from utils import api, current_token, login_required

bp = Blueprint("feedback", __name__)
ISSUE_CATEGORIES = [("driver_not_arrived", "The driver did not arrive"), ("item_missing", "An item is missing"),
                    ("wrong_item", "I received a wrong item"), ("damaged", "An item is damaged"),
                    ("payment", "Payment problem"), ("other", "Something else")]


@bp.route("/feedback")
@login_required
def index():
    orders = api().list_orders(current_token())
    return render_template("feedback.html", order=None, orders=orders, errors={}, values={})


@bp.route("/orders/<order_id>/feedback", methods=["GET", "POST"])
@login_required
def give(order_id):
    token = current_token()
    order = api().get_order(token, order_id)
    errors, values = {}, request.form
    if request.method == "POST":
        rating, errors["rating"] = clean_rating(request.form.get("rating"))
        comment, errors["comment"] = clean_text(request.form.get("comment"), 0, 500, "Comment")
        errors = {k: v for k, v in errors.items() if v}
        if not errors:
            try:
                api().submit_feedback(token, order_id, rating, comment)
                flash("Thank you for your feedback!", "success")
                return redirect(url_for("orders.detail", order_id=order_id))
            except ApiError as exc:
                if exc.status == 401:
                    raise
                errors["form"] = exc.message
    return render_template("feedback.html", order=order, orders=None, errors=errors, values=values)


@bp.route("/orders/<order_id>/report", methods=["GET", "POST"])
@login_required
def report(order_id):
    token = current_token()
    order = api().get_order(token, order_id)
    errors, values = {}, request.form
    if request.method == "POST":
        category = request.form.get("category", "")
        if category not in dict(ISSUE_CATEGORIES):
            errors["category"] = "Please choose what went wrong."
        description, err = clean_text(request.form.get("description"), 10, 1000, "Description")
        if err:
            errors["description"] = err
        if not errors:
            try:
                result = api().submit_issue(token, order_id, category, description)
                flash("Your report was sent. Reference: %s." % result.get("reference", "-"), "success")
                return redirect(url_for("orders.detail", order_id=order_id))
            except ApiError as exc:
                if exc.status == 401:
                    raise
                errors["form"] = exc.message
    return render_template("report_issue.html", order=order, categories=ISSUE_CATEGORIES, errors=errors,
                           values=values)
