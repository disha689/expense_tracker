"""A public demo of the app with made-up data.

The demo page is the normal page plus /demo.js. That script answers all data requests from sample data
inside the visitor's own browser, so nothing here can read or change the real database."""
import re
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, HTMLResponse

STATIC = Path(__file__).parent / "static"
INDEX = STATIC / "index.html"
DEMO_JS = STATIC / "demo" / "demo.js"

PUBLIC_PATHS = {"/demo", "/demo.js"}

LOGIN_LINK = '<p class="demo-link"><a href="/demo">Try the demo with sample data</a></p>\n'
LOGIN_STYLE = "<style>.demo-link{margin:16px 0 0;text-align:center;font-size:14px}.demo-link a{color:#1f7fd1;font-weight:600}</style>\n"


def is_public(path):
    return path in PUBLIC_PATHS


CONTACT_BLOCK = re.compile(r"const CONTACT = \{.*?\n\};", re.S)


def _without_private_contact(html):
    """The demo is public, so the owner's email and phone are removed from the page source (not just hidden)."""
    def blank(match):
        block = re.sub(r'(\bemail:\s*)"[^"]*"', r'\1""', match.group(0))
        return re.sub(r'(\bphone:\s*)"[^"]*"', r'\1""', block)

    return CONTACT_BLOCK.sub(blank, html)


def demo_page(html):
    """Adds the demo script at the top of the page, so it can take over before the page's own script runs."""
    head_end = html.find("</head>")
    if head_end == -1 or "/demo.js" in html:
        return html
    html = html[:head_end] + '<script src="/demo.js"></script>\n' + html[head_end:]
    return _without_private_contact(html)


def add_login_link(html):
    """Adds a 'Try the demo' link under the login box."""
    main_end, head_end = html.rfind("</main>"), html.find("</head>")
    if main_end == -1 or head_end == -1 or 'href="/demo"' in html:
        return html
    html = html[:main_end] + LOGIN_LINK + html[main_end:]
    return html[:head_end] + LOGIN_STYLE + html[head_end:]


def install_demo(app: FastAPI):
    @app.get("/demo", include_in_schema=False)
    def demo():
        return HTMLResponse(demo_page(INDEX.read_text(encoding="utf-8")))

    @app.get("/demo.js", include_in_schema=False)
    def demo_script():
        return FileResponse(DEMO_JS, media_type="text/javascript", headers={"Cache-Control": "no-cache"})