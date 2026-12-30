"""Small helpers shared by all routes."""
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps
from urllib.parse import urlparse

from flask import current_app, flash, redirect, request, session, url_for


def api():
    """The backend client (mock or real) chosen in config."""
    return current_app.extensions["nijomart_api"]


def current_token():
    return session.get("token")


def current_user():
    return session.get("user")


def safe_next(target, fallback="products.home"):
    """Only allow redirects to paths on THIS site (stops open-redirect tricks)."""
    if target and target.startswith("/") and not target.startswith("//") and not urlparse(target).netloc:
        return target
    return url_for(fallback)


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        if not current_token():
            flash("Please log in to continue.", "info")
            return redirect(url_for("auth.login", next=request.full_path.rstrip("?")))
        return view(*args, **kwargs)
    return wrapper


def csrf_token():
    if "_csrf" not in session:
        session["_csrf"] = secrets.token_hex(16)
    return session["_csrf"]


def rupees(paise):
    """12345 -> '₹123.45' (Indian digit grouping). Money is whole paise."""
    if paise is None:
        return "-"
    paise = int(paise)
    sign = "-" if paise < 0 else ""
    whole, frac = divmod(abs(paise), 100)
    s = str(whole)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups + [tail])
    return "%s₹%s.%02d" % (sign, s, frac)


def pretty_time(iso):
    """'2026-12-13T10:05:00Z' -> '13 Dec 2026, 3:35 PM' (shown in India time)."""
    try:
        dt = datetime.strptime(iso, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return iso or ""
    return (dt + timedelta(hours=5, minutes=30)).strftime("%d %b %Y, %I:%M %p").lstrip("0")
