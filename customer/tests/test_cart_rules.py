from helpers import add
from services import cart_service, mock_data

P = {p["id"]: p for p in mock_data.PRODUCTS}
GROCERY, BOOK = "p-001", "p-016"
HOT_A, HOT_A2, HOT_B = "p-011", "p-012", "p-014"   # A = Dhansiri Kitchen, B = Maa Tara Fast Food


def ids(client):
    with client.session_transaction() as s:
        return dict(s.get("cart", {}))


def test_rule_many_shops_ok_without_hot_food():
    assert cart_service.validate_add([P[GROCERY]], P[BOOK], 1, 10) is None


def test_rule_hot_food_blocks_other_shops_both_ways():
    assert cart_service.validate_add([P[GROCERY]], P[HOT_A], 1, 10)
    assert cart_service.validate_add([P[HOT_A]], P[GROCERY], 1, 10)
    assert cart_service.validate_add([P[HOT_A]], P[HOT_B], 1, 10)
    assert cart_service.validate_add([P[HOT_A]], P[HOT_A2], 1, 10) is None


def test_route_multi_shop_allowed(client):
    add(client, GROCERY); add(client, BOOK); add(client, "p-007")
    assert set(ids(client)) == {GROCERY, BOOK, "p-007"}


def test_route_hot_food_rejected_with_other_shop_in_cart(client):
    add(client, GROCERY)
    assert b"one shop only" in add(client, HOT_A).data
    assert set(ids(client)) == {GROCERY}


def test_route_other_shop_rejected_with_hot_food_in_cart(client):
    add(client, HOT_A)
    assert b"one shop only" in add(client, BOOK).data
    assert set(ids(client)) == {HOT_A}


def test_route_same_hot_shop_ok_other_hot_shop_rejected(client):
    add(client, HOT_A)
    assert b"one shop only" in add(client, HOT_B).data
    add(client, HOT_A2)
    assert set(ids(client)) == {HOT_A, HOT_A2}


def test_route_update_remove_clear_subtotal(client):
    add(client, GROCERY, 2)
    assert "₹558.00".encode() in client.get("/cart").data
    client.post("/cart/update", data={"product_id": GROCERY, "qty": "3"})
    assert ids(client)[GROCERY] == 3
    client.post("/cart/remove", data={"product_id": GROCERY})
    assert ids(client) == {}
    add(client, BOOK); client.post("/cart/clear")
    assert ids(client) == {}


def test_stock_and_max_qty(client):
    assert b"out of stock" in add(client, "p-005").data
    assert b"at most" in add(client, GROCERY, 11).data
    assert b"could not find" in add(client, "nope").data
