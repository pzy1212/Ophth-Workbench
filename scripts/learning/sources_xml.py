"""Parse API-delivered JATS XML without DTD/entity expansion or network access.

Input is one XML article on stdin; output is normalized JSON. No source data is
written to disk. The caller controls size, timeout, PMCID, and license acceptance.
"""
import json
import re
import sys
import xml.etree.ElementTree as ET


def inline_text(element):
    """Keep scientific superscripts/subscripts in the canonical quote text."""
    content = (element.text or "") + "".join(
        inline_text(child) + (child.tail or "") for child in element
    )
    if element.tag in ("sup", "sub"):
        value = re.sub(r"\s+", " ", content).strip()
        if not value:
            return ""
        # A plain itertext() silently changes 10<sup>4</sup> into 104 and
        # mg kg<sup>-1</sup> into mg kg-1. Keep an explicit, readable marker;
        # parentheses make compound indices unambiguous. The same canonical
        # text is supplied to generation and used for exact quote validation.
        marker = "^" if element.tag == "sup" else "_"
        return marker + (value if re.fullmatch(r"[+\-−]?[A-Za-z0-9]+", value) else f"({value})")
    return content


def text(element):
    if element is None:
        return ""
    return re.sub(r"\s+", " ", inline_text(element)).strip()


def hrefs(element):
    if element is None:
        return []
    return [value for child in element.iter() for key, value in child.attrib.items()
            if key.rsplit("}", 1)[-1] == "href"]


def license_data(element):
    if element is None:
        return []
    return [{"statement": text(item), "urls": hrefs(item), "type": item.get("license-type", "")}
            for item in element.findall(".//license")]


def parse(raw):
    if len(raw) > 12 * 1024 * 1024 or re.search(br"<!ENTITY\s", raw, re.I):
        raise ValueError("unsafe_xml")
    root = ET.fromstring(raw)
    # Preserve attributes, but namespace-free local names give stable JATS paths
    # for both direct Europe PMC XML and the PMC OAI metadata envelope.
    for element in root.iter():
        element.tag = element.tag.rsplit("}", 1)[-1]
    article = root if root.tag == "article" else root.find(".//article")
    if article is None:
        raise ValueError("article_missing")
    meta = article.find("./front/article-meta")
    if meta is None:
        raise ValueError("metadata_missing")
    ids = {item.get("pub-id-type", ""): text(item) for item in meta.findall("article-id")}
    title = text(meta.find("./title-group/article-title"))
    dates = []
    for date in meta.findall("pub-date"):
        year, month, day = text(date.find("year")), text(date.find("month")), text(date.find("day"))
        if re.fullmatch(r"\d{4}", year):
            value = year
            if month.isdigit() and 1 <= int(month) <= 12:
                value += "-" + month.zfill(2)
                if day.isdigit() and 1 <= int(day) <= 31:
                    value += "-" + day.zfill(2)
            dates.append({"date": value, "type": date.get("pub-type", date.get("publication-format", ""))})
    sections = []
    figures = []
    paths = {article: "/article"}
    for parent in article.iter():
        counts = {}
        for child in parent:
            counts[child.tag] = counts.get(child.tag, 0) + 1
            paths[child] = f"{paths[parent]}/{child.tag}[{counts[child.tag]}]"

    def append_section(element, heading):
        if element.tag == "table-wrap":
            rows = [" | ".join(text(cell) for cell in row if cell.tag in ("th", "td"))
                    for row in element.findall(".//tr")]
            content = "\n".join(filter(None, [text(element.find("label")), text(element.find("caption")), *rows,
                                              text(element.find("table-wrap-foot"))]))
        else:
            content = text(element)
        if content:
            sections.append({"id": f"section-{len(sections) + 1:04d}", "title": heading,
                             "text": content, "locator": "jats:" + paths[element],
                             "originalId": element.get("id")})

    def walk(element, heading):
        if element.tag == "sec":
            local_title = text(element.find("title"))
            if local_title:
                heading = f"{heading} / {local_title}" if heading else local_title
        if element.tag in ("fig", "fig-group", "ref-list"):
            return
        if element.tag in ("p", "table-wrap", "disp-formula"):
            append_section(element, heading or "Body")
            return
        for child in element:
            if child.tag not in ("title", "label", "caption"):
                walk(child, heading)

    for abstract in meta.findall("abstract"):
        walk(abstract, text(abstract.find("title")) or "Abstract")
    body = article.find("body")
    if body is not None:
        walk(body, "")
    for figure in article.findall(".//fig"):
        caption = figure.find("caption")
        credit = " ".join(text(item) for item in figure.findall(".//attrib"))
        figures.append({"id": figure.get("id") or f"figure-{len(figures) + 1:04d}",
                        "title": text(figure.find("label")) or text(caption.find("title") if caption is not None else None),
                        "caption": text(caption), "credit": credit or None,
                        "sourceLocator": "jats:" + paths[figure],
                        "licenses": license_data(figure), "graphicHrefs": list(dict.fromkeys(
                            value for graphic in figure.findall(".//graphic")
                            if graphic.get("content-type") != "thumb" for value in hrefs(graphic)))})
    retraction_markers = [article.get("article-type", ""), title]
    for element in meta.iter():
        if element.tag in ("related-article", "custom-meta", "notes"):
            retraction_markers.extend([element.get("related-article-type", ""), element.get("notes-type", ""), text(element)])
    authors = [" ".join(filter(None, [text(item.find("name/given-names")), text(item.find("name/surname"))]))
               for item in meta.findall(".//contrib[@contrib-type='author']")]
    return {"title": title, "ids": ids, "dates": dates, "authors": list(filter(None, authors)),
            "copyright": text(meta.find("permissions/copyright-statement")) or None,
            "language": article.get("{http://www.w3.org/XML/1998/namespace}lang"),
            "licenses": license_data(meta.find("permissions")),
            "retractionMarkers": retraction_markers, "sections": sections, "figures": figures}


try:
    output = parse(sys.stdin.buffer.read(12 * 1024 * 1024 + 1))
    sys.stdout.write(json.dumps(output, ensure_ascii=False))
except Exception:
    # Never echo publication passages or XML snippets in errors.
    sys.stderr.write("Cannot parse safe full-text XML.\n")
    sys.exit(1)
