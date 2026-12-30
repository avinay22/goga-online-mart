"""C5 - Browse from the catalogue API: home, listing (search + filters), product details."""
from flask import Blueprint, current_app, render_template, request

from utils import api

bp = Blueprint("products", __name__)


@bp.route("/")
def home():
    client = api()
    featured = client.list_products(in_stock_only=True, page_size=8)["items"]
    hot = client.list_products(category="hot_food", in_stock_only=True, page_size=4)["items"]
    return render_template("home.html", categories=client.list_categories(), shops=client.list_shops(),
                           featured=featured, hot_food=hot)


@bp.route("/products")
def listing():
    client = api()
    args = {"q": request.args.get("q", "").strip()[:80],
            "category": request.args.get("category", ""),
            "shop": request.args.get("shop", ""),
            "sort": request.args.get("sort", ""),
            "stock": "1" if request.args.get("stock") == "1" else ""}
    try:
        page = max(1, int(request.args.get("page", 1)))
    except ValueError:
        page = 1
    result = client.list_products(q=args["q"], category=args["category"], shop_id=args["shop"],
                                  sort=args["sort"], in_stock_only=bool(args["stock"]), page=page,
                                  page_size=current_app.config["PAGE_SIZE"])
    categories = client.list_categories()
    shops = client.list_shops()
    return render_template("products.html", result=result, args=args, categories=categories, shops=shops,
                           page_args={k: v for k, v in args.items() if v},
                           active_category=next((c for c in categories if c["id"] == args["category"]), None))


@bp.route("/products/<product_id>")
def detail(product_id):
    client = api()
    product = client.get_product(product_id)
    related = [p for p in client.list_products(category=product["category"], page_size=5)["items"]
               if p["id"] != product["id"]][:4]
    return render_template("product_details.html", product=product, related=related,
                           max_qty=current_app.config["CART_MAX_QTY_PER_ITEM"])
