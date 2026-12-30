"""C3 - Customer login with OTP (mock SMS until real SMS, blueprint O3)."""
from flask import Blueprint, flash, redirect, render_template, request, session, url_for

from services.errors import ApiError
from services.validators import clean_mobile, clean_otp
from utils import api, current_token, safe_next

bp = Blueprint("auth", __name__)


def _mask(mobile):
    return mobile[:2] + "••••••" + mobile[-2:]


def _start_challenge(mobile, nxt):
    result = api().request_otp(mobile)
    session["otp"] = {"mobile": mobile, "challenge_id": result["challenge_id"],
                      "resend_after": result.get("resend_after", 30), "next": nxt,
                      "dev_otp": result.get("dev_otp")}     # dev_otp exists only in mock mode


@bp.route("/login", methods=["GET", "POST"])
def login():
    nxt = request.values.get("next", "")
    if current_token():
        return redirect(safe_next(nxt))
    error, mobile = None, ""
    if request.method == "POST":
        mobile, error = clean_mobile(request.form.get("mobile"))
        if not error:
            try:
                _start_challenge(mobile, nxt)
                return redirect(url_for("auth.verify"))
            except ApiError as exc:
                error = exc.message
    return render_template("login.html", error=error, mobile=mobile, next=nxt)


@bp.route("/login/verify", methods=["GET", "POST"])
def verify():
    pending = session.get("otp")
    if not pending:
        return redirect(url_for("auth.login"))
    error = None
    if request.method == "POST":
        otp, error = clean_otp(request.form.get("otp"))
        if not error:
            try:
                result = api().verify_otp(pending["mobile"], pending["challenge_id"], otp)
            except ApiError as exc:
                error = exc.message
            else:
                user = result.get("user", {})
                session.pop("otp", None)
                session["token"] = result["access_token"]
                session["user"] = {"id": user.get("id"), "mobile": user.get("mobile", pending["mobile"]),
                                   "name": user.get("name", "")}
                session.permanent = True
                flash("You are logged in. Welcome to NijoMart!", "success")
                return redirect(safe_next(pending.get("next")))
    return render_template("otp.html", masked=_mask(pending["mobile"]), error=error,
                           dev_otp=pending.get("dev_otp"), resend_after=pending.get("resend_after", 30))


@bp.post("/login/resend")
def resend():
    pending = session.get("otp")
    if not pending:
        return redirect(url_for("auth.login"))
    try:
        _start_challenge(pending["mobile"], pending.get("next", ""))
        flash("A new OTP has been sent.", "success")
    except ApiError as exc:
        flash(exc.message, "error")
    return redirect(url_for("auth.verify"))


@bp.post("/logout")
def logout():
    token = current_token()
    if token:
        try:
            api().logout(token)
        except ApiError:
            pass                                    # logging out locally is what matters
    session.pop("token", None)
    session.pop("user", None)
    session.pop("otp", None)
    flash("You have been logged out.", "info")
    return redirect(url_for("products.home"))
