#!/usr/bin/env python3
"""Extract normalized visible text from an HTML page for .regwatch baselines.

Non-rendered content is ignored: <head>, <script>, <style>, <noscript>,
<template>, <svg>/<math>, HTML comments, hidden elements, and all attribute
values (where JSON-LD, CSP hashes and framework state usually live). Stray
JSON/JS/CSS that still appears in text nodes is filtered out as a safety net.
Only visible prose is emitted, one normalized line per block element.
"""
import re
import sys
from html.parser import HTMLParser

SKIP_TAGS = frozenset({
    "head", "script", "style", "noscript", "template", "svg", "math",
    "iframe", "object", "embed", "canvas", "audio", "video",
})

BLOCK_TAGS = frozenset({
    "address", "article", "aside", "blockquote", "br", "dd", "details", "div",
    "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form", "h1",
    "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol",
    "p", "pre", "section", "summary", "table", "tbody", "td", "tfoot", "th",
    "thead", "tr", "ul",
})

VOID_TAGS = frozenset({
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
    "meta", "param", "source", "track", "wbr",
})

HIDDEN_STYLE = re.compile(r"(?:display\s*:\s*none|visibility\s*:\s*hidden)", re.I)

# Safety net for inline JSON / JS / CSS that leaks into a text node (for
# example after a malformed/unclosed <script> tag).
CODE_TEXT = re.compile(
    r"(?:\bwindow\.\w+|\bdataLayer\b|\bfunction\s*\("
    r"|\b(?:const|let|var)\s+\w+\s*=|\b@(?:media|import|font-face)\b"
    r"|\"[A-Za-z_][\w.-]*\"\s*:\s*(?:\"|[\d{\[]|true|false|null))",
    re.I,
)
BRACE_ONLY = re.compile(r"^[\s{}\[\],;:]+$")
CONTROL_CHARS = re.compile(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f\u00ad\u200b-\u200f\ufeff]")


class VisibleText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []  # (tag, skip_flag)
        self.current = []
        self.lines = []

    def _skipped(self):
        return any(skip for _, skip in self.stack)

    def _flush(self):
        text = "".join(self.current)
        self.current = []
        text = CONTROL_CHARS.sub("", text)
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            return
        if BRACE_ONLY.match(text) or CODE_TEXT.search(text):
            return
        self.lines.append(text)

    def _start(self, tag, attrs):
        tag = tag.lower()
        if tag in BLOCK_TAGS:
            self._flush()
        attr = dict(attrs)
        skip = (
            tag in SKIP_TAGS
            or "hidden" in attr
            or str(attr.get("aria-hidden", "")).lower() == "true"
            or str(attr.get("type", "")).lower() == "hidden"
            or bool(HIDDEN_STYLE.search(attr.get("style") or ""))
        )
        if tag not in VOID_TAGS:
            self.stack.append((tag, skip))

    def handle_starttag(self, tag, attrs):
        self._start(tag, attrs)

    def handle_startendtag(self, tag, attrs):
        if tag.lower() in BLOCK_TAGS:
            self._flush()

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in BLOCK_TAGS:
            self._flush()
        # Tolerate malformed/unclosed tags: pop up to the nearest match.
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if not self._skipped():
            self.current.append(data)

    def handle_comment(self, data):
        self._flush()

    def handle_decl(self, decl):
        self._flush()

    def handle_pi(self, data):
        self._flush()

    def result(self):
        self._flush()
        return "\n".join(self.lines) + ("\n" if self.lines else "")


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: regwatch_extract.py <html-file>")
    with open(sys.argv[1], "r", encoding="utf-8", errors="replace") as f:
        html = f.read()
    parser = VisibleText()
    parser.feed(html)
    parser.close()
    sys.stdout.write(parser.result())


if __name__ == "__main__":
    main()
