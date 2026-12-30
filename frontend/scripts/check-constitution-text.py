#!/usr/bin/env python3
"""List every place where our copy of the Constitution differs from the official PDF.

The PDF is the National Council for Law Reporting's 2010 edition, hosted by
Parliament. It is not kept in this repository, so pass its path:

    python3 scripts/check-constitution-text.py constitution.pdf
    python3 scripts/check-constitution-text.py constitution.pdf --write

The first form prints each difference and exits 1 if there is one. The second
also rewrites __tests__/fixtures/constitution-official.json, which holds the
title, first page and a fingerprint of the text of each article. The Jest test
constitutionText.test.ts checks the copy we publish against that file, so the
text cannot drift without the PDF being read again.

The PDF wins, including where it carries a printing slip ("amendeds" in 115).
Only spacing and the shape of quotation marks and dashes are ignored.
Needs pdftotext (poppler).
"""
import argparse
import difflib
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public/data/constitution"
FIXTURE = ROOT / "__tests__/fixtures/constitution-official.json"
PDF_SHA256 = "8fa672222d016913bd60b19c9794cb50b0457a0fae9af2aacb262d32545cb789"
ARTICLES = 264
QUOTES = str.maketrans({"’": "'", "‘": "'", "“": '"', "”": '"'})


def fold(text):
    """Keep every letter, digit and mark; ignore spacing and glyph shape."""
    text = re.sub(r"[–—-]{2,}|—", "—", text.translate(QUOTES)).replace("–", "-")
    return re.sub(r"\s+", "", text)


def letters(text):
    return re.sub(r"[^a-z]", "", text.lower())


def pdf_lines(path):
    raw = subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True, text=True, check=True).stdout
    header = re.compile(r"(\d+\s+)?Constitution of Kenya, 2010(\s+\d+)?")
    for page, body in enumerate(raw.split("\f"), 1):
        for line in body.split("\n"):
            line = re.sub(r"\s+", " ", line).strip()
            if line and not header.fullmatch(line):
                yield page, line


def is_heading(line):
    return bool(re.match(r"(CHAPTER |PART \d)", line)) or (line.upper() == line and bool(re.search("[A-Z]{3}", line)))


def official(path, titles):
    lines = list(pdf_lines(path))
    first = next(i for i, (_, line) in enumerate(lines) if line.startswith("1. (1) All sovereign"))
    last = next(i for i, (_, line) in enumerate(lines) if i > first and line.startswith("SCHEDULES"))
    starts = []
    for i in range(first, last):
        if re.match(rf"{len(starts) + 1}\s*\.\s*\S", lines[i][1]):
            starts.append(i)
    if len(starts) != ARTICLES:
        sys.exit(f"Found {len(starts)} articles in the PDF, not {ARTICLES}")

    # The heading is the one to four lines above each article.
    heads = []
    for number, start in enumerate(starts, 1):
        options = [" ".join(line for _, line in lines[start - n:start]) for n in range(1, 5)]
        ratio = [difflib.SequenceMatcher(None, letters(o), letters(titles[number])).ratio() for o in options]
        heads.append((ratio.index(max(ratio)) + 1, options[ratio.index(max(ratio))]))

    found = {}
    for i, start in enumerate(starts):
        end = starts[i + 1] - heads[i + 1][0] if i + 1 < ARTICLES else last
        body = [line for _, line in lines[start:end]]
        while is_heading(body[-1]):
            body.pop()
        text = ""
        for line in body:
            text += line if text.endswith("-") else f" {line}"
        found[i + 1] = {
            "page": lines[start][0],
            "title": heads[i][1].rstrip("."),
            "text": re.sub(r"^\s*\d+\s*\.\s*", "", text),
        }
    return found


def ours():
    articles = {}
    for chapter in range(1, 19):
        for article in json.loads((DATA / f"chapter-{chapter}.json").read_text())["articles"]:
            articles[article["number"]] = article
    return articles


def differences(number, article, source):
    if fold(article["title"]) != fold(source["title"]):
        yield f"Article {number} title: ours “{article['title']}”, PDF “{source['title']}”"
    if article.get("summarySourcePage") != source["page"]:
        yield f"Article {number} page: ours {article.get('summarySourcePage')}, PDF {source['page']}"
    text = " ".join(article["paragraphs"])
    if fold(text) == fold(source["text"]):
        return
    a, b = (re.findall(r"\w+|[^\w\s]", re.sub(r"[–—-]{2,}", "—", t.translate(QUOTES))) for t in (text, source["text"]))
    for op, i, j, k, l in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op != "equal" and "".join(a[i:j]) != "".join(b[k:l]):
            yield (f"Article {number}, p. {source['page']}: … {' '.join(a[max(0, i - 5):i])} "
                   f"[ours: {' '.join(a[i:j])}] [PDF: {' '.join(b[k:l])}] {' '.join(a[j:j + 4])} …")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--write", action="store_true", help="rewrite the test's reference file")
    args = parser.parse_args()
    if hashlib.sha256(args.pdf.read_bytes()).hexdigest() != PDF_SHA256:
        sys.exit("This is not the edition we checked. See docs/verification/constitution-summary-coverage.md")

    copy = ours()
    source = official(args.pdf, {n: a["title"] for n, a in copy.items()})
    found = [d for n in range(1, ARTICLES + 1) for d in differences(n, copy[n], source[n])]
    print("\n".join(found) or f"All {ARTICLES} articles match the PDF.")
    if args.write:
        FIXTURE.parent.mkdir(parents=True, exist_ok=True)
        articles = {
            str(n): [s["page"], s["title"], hashlib.sha256(fold(s["text"]).encode()).hexdigest()[:16]]
            for n, s in source.items()
        }
        rows = ",\n".join(f"    {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in articles.items())
        FIXTURE.write_text(f'{{\n  "pdfSha256": "{PDF_SHA256}",\n  "articles": {{\n{rows}\n  }}\n}}\n')
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
