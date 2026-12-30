"""Shared test helpers and constants."""
MOBILE = "9876543210"
OTP = "123456"
IN_ZONE = {"lat": "27.4190", "lng": "94.3320"}       # inside the mock town-core zone
OUT_OF_ZONE = {"lat": "26.1445", "lng": "91.7362"}   # far away


def address_form(**over):
    data = {"label": "Home", "name": "Bishnu", "phone": MOBILE, "line1": "House 12, Main Road",
            "landmark": "Near temple", "locality": "Gogamukh", "pincode": "787034", **IN_ZONE}
    data.update(over)
    return data


def add(client, product_id, qty=1):
    return client.post("/cart/add", data={"product_id": product_id, "qty": str(qty), "next": "/cart"},
                       follow_redirects=True)
