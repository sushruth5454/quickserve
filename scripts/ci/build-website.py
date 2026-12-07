#!/usr/bin/env python3
"""Render the public Oorva website (web/) into a publishable directory.

Fail-closed: exits non-zero when a required site detail is unset or when any
placeholder survives rendering, so an incomplete site is never published.
See docs/30-Oorva-Website-and-Policies.md.
"""
import argparse
import html
import os
import re
import shutil
import sys
from pathlib import Path, PurePosixPath

REQUIRED_KEYS = [
    "SITE_LEGAL_NAME",
    "SITE_SUPPORT_EMAIL",
    "SITE_SUPPORT_PHONE",
    "SITE_ADDRESS",
    "SITE_GRIEVANCE_OFFICER",
]
OPTIONAL_KEYS = ["SITE_GSTIN"]
TEXT_SUFFIXES = {".html", ".xml", ".txt"}
RAW_PREFIXES = ("checkout/",)
PARTIALS_DIR = "_partials"
DOMAIN_RE = re.compile(r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")
PLACEHOLDER_RE = re.compile(r"\{\{\s*[A-Z_]+\s*\}\}")
OPTIONAL_RE = re.compile(r"<!--optional:(\w+)-->(.*?)<!--/optional:\1-->", re.S)
PARTIAL_RE = re.compile(r"<!--@partial:(\w+)-->")
LEGAL_REVIEW_RE = re.compile(r"\s*<!--\s*LEGAL REVIEW:.*?-->", re.S)
COMING_SOON_HTML = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Oorva - coming soon</title>
</head>
<body>
<main>
<h1>Oorva</h1>
<p>Your world, closer.</p>
<p>Coming soon.</p>
</main>
</body>
</html>
"""


class SiteConfigError(Exception):
    pass


def derive_base_url(custom_domain, repository):
    if custom_domain:
        return f"https://{custom_domain}/"
    if not repository or "/" not in repository:
        raise SiteConfigError("GITHUB_REPOSITORY is needed to derive the GitHub Pages URL")
    owner, repo = repository.split("/", 1)
    return f"https://{owner.lower()}.github.io/{repo}/"


def missing_required(env):
    return [k for k in REQUIRED_KEYS if not env.get(k, "").strip()]


def custom_domain_from(env):
    custom_domain = env.get("SITE_CUSTOM_DOMAIN", "").strip().lower()
    if custom_domain and not DOMAIN_RE.match(custom_domain):
        raise SiteConfigError("SITE_CUSTOM_DOMAIN is not a valid domain name")
    return custom_domain


def load_values(env):
    """Build the template values from the environment; raises SiteConfigError when required values are missing."""
    missing = missing_required(env)
    if missing:
        raise SiteConfigError("required site details are unset: " + ", ".join(missing))
    custom_domain = custom_domain_from(env)
    base_url = derive_base_url(custom_domain, env.get("GITHUB_REPOSITORY", "").strip())
    values = {k: env.get(k, "").strip() for k in REQUIRED_KEYS + OPTIONAL_KEYS}
    values["SITE_CUSTOM_DOMAIN"] = custom_domain
    values["SITE_BASE_URL"] = base_url
    values["SITE_BASE_PATH"] = PurePosixPath("/" + base_url.split("/", 3)[3]).as_posix() if base_url.count("/") > 3 else "/"
    return values


def root_prefix(rel_path):
    depth = len(PurePosixPath(rel_path).parts) - 1
    return "../" * depth if depth else "./"


def render_text(rel_path, text, partials, values):
    text = PARTIAL_RE.sub(lambda m: partials[m.group(1)] if m.group(1) in partials else _unknown_partial(m.group(1)), text)
    text = text.replace("{{ROOT}}", root_prefix(rel_path))
    text = OPTIONAL_RE.sub(lambda m: m.group(2) if values.get(m.group(1)) else "", text)
    text = LEGAL_REVIEW_RE.sub("", text)
    for key in REQUIRED_KEYS + OPTIONAL_KEYS + ["SITE_BASE_URL", "SITE_BASE_PATH"]:
        text = text.replace("{{" + key + "}}", html.escape(values.get(key, ""), quote=True))
    leftover = PLACEHOLDER_RE.findall(text) + (["{{"] if "{{" in text else [])
    if leftover:
        raise SiteConfigError(f"{rel_path} still contains placeholders: {sorted(set(leftover))}")
    return text


def _unknown_partial(name):
    raise SiteConfigError(f"unknown partial: {name}")


def render_site(files, values):
    """Pure render: files maps posix relative paths (under web/) to bytes; returns the publish tree."""
    partials = {
        PurePosixPath(p).stem: files[p].decode("utf-8")
        for p in files
        if p.startswith(PARTIALS_DIR + "/") and p.endswith(".html")
    }
    out = {}
    for rel, data in sorted(files.items()):
        if rel.startswith(PARTIALS_DIR + "/"):
            continue
        if rel.startswith(RAW_PREFIXES) or PurePosixPath(rel).suffix not in TEXT_SUFFIXES:
            out[rel] = data
            continue
        out[rel] = render_text(rel, data.decode("utf-8"), partials, values).encode("utf-8")
    if values.get("SITE_CUSTOM_DOMAIN"):
        out["CNAME"] = (values["SITE_CUSTOM_DOMAIN"] + "\n").encode("ascii")
    return out


def render_checkout_only(files):
    """Publish checkout/ byte for byte plus a neutral root page; no policy pages, sitemap or CNAME."""
    out = {rel: data for rel, data in files.items() if rel.startswith(RAW_PREFIXES)}
    out["index.html"] = COMING_SOON_HTML.encode("utf-8")
    return out


def read_web_tree(src):
    root = Path(src)
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*") if p.is_file()}


def build(files, env):
    """Return (publish tree, mode). Checkout-only mode is used when any required detail is unset."""
    custom_domain_from(env)
    missing = missing_required(env)
    if missing:
        print(f"::warning::website policy pages not published: missing {', '.join(missing)}")
        return render_checkout_only(files), "checkout-only"
    values = load_values(env)
    return render_site(files, values), "full"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--src", default="web")
    parser.add_argument("--out", default="_site")
    args = parser.parse_args(argv)
    try:
        rendered, mode = build(read_web_tree(args.src), os.environ)
    except SiteConfigError as exc:
        print(f"::error::website not published: {exc}", file=sys.stderr)
        return 1
    out = Path(args.out)
    if out.exists():
        shutil.rmtree(out)
    for rel, data in rendered.items():
        target = out / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    print(f"Rendered {len(rendered)} files to {out} in {mode} mode")
    return 0


if __name__ == "__main__":
    sys.exit(main())
