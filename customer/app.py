"""
NijoMart - Customer app (Bishnu's module, tasks C1-C9).

Run:  python app.py        (then open http://127.0.0.1:5000)
Framework: Flask (default chosen because no framework existed in the repo yet).
"""
import hmac
import logging

from flask import Flask, abort, flash, redirect, render_template, request, session, url_for

import utils
from config import Config
from services import cart_service
from services.api_client import create_client
from services.errors import ApiError


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)
    if app.config.get("SECRET_KEY_IS_FALLBACK") and not app.testing:
        logging.getLogger("nijomart").warning(
            "SECRET_KEY is not set - using a random key for this run. Set it in .env.")

    app.extensions["nijomart_api"] = create_client(app.config)

    # ----- blueprints (one per area of the customer app) --------------------
    from routes import (address, auth, cart, checkout, feedback, orders, products,
                        profile, rewards, tracking)
    for module in (auth, products, cart, checkout, orders, tracking, address, profile, feedback, rewards):
        app.register_blueprint(module.bp)

    # ----- template helpers ---------------------------------------------------
    app.jinja_env.filters["rupees"] = utils.rupees
    app.jinja_env.filters["pretty_time"] = utils.pretty_time
    app.jinja_env.globals["csrf_token"] = utils.csrf_token

    @app.context_processor
    def inject_globals():
        return {
            "app_name": app.config["APP_NAME"],
            "service_area": app.config["SERVICE_AREA_NAME"],
            "is_mock": app.config["API_MODE"] == "mock",
            "current_user": utils.current_user(),
            "cart_count": cart_service.count(session),
            "status_labels": app.config["ORDER_STATUS_LABELS"],
            "order_flow": app.config["ORDER_FLOW"],
        }

    # ----- CSRF: every form POST must carry the secret token ----------------
    @app.before_request
    def csrf_protect():
        if app.config["CSRF_ENABLED"] and request.method in ("POST", "PUT", "PATCH", "DELETE"):
            sent = request.form.get("csrf_token") or request.headers.get("X-CSRF-Token") or ""
            expected = session.get("_csrf", "")
            if not expected or not hmac.compare_digest(sent, expected):   # no token = rejected
                abort(400)

    # ----- errors -------------------------------------------------------------
    @app.errorhandler(ApiError)
    def handle_api_error(exc):
        if exc.status == 401:
            session.pop("token", None)
            session.pop("user", None)
            flash("Your session ended. Please log in again.", "info")
            return redirect(url_for("auth.login", next=request.path))
        status = exc.status if exc.status in (400, 403, 404, 409, 422, 429, 503, 504) else 502
        return render_template("error.html", title="Something went wrong", message=exc.message), status

    @app.errorhandler(400)
    def bad_request(_):
        return render_template("error.html", title="Request not accepted",
                               message="Your page expired or the request was not valid. "
                                       "Please go back, refresh the page and try again."), 400

    @app.errorhandler(404)
    def not_found(_):
        return render_template("error.html", title="Page not found",
                               message="We could not find the page you were looking for."), 404

    @app.errorhandler(500)
    def server_error(_):
        return render_template("error.html", title="Something went wrong",
                               message="An unexpected error happened. Please try again."), 500

    return app


if __name__ == "__main__":
    import os
    application = create_app()
    application.run(host=os.getenv("HOST", "127.0.0.1"), port=int(os.getenv("PORT", "5000")),
                    debug=os.getenv("FLASK_DEBUG", "1") == "1")
