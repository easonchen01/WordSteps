"""Read vocabulary rows from Office Open XML documents without Office installed."""
from io import BytesIO
import posixpath
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile


W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
MAX_FILE_BYTES = 12 * 1024 * 1024
MAX_XML_BYTES = 48 * 1024 * 1024
MAX_ROWS = 10000


def read_xml(package, path):
    info = package.getinfo(path)
    if info.file_size > MAX_XML_BYTES:
        raise ValueError("文档内容过大，请拆分后导入。")
    raw = package.read(info)
    if b"<!DOCTYPE" in raw.replace(b"\x00", b"").upper():
        raise ValueError("文件包含不受支持的 XML 声明。")
    return ET.fromstring(raw)


def word_text(paragraph):
    parts = []
    for node in paragraph.iter():
        if node.tag == W + "t":
            parts.append(node.text or "")
        elif node.tag in (W + "tab", W + "br"):
            parts.append("\t" if node.tag.endswith("}tab") else "\n")
    return "".join(parts)


def docx_rows(package):
    body = read_xml(package, "word/document.xml").find(W + "body")
    if body is None:
        return []
    paragraphs = []
    for p in body.findall(W + "p"):
        style = p.find(f"{W}pPr/{W}pStyle")
        paragraphs.append((style.get(W + "val", "") if style is not None else "", word_text(p).strip()))
    # WordSteps handouts use numbered Heading1 paragraphs for headwords.
    if any(style == "Title" and text.endswith("英语词汇表") for style, text in paragraphs):
        headings = [match.group(1) for style, text in paragraphs if style == "Heading1"
                    if (match := re.fullmatch(r"\d+\s+(.+)", text))]
        if headings:
            return [[word] for word in headings]
    tables = [
        ["\n".join(word_text(p) for p in cell.findall(W + "p")).strip() for cell in row.findall(W + "tc")]
        for table in body.findall(W + "tbl") for row in table.findall(W + "tr")
    ]
    if any(any(row) for row in tables):
        return tables
    return [
        [re.sub(r"^\s*(?:[-•▪]\s+|\d+[.)、]\s*)", "", line).strip()]
        for style, text in paragraphs if not style.casefold().startswith(("heading", "title", "subtitle"))
        for line in text.splitlines() if line.strip()
    ]


def string_value(node):
    return "".join(t.text or "" for t in node.findall(S + "t")) + "".join(
        t.text or "" for t in node.findall(f"{S}r/{S}t")
    )


def worksheet_rows(root, strings):
    rows = []
    for row in root.findall(f"{S}sheetData/{S}row"):
        columns = []
        for cell in row.findall(S + "c"):
            ref = re.match("[A-Z]{1,3}", cell.get("r", ""))
            column = len(columns)
            if ref:
                column = 0
                for char in ref.group():
                    column = column * 26 + ord(char) - ord("A") + 1
                column -= 1
            if column >= 256:
                continue
            kind = cell.get("t")
            value = cell.findtext(S + "v", "")
            if kind == "s":
                value = strings[int(value)] if value.isdecimal() and int(value) < len(strings) else ""
            elif kind == "inlineStr":
                inline = cell.find(S + "is")
                value = string_value(inline) if inline is not None else ""
            elif kind == "e":
                value = ""
            if value.strip():
                columns.extend([""] * max(0, column + 1 - len(columns)))
                columns[column] = value.strip()
        if columns:
            rows.append(columns)
        if len(rows) > MAX_ROWS:
            raise ValueError("词表超过 10000 行，请拆分后导入。")
    return rows


def xlsx_rows(package):
    workbook = read_xml(package, "xl/workbook.xml")
    relationships = read_xml(package, "xl/_rels/workbook.xml.rels")
    sheets = {r.get("Id"): r.get("Target") for r in relationships
              if (r.get("Type") or "").endswith("/worksheet") and r.get("TargetMode") != "External"}
    strings = []
    if "xl/sharedStrings.xml" in package.namelist():
        strings = [string_value(node) for node in read_xml(package, "xl/sharedStrings.xml").findall(S + "si")]
    for sheet in workbook.findall(f"{S}sheets/{S}sheet"):
        target = sheets.get(sheet.get(R + "id"))
        if not target or sheet.get("state") in ("hidden", "veryHidden"):
            continue
        path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else posixpath.join("xl", target))
        if not path.startswith("xl/"):
            continue
        rows = worksheet_rows(read_xml(package, path), strings)
        if rows:
            return rows
    return []


def office_rows(raw, file_format):
    with ZipFile(BytesIO(raw)) as package:
        if sum(info.file_size for info in package.infolist()) > MAX_XML_BYTES:
            raise ValueError("文档解压后过大，请拆分后导入。")
        rows = xlsx_rows(package) if file_format == "xlsx" else docx_rows(package)
    rows = [row for row in rows if any(row)]
    if len(rows) > MAX_ROWS or sum(len(cell) for row in rows for cell in row) > 2_000_000:
        raise ValueError("词表内容过大，请拆分后导入。")
    return rows
