from config import Config
from services import pricing

CFG = Config.MOCK_PRICING


def test_blueprint_worked_example_is_334_22():
    b = pricing.compute_breakdown(30000, 1.0, True, CFG)
    assert (b["platform_fee_paise"], b["delivery_fee_paise"], b["gst_paise"]) == (900, 2000, 522)
    assert b["total_paise"] == 33422


def test_platform_fee_min_9_pct_1_cap_40():
    assert pricing.platform_fee(10000, CFG) == 900
    assert pricing.platform_fee(200000, CFG) == 2000
    assert pricing.platform_fee(9999999, CFG) == 4000


def test_money_is_whole_paise():
    b = pricing.compute_breakdown(12345, 3.7, False, CFG)
    assert all(isinstance(v, int) for v in b.values())
