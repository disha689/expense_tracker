import re

import pytest
from fastapi.testclient import TestClient

from app import auth, demo
from app.database import get_conn
from app.main import app, get_db


@pytest.fixture
def client(monkeypatch):
    """Login switched ON and nobody logged in: this is exactly what a visitor sees."""
    monkeypatch.delenv("AUTH_DISABLED", raising=False)
    monkeypatch.setenv("APP_PASSWORD_HASH", auth.hash_password("correct horse battery", iterations=1000))
    monkeypatch.setenv("SESSION_SECRET", "s" * 40)
    auth.FAILS.clear()
    conn = get_conn(":memory:")

    def override():
        yield conn

    app.dependency_overrides[get_db] = override
    yield TestClient(app, follow_redirects=False)
    app.dependency_overrides.clear()
    auth.FAILS.clear()
    conn.close()


def real_contact():
    """The owner's real email and phone, read from the real page file."""
    block = demo.CONTACT_BLOCK.search(demo.INDEX.read_text(encoding="utf-8")).group(0)
    value = lambda key: (re.search(rf'\b{key}:\s*"([^"]*)"', block) or [None, ""])[1]
    return value("email"), value("phone")


def test_demo_page_is_public_and_loads_the_demo_script_first(client):
    r = client.get("/demo")
    assert r.status_code == 200 and "text/html" in r.headers["content-type"]
    html = r.text
    assert html.count('<script src="/demo.js"></script>') == 1
    assert html.index("/demo.js") < html.index("const CONTACT")  # before the page's own script
    assert "Spendly" in html


def test_demo_page_is_not_installable_as_the_real_app(client):
    assert 'rel="manifest"' not in client.get("/demo").text


def test_owner_contact_details_are_not_in_the_public_page_source(client):
    email, phone = real_contact()
    html = client.get("/demo").text
    if email:
        assert email not in html
    if phone:
        assert phone not in html
    assert re.search(r'\bemail:\s*""', html) and re.search(r'\bphone:\s*""', html)


def test_the_real_page_still_has_the_contact_details(client):
    email, _ = real_contact()
    assert email  # the real page (for you, logged in) keeps its contact details


def test_demo_script_is_public_and_is_not_cached(client):
    r = client.get("/demo.js")
    assert r.status_code == 200 and "javascript" in r.headers["content-type"]
    assert "no-cache" in r.headers["cache-control"]
    assert "Nothing you do here is saved" in r.text


def test_login_page_links_to_the_demo(client):
    html = client.get("/login").text
    assert html.count('href="/demo"') == 1 and "Try the demo" in html


def test_real_data_stays_private(client):
    for path in ("/expenses", "/summary", "/budget?month=2026-10", "/category-budgets?month=2026-10",
                 "/recurring", "/export.csv", "/static/demo/demo.js", "/static/index.html"):
        assert client.get(path).status_code == 401, path
    assert client.post("/expenses", json={"amount": 5, "category": "x"}).status_code == 401
    assert client.post("/import", content="amount,category\n5,x\n").status_code == 401


def test_only_the_two_demo_addresses_are_open():
    assert demo.is_public("/demo") and demo.is_public("/demo.js")
    assert not demo.is_public("/demo/") and not demo.is_public("/demo.js/x") and not demo.is_public("/expenses")


def test_demo_page_edge_cases():
    page = '<html><head></head><body><script>const CONTACT = {\n  email: "a@b.c",\n  phone: "+91 1",\n  name: "N"\n};</script></body></html>'
    out = demo.demo_page(page)
    assert 'email: ""' in out and 'phone: ""' in out and 'name: "N"' in out
    assert demo.demo_page(out) == out  # never added twice
    assert demo.demo_page("no head here") == "no head here"
    assert demo.add_login_link("plain") == "plain"