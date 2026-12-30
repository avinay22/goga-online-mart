"""C9 - Rewards screen. Shows ONLY what the backend returns (rules come from B12)."""
from flask import Blueprint, render_template

from utils import api, current_token, login_required

bp = Blueprint("rewards", __name__)


@bp.route("/rewards")
@login_required
def view():
    return render_template("rewards.html", rewards=api().get_rewards(current_token()))
