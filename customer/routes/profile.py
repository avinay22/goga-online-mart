"""Customer profile (part of C1)."""
from flask import Blueprint, flash, redirect, render_template, request, session, url_for

from services.errors import ApiError
from services.validators import clean_name
from utils import api, current_token, login_required

bp = Blueprint("profile", __name__)


@bp.route("/profile", methods=["GET", "POST"])
@login_required
def view():
    client, token = api(), current_token()
    error = None
    if request.method == "POST":
        name, error = clean_name(request.form.get("name"), required=True)
        if not error:
            try:
                user = client.update_me(token, name)
                session["user"] = {**session.get("user", {}), "name": user.get("name", name)}
                flash("Profile updated.", "success")
                return redirect(url_for("profile.view"))
            except ApiError as exc:
                if exc.status == 401:
                    raise
                error = exc.message
    user = client.get_me(token)
    return render_template("profile.html", user=user, error=error,
                           addresses=client.list_addresses(token), order_count=len(client.list_orders(token)))
