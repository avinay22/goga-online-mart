"""C8 - Address management with a map pin and delivery-zone check."""
from flask import Blueprint, current_app, flash, jsonify, redirect, render_template, request, url_for

from services.errors import ApiError
from services.validators import clean_address
from utils import api, current_token, login_required, safe_next

bp = Blueprint("address", __name__)


def _map_config():
    c = current_app.config
    return {"lat": c["MAP_DEFAULT_LAT"], "lng": c["MAP_DEFAULT_LNG"], "zoom": c["MAP_DEFAULT_ZOOM"],
            "tiles": c["MAP_TILE_URL"], "attribution": c["MAP_ATTRIBUTION"]}


@bp.route("/addresses")
@login_required
def listing():
    return render_template("address.html", addresses=api().list_addresses(current_token()))


@bp.route("/addresses/check-zone")
def check_zone():
    """Tiny JSON endpoint used by the map: 'is this pin inside a delivery zone?'"""
    try:
        lat, lng = float(request.args.get("lat", "")), float(request.args.get("lng", ""))
    except ValueError:
        return jsonify(serviceable=False, message="Invalid location."), 400
    try:
        return jsonify(api().check_zone(lat, lng))
    except ApiError as exc:
        return jsonify(serviceable=False, message=exc.message), 502


def _save(form_values, address_id=None):
    data, errors = clean_address(form_values)
    if not errors:
        try:
            api().save_address(current_token(), data, address_id)
            return data, errors, True
        except ApiError as exc:
            if exc.status == 401:
                raise
            errors["location" if exc.code == "ADDRESS_OUT_OF_ZONE" else "form"] = exc.message
    return data, errors, False


@bp.route("/addresses/new", methods=["GET", "POST"])
@login_required
def new():
    nxt = request.values.get("next", "")
    values, errors = {}, {}
    if request.method == "POST":
        values, errors, ok = _save(request.form)
        if ok:
            flash("Address saved.", "success")
            return redirect(safe_next(nxt, "address.listing"))
        values = request.form
    return render_template("address_form.html", mode="new", values=values, errors=errors, next=nxt,
                           map=_map_config(), address_id=None)


@bp.route("/addresses/<address_id>/edit", methods=["GET", "POST"])
@login_required
def edit(address_id):
    nxt = request.values.get("next", "")
    existing = next((a for a in api().list_addresses(current_token()) if a["id"] == address_id), None)
    if not existing:
        raise ApiError("ADDRESS_NOT_FOUND", "We could not find that address.", 404)
    values, errors = existing, {}
    if request.method == "POST":
        values, errors, ok = _save(request.form, address_id)
        if ok:
            flash("Address updated.", "success")
            return redirect(safe_next(nxt, "address.listing"))
        values = request.form
    return render_template("address_form.html", mode="edit", values=values, errors=errors, next=nxt,
                           map=_map_config(), address_id=address_id)


@bp.post("/addresses/<address_id>/delete")
@login_required
def delete(address_id):
    try:
        api().delete_address(current_token(), address_id)
        flash("Address deleted.", "info")
    except ApiError as exc:
        flash(exc.message, "error")
    return redirect(url_for("address.listing"))


@bp.post("/addresses/<address_id>/default")
@login_required
def make_default(address_id):
    existing = next((a for a in api().list_addresses(current_token()) if a["id"] == address_id), None)
    if not existing:
        flash("We could not find that address.", "error")
    else:
        data = {k: existing[k] for k in ("label", "name", "phone", "line1", "landmark", "locality",
                                         "pincode", "lat", "lng")}
        data["is_default"] = True
        try:
            api().save_address(current_token(), data, address_id)
            flash("Default address changed.", "success")
        except ApiError as exc:
            flash(exc.message, "error")
    return redirect(url_for("address.listing"))
