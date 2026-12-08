import os
import pytest
import requests

BASE_URL = os.getenv("TEST_BASE_URL", "http://10.77.6.60:8080")


@pytest.fixture(scope="session")
def base_url():
    return BASE_URL.rstrip("/")


@pytest.fixture(scope="session")
def http_session():
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session