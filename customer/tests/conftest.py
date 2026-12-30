import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import create_app  # noqa: E402
from helpers import MOBILE, OTP, address_form  # noqa: E402


@pytest.fixture()
def app():
    return create_app({"TESTING": True, "CSRF_ENABLED": False, "API_MODE": "mock", "SECRET_KEY": "test-key",
                       "MOCK_FIXED_OTP": OTP, "MOCK_EXPOSE_OTP": True, "MOCK_STEP_SECONDS": 10})


@pytest.fixture()
def backend(app):
    return app.extensions["nijomart_api"]


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def logged_in(client):
    client.post("/login", data={"mobile": MOBILE})
    assert client.post("/login/verify", data={"otp": OTP}).status_code == 302
    return client


@pytest.fixture()
def with_address(logged_in):
    assert logged_in.post("/addresses/new", data=address_form()).status_code == 302
    return logged_in
