"""Build an editable Word vocabulary handout using Python's standard library."""
from io import BytesIO
import re
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile


W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
ET.register_namespace("w", W)


def node(parent, tag, **attrs):
    return ET.SubElement(parent, f"{{{W}}}{tag}", {f"{{{W}}}{k}": v for k, v in attrs.items()})


def paragraph(parent, text, style="Normal", label=""):
    p = node(parent, "p")
    node(node(p, "pPr"), "pStyle", val=style)
    for index, part in enumerate([label + "  ", text] if label else [text]):
        run = node(p, "r")
        if label and index == 0:
            node(node(run, "rPr"), "b")
        lines = re.sub(r"[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\U00010000-\U0010FFFF]", "", part).splitlines()
        for i, line in enumerate(lines):
            if i:
                node(run, "br")
            t = node(run, "t")
            t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
            t.text = line


def values(item, *keys):
    if isinstance(item, str):
        return item.strip()
    if not isinstance(item, dict):
        return ""
    return "  ".join(dict.fromkeys(str(item[k]).strip() for k in keys if item.get(k)))


def styles_xml():
    root = ET.Element(f"{{{W}}}styles")
    specs = [
        ("Normal", "Normal", 22, "30332F", 0, 65),
        ("Title", "Title", 48, "000000", 0, 145),
        ("Heading1", "heading 1", 34, "000000", 280, 70),
        ("Meta", "Vocabulary metadata", 20, "5C655E", 0, 95),
        ("Section", "Vocabulary section", 22, "000000", 125, 45),
        ("Indented", "Vocabulary detail", 22, "30332F", 0, 45),
    ]
    for ident, name, size, color, before, after in specs:
        style = node(root, "style", type="paragraph", styleId=ident)
        node(style, "name", val=name)
        if ident != "Normal":
            node(style, "basedOn", val="Normal")
        props = node(style, "pPr")
        if ident in ("Title", "Heading1", "Section"):
            node(props, "keepNext")
        node(props, "spacing", before=str(before), after=str(after), line="300", lineRule="auto")
        if ident == "Heading1":
            node(props, "outlineLvl", val="0")
        if ident == "Indented":
            node(props, "ind", left="260")
        run = node(style, "rPr")
        font = "Georgia" if ident == "Heading1" else "Calibri"
        node(run, "rFonts", ascii=font, hAnsi=font, eastAsia="Microsoft YaHei")
        if ident in ("Title", "Heading1", "Section"):
            node(run, "b")
        node(run, "color", val=color)
        node(run, "sz", val=str(size))
    return root


def append_entry(body, word, number, starred):
    headword = word["word"].strip()
    paragraph(body, f"{number:02d}  {headword}", "Heading1")
    meta = values(word, "phonetic", "part_of_speech", "category")
    if headword in starred:
        meta = "  ·  ".join(filter(None, [meta, "重点词"]))
    if meta:
        paragraph(body, meta, "Meta")

    def group(label, lines):
        lines = list(dict.fromkeys(line for line in lines if line))
        if lines:
            paragraph(body, label, "Section")
            for line in lines:
                paragraph(body, line, "Indented")

    senses = [values(item, "part_of_speech", "meaning", "definition") for item in word.get("senses") or []]
    meaning = values(word, "meaning")
    if meaning and not any(
        values(item, "meaning") == meaning for item in word.get("senses") or []
    ):
        senses.append(meaning)
    group("中文释义", senses)
    for key, label in (("definition", "英文释义"), ("usage_note", "使用说明"), ("memory_tip", "记忆提示")):
        if text := values(word, key):
            paragraph(body, text, label=label)
    collocations = word.get("collocations") or []
    if isinstance(collocations, str):
        collocations = collocations.splitlines()
    group("常见搭配", (values(item, "phrase", "meaning", "translation") for item in collocations))

    examples = []
    for item in [*(word.get("examples") or []), {"sentence": word.get("example"), "translation": word.get("translation")}]:
        english = values(item, "sentence", "example")
        chinese = values(item, "translation") if isinstance(item, dict) else ""
        pair = "\n".join(filter(None, (english, chinese)))
        if pair:
            examples.append(pair)
    group("例句与译文", examples)
    for key, label in (("word_family", "同根词与派生词"), ("synonyms", "近义词"), ("antonyms", "反义词")):
        group(label, (values(item, "word", "headword", "part_of_speech", "pos", "meaning", "translation")
                      for item in word.get(key) or []))


def vocabulary_docx(name, words, starred):
    root = ET.Element(f"{{{W}}}document")
    body = node(root, "body")
    project = re.sub(r"[^\w\s]", " ", name).strip()
    paragraph(body, f"{project} 英语词汇表" if project else "英语词汇表", "Title")
    paragraph(body, f"共 {len(words)} 个词条", "Meta")
    for number, word in enumerate(words, 1):
        append_entry(body, word, number, starred)
    section = node(body, "sectPr")
    node(section, "pgSz", w="11906", h="16838")
    node(section, "pgMar", top="1134", bottom="1134", left="1276", right="1276",
         header="600", footer="600", gutter="0")

    buffer = BytesIO()
    with ZipFile(buffer, "w", ZIP_DEFLATED) as doc:
        doc.writestr("[Content_Types].xml", """<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>""")
        for path, target, kind in (("_rels/.rels", "word/document.xml", "officeDocument"),
                                   ("word/_rels/document.xml.rels", "styles.xml", "styles")):
            doc.writestr(path, f"""<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}" Target="{target}"/>
</Relationships>""")
        doc.writestr("word/document.xml", ET.tostring(root, encoding="utf-8", xml_declaration=True))
        doc.writestr("word/styles.xml", ET.tostring(styles_xml(), encoding="utf-8", xml_declaration=True))
    return buffer.getvalue()
