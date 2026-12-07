#!/usr/bin/env python3
"""Verify the public Oorva website renders, publishes fail-closed, and keeps its links and checkout path intact."""
import importlib.util
import posixpath
import re
import unittest
from html.parser import HTMLParser
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
WEB = HERE.parents[1] / "web"
BUILD = HERE / "build-website.py"
BASE_URL = "https://sushruth5454.github.io/quickserve/"
CONTENT_PAGES = [
    "about", "contact", "pricing", "terms", "privacy", "refunds", "service-delivery", "account-deletion",
]
REQUIRED_FILES = [
    "index.html", "404.html", "robots.txt", "sitemap.xml", "assets/site.css", "checkout/index.html",
] + [f"{page}/index.html" for page in CONTENT_PAGES]
SAMPLE_ENV = {
    "SITE_LEGAL_NAME": "Sample Services & Co Private Limited",
    "SITE_SUPPORT_EMAIL": "help@example.test",
    "SITE_SUPPORT_PHONE": "+91 00000 00000",
    "SITE_ADDRESS": "1 Sample Road, Sample City 560001, India",
    "SITE_GRIEVANCE_OFFICER": "Sample Officer (help@example.test)",
    "GITHUB_REPOSITORY": "sushruth5454/quickserve",
}
SKIP_HREF_PREFIXES = ("mailto:", "tel:", "#", "http://", "https://")


def load_build():
    spec = importlib.util.spec_from_file_location("build_website", BUILD)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


BUILD_MOD = load_build()


class _References(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag in ("a", "link") and "href" in values:
            self.refs.append((tag, values["href"] or ""))
        if tag in ("img", "script", "source", "iframe") and "src" in values:
            self.refs.append((tag, values["src"] or ""))


def references(text):
    parser = _References()
    parser.feed(text)
    return parser.refs


def resolves(page, href, published, base_path="/"):
    path = href.split("#", 1)[0].split("?", 1)[0]
    if path.startswith(base_path) and base_path != "/":
        path = "/" + path[len(base_path):]
    if path.startswith("/"):
        base = ""
        path = path.lstrip("/")
    else:
        base = posixpath.dirname(page)
    target = posixpath.normpath(posixpath.join(base, path))
    if target == ".":
        target = ""
    return target in published or posixpath.normpath(posixpath.join(target, "index.html")) in published


class BuildGuardTests(unittest.TestCase):
    def test_missing_required_details_fail_closed(self):
        env = {k: v for k, v in SAMPLE_ENV.items() if k != "SITE_ADDRESS"}
        with self.assertRaisesRegex(BUILD_MOD.SiteConfigError, "SITE_ADDRESS"):
            BUILD_MOD.load_values(env)
        out = Path("_site_should_not_exist")
        with mock.patch.dict(BUILD_MOD.os.environ, env, clear=True):
            self.assertEqual(BUILD_MOD.main(["--src", str(WEB), "--out", str(out)]), 1)
        self.assertFalse(out.exists())

    def test_invalid_custom_domain_is_rejected(self):
        env = {**SAMPLE_ENV, "SITE_CUSTOM_DOMAIN": "https://oorva.example.test"}
        with self.assertRaisesRegex(BUILD_MOD.SiteConfigError, "SITE_CUSTOM_DOMAIN"):
            BUILD_MOD.load_values(env)

    def test_custom_domain_writes_cname_and_root_base_url(self):
        files = BUILD_MOD.read_web_tree(WEB)
        custom = BUILD_MOD.render_site(files, BUILD_MOD.load_values({**SAMPLE_ENV, "SITE_CUSTOM_DOMAIN": "oorva.example.test"}))
        self.assertEqual(custom["CNAME"], b"oorva.example.test\n")
        self.assertIn(b"Sitemap: https://oorva.example.test/sitemap.xml", custom["robots.txt"])
        self.assertIn(b'href="/assets/site.css"', custom["404.html"])
        plain = BUILD_MOD.render_site(files, BUILD_MOD.load_values(SAMPLE_ENV))
        self.assertNotIn("CNAME", plain)
        self.assertIn(("Sitemap: " + BASE_URL + "sitemap.xml").encode(), plain["robots.txt"])

    def test_gstin_line_only_when_configured(self):
        files = BUILD_MOD.read_web_tree(WEB)
        without = BUILD_MOD.render_site(files, BUILD_MOD.load_values(SAMPLE_ENV))["index.html"]
        self.assertNotIn(b"GSTIN", without)
        with_gstin = BUILD_MOD.load_values({**SAMPLE_ENV, "SITE_GSTIN": "29ABCDE1234F1Z5"})
        self.assertIn(b"GSTIN: 29ABCDE1234F1Z5", BUILD_MOD.render_site(files, with_gstin)["index.html"])


class PublishedSiteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.files = BUILD_MOD.read_web_tree(WEB)
        cls.out = BUILD_MOD.render_site(cls.files, BUILD_MOD.load_values(SAMPLE_ENV))
        cls.pages = sorted(p for p in cls.out if p.endswith(".html") and not p.startswith("checkout/"))
        cls.text = {p: d.decode("utf-8") for p, d in cls.out.items() if Path(p).suffix in (".html", ".xml", ".txt", ".css")}

    def test_required_pages_are_published(self):
        for rel in REQUIRED_FILES:
            with self.subTest(page=rel):
                self.assertIn(rel, self.out)

    def test_no_placeholders_or_review_notes_are_published(self):
        for rel, text in self.text.items():
            with self.subTest(page=rel):
                self.assertNotIn("{{", text)
                self.assertNotIn("LEGAL REVIEW", text)

    def test_internal_links_and_assets_resolve(self):
        base_path = BUILD_MOD.load_values(SAMPLE_ENV)["SITE_BASE_PATH"]
        for page in self.pages:
            for tag, href in references(self.text[page]):
                if href.startswith(SKIP_HREF_PREFIXES):
                    continue
                with self.subTest(page=page, tag=tag, href=href):
                    self.assertTrue(resolves(page, href, self.out, base_path), f"{href} does not resolve from {page}")

    def test_pages_load_no_external_resources(self):
        for page in self.pages:
            for tag, src in references(self.text[page]):
                if tag != "a":
                    with self.subTest(page=page, src=src):
                        self.assertFalse(src.startswith(("http://", "https://", "//")))
        self.assertIsNone(re.search(r"@import|url\(\s*['\"]?(https?:)?//", self.text["assets/site.css"]))

    def test_checkout_page_is_published_byte_for_byte(self):
        self.assertEqual(self.out["checkout/index.html"], self.files["checkout/index.html"])

    def test_pages_have_title_and_heading(self):
        for page in self.pages:
            with self.subTest(page=page):
                self.assertRegex(self.text[page], r"<title>[^<]+</title>")
                self.assertRegex(self.text[page], r"<h1[\s>]")

    def test_sitemap_lists_every_public_page(self):
        locs = re.findall(r"<loc>(.+?)</loc>", self.text["sitemap.xml"])
        expected = {p.removesuffix("index.html") for p in self.pages if p != "404.html"}
        listed = set()
        for loc in locs:
            self.assertTrue(loc.startswith(BASE_URL), loc)
            rel = loc[len(BASE_URL):]
            self.assertIn(rel + "index.html", self.out)
            listed.add(rel)
        self.assertEqual(listed, expected)


if __name__ == "__main__":
    unittest.main()
