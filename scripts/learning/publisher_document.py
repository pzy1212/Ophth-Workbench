"""Extract a locally fetched publisher article without network or file access.

The caller owns access authorization, URL validation and download limits. Input
is one JSON object on stdin. Failure codes contain no document text. This is a
document parser, not a clinical content review.
"""

import json
import re
import sys
from html.parser import HTMLParser


INPUT_LIMIT = 12 * 1024 * 1024
TEXT_LIMIT = 180000
VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link",
             "meta", "param", "source", "track", "wbr"}
EXCLUDED_TAGS = {"script", "style", "noscript", "nav", "form", "button", "input",
                 "select", "textarea", "iframe", "svg", "figure", "figcaption"}
EXCLUDED_PARTS = re.compile(
    r"(?:^|[\s_-])(?:navigation|advertisement|advert|related|recommendations|"
    r"cookie|social|share|permissions|metrics|toolbar|paywall|login|access-denied)"
    r"(?:$|[\s_-])", re.I)
BODY_NAMES = {
    "article-body", "article__body", "articlebody", "c-article-body",
    "article-full-text", "article-fulltext", "article__fulltext",
    "full-text", "fulltext", "fulltext-view", "fulltext-content", "fulltext-body",
    "article-section__full", "article-text", "articletext", "articlecontent",
    "article-content", "article_content", "article-body-content",
}
BODY_HEADING = re.compile(
    r"\b(?:introduction|background|methods|methodology|materials|patients|"
    r"case\s+(?:report|presentation|description|series|history)|clinical\s+"
    r"(?:report|presentation)|results)\b", re.I)
LATER_HEADING = re.compile(r"\b(?:discussion|conclusions?|references|bibliography)\b", re.I)
PDF_HEADING = re.compile(
    r"^(?:\d+(?:\.\d+)*[.)]?\s*)?(?:introduction|background|(?:materials|patients)"
    r"\s+and\s+methods|methods|methodology|case\s+(?:report|presentation|description|"
    r"series|history)|clinical\s+(?:report|presentation)|results|discussion|"
    r"conclusions?|references|bibliography)(?:\s*[:.]|\s*$)", re.I)


def normalize(value):
    return re.sub(r"\s+", " ", value).strip()


def normalize_doi(value):
    if not value:
        return None
    match = re.search(r"10\.\d{4,9}/[^\s<>\"']+", value, re.I)
    return match.group(0).rstrip(".,;:") if match else None


class Node:
    def __init__(self, tag, attrs=None):
        self.tag = tag
        self.attrs = {key: value or "" for key, value in attrs or []}
        self.children = []


class ArticleHTML(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("root")
        self.stack = [self.root]
        self.metadata = {}
        self.pdf_url = None

    def handle_starttag(self, tag, attrs):
        # Publisher HTML often leaves paragraph/list end tags implicit.
        if tag in {"p", "li"} and self.stack[-1].tag == tag:
            self.stack.pop()
        node = Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag == "meta":
            key = (node.attrs.get("name") or node.attrs.get("property") or "").lower()
            value = node.attrs.get("content")
            if value and key not in self.metadata:
                self.metadata[key] = value
        if tag == "link" and node.attrs.get("type", "").lower() == "application/pdf":
            self.pdf_url = self.pdf_url or node.attrs.get("href")
        if tag not in VOID_TAGS:
            if len(self.stack) >= 256:
                raise ValueError("html_depth_exceeded")
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID_TAGS:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, 0, -1):
            if self.stack[index].tag == tag:
                del self.stack[index:]
                break

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def excluded(node):
    attrs = node.attrs
    identity = " ".join(filter(None, [attrs.get("id"), attrs.get("class")]))
    return (node.tag in EXCLUDED_TAGS or "hidden" in attrs
            or attrs.get("aria-hidden", "").lower() == "true"
            or bool(EXCLUDED_PARTS.search(identity)))


def inline(node):
    if isinstance(node, str):
        return node
    if excluded(node):
        return ""
    if node.tag in {"br", "hr"}:
        return " "
    content = "".join(inline(child) for child in node.children)
    if node.tag in {"sup", "sub"}:
        value = normalize(content)
        if not value:
            return ""
        marker = "^" if node.tag == "sup" else "_"
        return marker + (value if re.fullmatch(r"[+\-−]?[A-Za-z0-9]+", value) else f"({value})")
    return content


def body_container(node):
    if "articlebody" in node.attrs.get("itemprop", "").lower().split():
        return True
    identity = [node.attrs.get("id", ""), *node.attrs.get("class", "").split()]
    # Elsevier uses a capitalized Body class for the full article body.
    return "Body" in identity or any(value.lower() in BODY_NAMES for value in identity)


def article_roots(node):
    roots = []
    for child in node.children:
        if isinstance(child, str) or excluded(child):
            continue
        if body_container(child):
            roots.append(child)
        else:
            roots.extend(article_roots(child))
    return roots


def result(title=None, doi=None, sections=None, pdf_url=None, reason="full_text_missing"):
    return {"title": title, "doi": doi, "sections": sections or [], "pdfUrl": pdf_url,
            "fullText": reason == "ok", "reason": reason}


def check_size(sections):
    if sum(len(section["text"]) for section in sections) > TEXT_LIMIT:
        raise ValueError("body_size_exceeded")


def parse_html(text, pmid):
    parser = ArticleHTML()
    parser.feed(text)
    parser.close()
    metadata = parser.metadata
    title = next((normalize(metadata[key]) for key in
                  ("citation_title", "dc.title", "dcterms.title", "og:title")
                  if metadata.get(key)), None)
    doi = next((normalize_doi(metadata[key]) for key in
                ("citation_doi", "dc.identifier", "dc.identifier.doi", "prism.doi")
                if normalize_doi(metadata.get(key))), None)
    pdf_url = metadata.get("citation_pdf_url") or parser.pdf_url
    if pdf_url and (re.match(r"^\s*(?:javascript|data|file):", pdf_url, re.I)
                    or any(ord(char) < 32 for char in pdf_url)):
        pdf_url = None
    roots = article_roots(parser.root)
    if not roots:
        return result(title, doi, pdf_url=pdf_url, reason="article_body_missing")

    sections = []
    headings = []
    current_heading = "Body"

    def append(content):
        content = normalize(content)
        if not content:
            return
        index = len(sections) + 1
        sections.append({"id": f"pmid:{pmid}:section-{index:04d}",
                         "locator": f"publisher:html:section-{index}",
                         "title": current_heading, "text": content})

    def walk(node):
        nonlocal current_heading
        if isinstance(node, str) or excluded(node):
            return
        # A structured abstract can contain Introduction/Methods/Conclusions;
        # it must not establish that the subscriber-only body was obtained.
        identity = " ".join([node.attrs.get("id", ""), node.attrs.get("class", "")])
        if re.search(r"(?:^|[\s_-])abstract(?:$|[\s_-])", identity, re.I):
            return
        if re.fullmatch(r"h[1-6]", node.tag):
            heading = normalize(inline(node))
            if heading:
                current_heading = heading
                headings.append((heading, len(sections)))
            return
        if node.tag in {"p", "li", "blockquote"}:
            append(inline(node))
            return
        if node.tag == "tr":
            append(" | ".join(normalize(inline(child)) for child in node.children
                              if isinstance(child, Node) and child.tag in {"td", "th"}))
            return
        for child in node.children:
            walk(child)

    for root in roots:
        walk(root)
    check_size(sections)
    text_length = sum(len(section["text"]) for section in sections)
    body_positions = [position for heading, position in headings if BODY_HEADING.search(heading)]
    later_positions = [position for heading, position in headings if LATER_HEADING.search(heading)]
    complete = (text_length >= 1200 and len(sections) >= 3
                and any(later > body for body in body_positions for later in later_positions))
    return result(title, doi, sections if complete else [], pdf_url,
                  "ok" if complete else "article_body_incomplete")


def parse_pdf_text(text, pmid):
    pages = text.split("\f")
    doi = normalize_doi(pages[0][:6000]) if pages else None
    sections = []
    headings = []
    offset = 0
    for page_number, page in enumerate(pages, 1):
        for line in page.splitlines():
            heading = normalize(line)
            if len(heading) <= 100 and PDF_HEADING.match(heading):
                headings.append((heading, offset))
            offset += len(line) + 1
        content = "\n".join(line.rstrip() for line in page.splitlines()).strip()
        if content:
            sections.append({"id": f"pmid:{pmid}:section-{len(sections) + 1:04d}",
                             "locator": f"publisher:pdf:page-{page_number}",
                             "title": f"Page {page_number}", "text": content})
    check_size(sections)
    body_positions = [position for heading, position in headings if BODY_HEADING.search(heading)]
    # A long structured abstract can have Methods and Conclusions headings.
    # Require a later discussion/reference section in downloaded PDF text.
    later_positions = [position for heading, position in headings
                       if re.search(r"\b(?:discussion|references|bibliography)\b", heading, re.I)]
    complete = (sum(len(section["text"]) for section in sections) >= 1800
                and any(later - body >= 700 for body in body_positions for later in later_positions))
    return result(doi=doi, sections=sections if complete else [],
                  reason="ok" if complete else "pdf_body_incomplete")


def parse(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get("text"), str):
        raise ValueError("invalid_input")
    pmid = payload.get("pmid")
    if not isinstance(pmid, str) or not re.fullmatch(r"\d{1,12}", pmid):
        raise ValueError("invalid_pmid")
    expected = payload.get("expectedDoi")
    if expected is not None and (not isinstance(expected, str) or not normalize_doi(expected)):
        raise ValueError("invalid_expected_doi")
    if payload.get("format") == "html":
        output = parse_html(payload["text"], pmid)
    elif payload.get("format") == "pdf-text":
        output = parse_pdf_text(payload["text"], pmid)
    else:
        raise ValueError("unsupported_format")
    if expected and output["doi"] and normalize_doi(expected).lower() != output["doi"].lower():
        output.update({"sections": [], "fullText": False, "reason": "doi_mismatch"})
    return output


def main():
    try:
        raw = sys.stdin.buffer.read(INPUT_LIMIT + 1)
        if len(raw) > INPUT_LIMIT:
            raise ValueError("input_size_exceeded")
        output = parse(json.loads(raw))
        sys.stdout.write(json.dumps(output, ensure_ascii=False))
    except Exception as error:
        code = str(error) if str(error) in {
            "input_size_exceeded", "body_size_exceeded", "html_depth_exceeded",
            "invalid_input", "invalid_pmid", "invalid_expected_doi", "unsupported_format",
        } else "document_parse_failed"
        sys.stdout.write(json.dumps({**result(reason=code), "error": code}))
        sys.exit(1)


if __name__ == "__main__":
    main()
