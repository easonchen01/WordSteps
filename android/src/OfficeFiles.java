package com.wordsteps.study;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;
import java.util.zip.*;
import javax.xml.parsers.DocumentBuilderFactory;
import org.json.*;
import org.w3c.dom.*;

final class OfficeFiles {
    private static final int MAX_XML = 48 * 1024 * 1024;
    private static final String W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    private static final String REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

    static JSONArray read(byte[] contents, boolean excel) throws Exception {
        Map<String,byte[]> parts = new HashMap<>();
        int remaining = MAX_XML;
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(contents))) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null;) {
                byte[] bytes = MainActivity.readBytes(zip, remaining);
                remaining -= bytes.length;
                String name = entry.getName();
                if (name.equals("word/document.xml") || name.equals("xl/workbook.xml")
                    || name.equals("xl/_rels/workbook.xml.rels") || name.equals("xl/sharedStrings.xml")
                    || name.startsWith("xl/worksheets/") && name.endsWith(".xml")) parts.put(name, bytes);
            }
        }
        JSONArray rows = excel ? readExcel(parts) : readWord(xml(parts.get("word/document.xml")));
        if (rows.length() > 10000 || rows.toString().length() > 2_000_000)
            throw new IOException("词表过大，请拆分后导入。");
        return rows;
    }

    private static Document xml(byte[] data) throws Exception {
        if (data == null) throw new IOException("无法读取 Office 文档，请检查文件格式。");
        String markup = new String(data, StandardCharsets.UTF_8).replace("\u0000", "");
        if (markup.toUpperCase(Locale.ROOT).contains("<!DOCTYPE"))
            throw new IOException("此文档包含不支持的 XML 声明。");
        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
        factory.setNamespaceAware(true);
        return factory.newDocumentBuilder().parse(new ByteArrayInputStream(data));
    }

    private static List<Element> elements(Node owner, String name) {
        List<Element> found = new ArrayList<>();
        for (Node node = owner.getFirstChild(); node != null; node = node.getNextSibling())
            if (node instanceof Element && name.equals(node.getLocalName())) found.add((Element) node);
        return found;
    }

    private static String text(Element node, String tag) {
        if (node == null) return "";
        NodeList parts = node.getElementsByTagNameNS("*", "*");
        StringBuilder result = new StringBuilder();
        for (int i=0; i<parts.getLength(); ++i) {
            Node part = parts.item(i);
            String name = part.getLocalName();
            if (tag.equals(name)) result.append(part.getTextContent());
            else if (W.equals(part.getNamespaceURI())) {
                if ("br".equals(name) || "cr".equals(name)) result.append('\n');
                if ("tab".equals(name)) result.append('\t');
            }
        }
        return result.toString().trim();
    }

    private static JSONArray readWord(Document document) {
        Element body = (Element) document.getElementsByTagNameNS(W, "body").item(0);
        JSONArray tables = new JSONArray(), words = new JSONArray(), headings = new JSONArray();
        if (body == null) return words;
        for (Element table : elements(body, "tbl")) {
            for (Element row : elements(table, "tr")) {
                JSONArray cells = new JSONArray();
                for (Element cell : elements(row, "tc")) {
                    List<String> lines = new ArrayList<>();
                    for (Element p : elements(cell, "p")) lines.add(text(p, "t"));
                    cells.put(String.join("\n", lines).trim());
                }
                if (cells.length() > 0) tables.put(cells);
            }
        }
        if (tables.length() > 0) return tables;
        boolean wordsteps = false;
        Pattern numbered = Pattern.compile("^\\d+\\s+(.+)$");
        for (Element paragraph : elements(body, "p")) {
            String line = text(paragraph, "t");
            if (line.isEmpty()) continue;
            Element style = (Element) paragraph.getElementsByTagNameNS(W, "pStyle").item(0);
            String kind = style == null ? "" : style.getAttributeNS(W, "val");
            if (kind.equals("Title") && line.endsWith("英语词汇表")) wordsteps = true;
            Matcher match = numbered.matcher(line);
            if (kind.equals("Heading1") && match.matches()) headings.put(new JSONArray().put(match.group(1)));
            if (!kind.startsWith("Heading") && !kind.endsWith("Title") && !kind.equals("Subtitle")) {
                for (String segment : line.split("\\r?\\n")) {
                    String value = segment.replaceFirst("^\\s*(?:[-•▪]\\s+|\\d+[.)、]\\s*)", "").trim();
                    if (!value.isEmpty()) words.put(new JSONArray().put(value));
                }
            }
        }
        return wordsteps && headings.length() > 0 ? headings : words;
    }

    private static JSONArray readExcel(Map<String,byte[]> parts) throws Exception {
        Document workbook = xml(parts.get("xl/workbook.xml"));
        Document relationships = xml(parts.get("xl/_rels/workbook.xml.rels"));
        Map<String,String> paths = new HashMap<>();
        for (Element relation : elements(relationships.getDocumentElement(), "Relationship")) {
            if (!relation.getAttribute("Type").endsWith("/worksheet") || relation.getAttribute("TargetMode").equals("External")) continue;
            String target = relation.getAttribute("Target");
            paths.put(relation.getAttribute("Id"), target.startsWith("/") ? target.substring(1) : "xl/" + target);
        }
        List<String> strings = new ArrayList<>();
        if (parts.containsKey("xl/sharedStrings.xml"))
            for (Element value : elements(xml(parts.get("xl/sharedStrings.xml")).getDocumentElement(), "si"))
                strings.add(text(value, "t"));
        NodeList sheets = workbook.getElementsByTagNameNS("*", "sheet");
        for (int i=0; i<sheets.getLength(); i++) {
            Element sheet = (Element) sheets.item(i);
            if (sheet.getAttribute("state").endsWith("idden")) continue;
            byte[] bytes = parts.get(paths.get(sheet.getAttributeNS(REL, "id")));
            if (bytes == null) continue;
            JSONArray rows = new JSONArray();
            NodeList source = xml(bytes).getElementsByTagNameNS("*", "row");
            for (int j=0; j<source.getLength(); j++) {
                JSONArray row = new JSONArray();
                boolean hasText = false;
                for (Element cell : elements(source.item(j), "c")) {
                    String ref = cell.getAttribute("r");
                    int column = 0, digits = 0;
                    while (digits < ref.length() && ref.charAt(digits) >= 'A' && ref.charAt(digits) <= 'Z')
                        column = column * 26 + ref.charAt(digits++) - 'A' + 1;
                    column = digits == 0 ? row.length() : column - 1;
                    if (column < 0 || column >= 256) continue;
                    String value = text(cell, "v");
                    switch (cell.getAttribute("t")) {
                        case "inlineStr": value = text(cell, "t"); break;
                        case "e": value = ""; break;
                        case "s":
                            try { value = strings.get(Integer.parseInt(value)); }
                            catch (IndexOutOfBoundsException | NumberFormatException error) { value = ""; }
                    }
                    if (!value.isEmpty()) {
                        while (row.length() < column) row.put("");
                        row.put(column, value);
                        hasText = true;
                    }
                }
                if (hasText) rows.put(row);
            }
            if (rows.length() > 0) return rows;
        }
        return new JSONArray();
    }

    private static String xmlText(String value) {
        return value.replaceAll("[\\p{Cc}&&[^\\t\\r\\n]]", "")
            .replace("&","&amp;").replace("<","&lt;").replace(">","&gt;");
    }

    private static void p(StringBuilder body, String value, int size, boolean bold, boolean keepNext) {
        p(body, value, size, bold, keepNext, "");
    }

    private static void p(StringBuilder body, String value, int size, boolean bold, boolean keepNext, String style) {
        if (value.isEmpty()) return;
        body.append("<w:p><w:pPr>");
        if (!style.isEmpty()) body.append("<w:pStyle w:val=\"").append(style).append("\"/>");
        if (keepNext) body.append("<w:keepNext/>");
        body.append("<w:spacing w:after=\"110\" w:line=\"300\" w:lineRule=\"auto\"/></w:pPr><w:r><w:rPr>");
        if (bold) body.append("<w:b/>");
        body.append("<w:sz w:val=\"").append(size).append("\"/></w:rPr>");
        String[] lines = value.split("\\R", -1);
        for (int i=0; i<lines.length; i++) {
            if (i > 0) body.append("<w:br/>");
            body.append("<w:t xml:space=\"preserve\">").append(xmlText(lines[i])).append("</w:t>");
        }
        body.append("</w:r></w:p>");
    }

    private static String fields(JSONObject row, String... keys) {
        Set<String> values = new LinkedHashSet<>();
        for (String key : keys) {
            String value = row.optString(key, "").trim();
            if (!value.isEmpty()) values.add(value);
        }
        return String.join("  ", values);
    }

    static byte[] write(JSONObject project) throws Exception {
        StringBuilder body = new StringBuilder("<w:document xmlns:w=\"" + W + "\"><w:body>");
        JSONArray words = project.getJSONArray("words");
        Set<String> starred = new HashSet<>();
        JSONArray stars = project.optJSONArray("starred");
        for (int i=0; stars != null && i<stars.length(); ++i) starred.add(stars.optString(i));
        p(body, project.optString("name","我的词库") + " 英语词汇表", 46, true, true, "Title");
        p(body, "共 " + words.length() + " 个词条", 22, false, true);
        String[][] groups = {
            {"senses","常见义项","part_of_speech","meaning","definition"},
            {"collocations","常见搭配","phrase","meaning","translation"},
            {"examples","例句与译文","sentence","example","translation"},
            {"word_family","同根词与派生词","word","headword","part_of_speech","pos","meaning","translation"},
            {"synonyms","近义词","word","headword","part_of_speech","pos","meaning","translation"},
            {"antonyms","反义词","word","headword","part_of_speech","pos","meaning","translation"}
        };
        for (int i=0; i<words.length(); ++i) {
            JSONObject entry = words.getJSONObject(i);
            String word = entry.getString("word");
            p(body, (i+1) + "  " + word, 34, true, true, "Heading1");
            p(body, fields(entry,"phonetic","part_of_speech","category") + (starred.contains(word) ? "  ★ 重点词" : ""), 20, false, true);
            p(body, fields(entry,"meaning"), 22, false, false);
            p(body, fields(entry,"definition"), 22, false, false);
            for (String[] group : groups) {
                JSONArray items = entry.optJSONArray(group[0]);
                if (items == null || items.length()==0) continue;
                p(body, group[1], 22, true, true);
                for (int j=0; j<items.length(); ++j) {
                    Object item = items.opt(j);
                    p(body, item instanceof JSONObject ? fields((JSONObject)item, Arrays.copyOfRange(group,2,group.length))
                        : item instanceof String ? (String)item : "", 22, false, false);
                }
            }
            if (entry.optJSONArray("examples") == null || entry.optJSONArray("examples").length() == 0)
                p(body, fields(entry,"example","translation"), 22, false, false);
            if (entry.opt("collocations") instanceof String) p(body, fields(entry,"collocations"), 22, false, false);
            p(body, fields(entry,"usage_note"), 22, false, false);
            p(body, fields(entry,"memory_tip"), 22, false, false);
        }
        body.append("<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:bottom=\"1134\" w:left=\"1276\" w:right=\"1276\" w:header=\"600\" w:footer=\"600\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>");
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(output)) {
            part(zip,"[Content_Types].xml","<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>");
            part(zip,"_rels/.rels","<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Target=\"word/document.xml\" Type=\"" + REL + "/officeDocument\"/></Relationships>");
            part(zip,"word/document.xml",body.toString());
        }
        return output.toByteArray();
    }

    private static void part(ZipOutputStream zip, String name, String text) throws IOException {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(text.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
    }
}
