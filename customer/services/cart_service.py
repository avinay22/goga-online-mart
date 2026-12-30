"""
Shopping cart rules (task C2) - the cart lives in the browser session.

Blueprint rule (locked):
  * Items from MANY shops are allowed in one cart.
  * HOT FOOD: one shop only (and on-demand delivery only).

So: if the cart contains hot food, EVERY item must come from that one shop.
The cart stores only {product_id: quantity}. Prices are always read fresh from
the catalogue, so a phone can never "set" a price.
"""
from .errors import ApiError


def validate_add(existing_products, new_product, wanted_qty, max_qty):
    """Return an error message (str) if the product cannot be added, else None.

    existing_products: product dicts already in the cart.
    """
    if not new_product.get("in_stock", True):
        return "%s is out of stock right now." % new_product["name"]
    if wanted_qty > new_product.get("stock_qty", wanted_qty):
        return "Only %d of %s available." % (new_product["stock_qty"], new_product["name"])
    if wanted_qty > max_qty:
        return "You can order at most %d of one item." % max_qty

    others = [p for p in existing_products if p["id"] != new_product["id"]]
    cart_has_hot = any(p["is_hot_food"] for p in others) or new_product["is_hot_food"]
    if cart_has_hot:
        shops = {p["shop_id"] for p in others} | {new_product["shop_id"]}
        if len(shops) > 1:
            hot_shop = next((p["shop_name"] for p in others if p["is_hot_food"]), None)
            if new_product["is_hot_food"] and not hot_shop:
                return ("Hot food must be ordered from one shop only. Your cart already has items from "
                        "another shop - please place that order or clear the cart first.")
            if new_product["is_hot_food"]:
                return ("Hot food must be ordered from one shop only. Your cart has hot food from %s. "
                        "Finish that order or clear the cart first." % hot_shop)
            return ("Your cart has hot food from %s, which must be ordered from one shop only. "
                    "Finish that order or clear the cart first." % hot_shop)
    return None


def get_ids(session):
    cart = session.get("cart") or {}
    return {str(k): int(v) for k, v in cart.items() if int(v) > 0}


def count(session):
    return sum(get_ids(session).values())


def save_ids(session, ids):
    session["cart"] = {k: v for k, v in ids.items() if v > 0}


def clear(session):
    session.pop("cart", None)


def load(client, session):
    """Read the cart with fresh product data. Returns a plain dict for templates."""
    ids = get_ids(session)
    lines, removed = [], []
    for pid, qty in ids.items():
        try:
            product = client.get_product(pid)
        except ApiError as exc:
            if exc.status == 404:
                removed.append(pid)
                continue
            raise
        problem = None
        if not product["in_stock"]:
            problem = "Out of stock"
        elif qty > product["stock_qty"]:
            problem = "Only %d left" % product["stock_qty"]
        lines.append({"product": product, "qty": qty,
                      "line_total_paise": product["price_paise"] * qty, "problem": problem})
    if removed:                                   # product vanished from catalogue
        save_ids(session, {k: v for k, v in ids.items() if k not in removed})
    shops = {}
    for line in lines:
        p = line["product"]
        shops.setdefault(p["shop_id"], {"shop_id": p["shop_id"], "shop_name": p["shop_name"], "lines": []})
        shops[p["shop_id"]]["lines"].append(line)
    return {
        "lines": lines,
        "shops": list(shops.values()),
        "subtotal_paise": sum(l["line_total_paise"] for l in lines),
        "item_count": sum(l["qty"] for l in lines),
        "has_hot_food": any(l["product"]["is_hot_food"] for l in lines),
        "has_problem": any(l["problem"] for l in lines),
        "removed_count": len(removed),
    }
