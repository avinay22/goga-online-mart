"""
MOCK catalogue data. Everything here is invented sample data so the screens
can be built before the Catalogue API (B9) exists. Real data comes from
Avinay's catalogue work (O9) through Anish's API.

Blueprint rules respected in the sample data:
* money in whole paise
* listed price is never above MRP
* no perishables; no prescription medicines (legal rule O10 is still open)
* hot-food items belong to hot-food shops only
"""

CATEGORIES = [
    {"id": "grocery", "name": "Grocery"},
    {"id": "hot_food", "name": "Hot Food"},
    {"id": "pharmacy", "name": "Pharmacy & Health"},
    {"id": "fashion", "name": "Fashion"},
    {"id": "electronics", "name": "Electronics"},
    {"id": "books", "name": "Books & Stationery"},
    {"id": "hardware", "name": "Hardware"},
    {"id": "beauty", "name": "Beauty"},
    {"id": "gifts", "name": "Gifts"},
    {"id": "home", "name": "Home"},
]

# lat/lng are placeholders around the mock zone centre (see config.MOCK_ZONES)
SHOPS = [
    {"id": "s-bordoloi", "name": "Bordoloi General Store", "address": "Main Road, Gogamukh",
     "categories": ["grocery"], "lat": 27.4185, "lng": 94.3310, "is_open": True},
    {"id": "s-medical", "name": "Gogamukh Medical Hall", "address": "Station Road, Gogamukh",
     "categories": ["pharmacy"], "lat": 27.4210, "lng": 94.3350, "is_open": True},
    {"id": "s-kitchen", "name": "Dhansiri Kitchen", "address": "Bazar Chariali, Gogamukh",
     "categories": ["hot_food"], "lat": 27.4200, "lng": 94.3290, "is_open": True},
    {"id": "s-fastfood", "name": "Maa Tara Fast Food", "address": "College Road, Gogamukh",
     "categories": ["hot_food"], "lat": 27.4160, "lng": 94.3330, "is_open": True},
    {"id": "s-books", "name": "Pragati Books & Stationery", "address": "Main Road, Gogamukh",
     "categories": ["books"], "lat": 27.4195, "lng": 94.3325, "is_open": True},
    {"id": "s-hardware", "name": "Himalaya Hardware", "address": "NH Road, outer area",
     "categories": ["hardware"], "lat": 27.4520, "lng": 94.3600, "is_open": True},
    {"id": "s-fashion", "name": "Rupali Fashion & Beauty", "address": "Market Complex, Gogamukh",
     "categories": ["fashion", "beauty"], "lat": 27.4175, "lng": 94.3340, "is_open": True},
    {"id": "s-digital", "name": "Digital Point", "address": "Station Road, Gogamukh",
     "categories": ["electronics"], "lat": 27.4215, "lng": 94.3365, "is_open": True},
    {"id": "s-gifts", "name": "Gift Gallery & Home Needs", "address": "Bazar Chariali, Gogamukh",
     "categories": ["gifts", "home"], "lat": 27.4205, "lng": 94.3300, "is_open": True},
]

# (id, shop, category, name, unit, mrp_paise, price_paise, stock, description)
_P = [
    ("p-001", "s-bordoloi", "grocery", "Aashirvaad Atta (sample brand)", "5 kg", 29500, 27900, 40,
     "Whole wheat flour for everyday rotis."),
    ("p-002", "s-bordoloi", "grocery", "Basmati Rice", "5 kg", 64000, 59900, 25,
     "Long-grain rice, aged for fragrance."),
    ("p-003", "s-bordoloi", "grocery", "Mustard Oil", "1 L", 18500, 17500, 30,
     "Cold-pressed kachi ghani mustard oil."),
    ("p-004", "s-bordoloi", "grocery", "Assam Tea (CTC)", "500 g", 24000, 22000, 50,
     "Strong, bright CTC tea from Upper Assam gardens."),
    ("p-005", "s-bordoloi", "grocery", "Toor Dal", "1 kg", 18000, 16500, 0,
     "Split pigeon peas. (Mock item: out of stock)"),
    ("p-006", "s-bordoloi", "grocery", "Iodised Salt", "1 kg", 2800, 2600, 80,
     "Free-flowing iodised table salt."),
    ("p-007", "s-medical", "pharmacy", "Digital Thermometer", "1 pc", 25000, 19900, 15,
     "Fast-read digital thermometer with beep alert."),
    ("p-008", "s-medical", "pharmacy", "Crepe Bandage", "10 cm x 4 m", 6000, 5500, 40,
     "Elastic support bandage for sprains."),
    ("p-009", "s-medical", "pharmacy", "Hand Sanitizer", "250 ml", 12500, 10500, 60,
     "Alcohol-based hand sanitizer."),
    ("p-010", "s-medical", "pharmacy", "Face Masks (3-layer)", "pack of 50", 30000, 22000, 35,
     "Disposable 3-layer masks."),
    ("p-011", "s-kitchen", "hot_food", "Veg Thali", "1 plate", 15000, 14000, 20,
     "Rice, dal, two sabzis, roti and salad. Cooked fresh."),
    ("p-012", "s-kitchen", "hot_food", "Chicken Curry Rice", "1 plate", 18000, 17000, 20,
     "Assamese-style chicken curry with steamed rice."),
    ("p-013", "s-kitchen", "hot_food", "Masala Chai", "1 cup", 2500, 2000, 50,
     "Hot spiced milk tea."),
    ("p-014", "s-fastfood", "hot_food", "Steamed Chicken Momo", "8 pcs", 12000, 11000, 30,
     "Served hot with red chilli chutney."),
    ("p-015", "s-fastfood", "hot_food", "Veg Fried Rice", "1 plate", 11000, 10000, 25,
     "Wok-tossed rice with vegetables."),
    ("p-016", "s-books", "books", "Ruled Notebook", "200 pages", 6000, 5500, 100,
     "Single-line notebook, long size."),
    ("p-017", "s-books", "books", "Ball Pens (blue)", "pack of 10", 10000, 8000, 90,
     "Smooth-writing ball pens."),
    ("p-018", "s-books", "books", "Geometry Box", "1 set", 12000, 10000, 45,
     "Compass, divider, set squares, protractor."),
    ("p-019", "s-hardware", "hardware", "Claw Hammer", "500 g", 35000, 29900, 12,
     "Steel head, rubber grip."),
    ("p-020", "s-hardware", "hardware", "Screwdriver Set", "6 pcs", 28000, 24900, 18,
     "Flat and Phillips bits, magnetic tips."),
    ("p-021", "s-hardware", "hardware", "LED Bulb 9W", "1 pc", 9000, 7500, 70,
     "Cool daylight LED bulb, B22 base."),
    ("p-022", "s-fashion", "fashion", "Cotton T-Shirt", "M / L / XL", 59900, 44900, 30,
     "Soft round-neck cotton t-shirt."),
    ("p-023", "s-fashion", "fashion", "Gamosa (Assamese towel)", "1 pc", 40000, 35000, 25,
     "Traditional cotton gamosa with red border."),
    ("p-024", "s-fashion", "beauty", "Aloe Vera Face Wash", "100 ml", 18000, 15000, 40,
     "Gentle daily face wash."),
    ("p-025", "s-fashion", "beauty", "Coconut Hair Oil", "200 ml", 11000, 11000, 55,
     "Pure coconut oil (sold at MRP)."),
    ("p-026", "s-digital", "electronics", "USB Charging Cable", "1 m", 29900, 19900, 60,
     "Fast-charge Type-C cable."),
    ("p-027", "s-digital", "electronics", "Bluetooth Earphones", "1 pc", 149900, 99900, 14,
     "Wireless neckband with mic."),
    ("p-028", "s-digital", "electronics", "Power Bank", "10000 mAh", 199900, 149900, 10,
     "Dual-port portable charger."),
    ("p-029", "s-gifts", "gifts", "Greeting Card", "1 pc", 5000, 4500, 100,
     "Blank greeting card with envelope."),
    ("p-030", "s-gifts", "gifts", "Gift Wrap Set", "10 sheets", 12000, 9900, 50,
     "Assorted wrapping paper with ribbon."),
    ("p-031", "s-gifts", "home", "Steel Water Bottle", "1 L", 45000, 39900, 28,
     "Insulated stainless steel bottle."),
    ("p-032", "s-gifts", "home", "Cotton Bedsheet", "Double", 119900, 89900, 12,
     "Printed double bedsheet with 2 pillow covers."),
]

HOT_FOOD_CATEGORY = "hot_food"


def _build_products():
    shops = {s["id"]: s for s in SHOPS}
    out = []
    for pid, shop_id, cat, name, unit, mrp, price, stock, desc in _P:
        assert price <= mrp, "listed price must never be above MRP"
        out.append({
            "id": pid, "shop_id": shop_id, "shop_name": shops[shop_id]["name"],
            "category": cat, "name": name, "unit": unit, "description": desc,
            "mrp_paise": mrp, "price_paise": price,
            "stock_qty": stock, "in_stock": stock > 0,
            "is_hot_food": cat == HOT_FOOD_CATEGORY,
            "image": "images/categories/%s.svg" % cat,
        })
    return out


PRODUCTS = _build_products()
CATEGORY_NAMES = {c["id"]: c["name"] for c in CATEGORIES}
