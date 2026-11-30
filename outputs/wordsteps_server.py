"""Local WordSteps server and DeepSeek API proxy."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import sys
import threading
import urllib.error
import urllib.request
import webbrowser
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile
from wordsteps_docx import vocabulary_docx
from wordsteps_import import MAX_FILE_BYTES, office_rows

HERE = Path(__file__).resolve().parent
PAGE = HERE / "wordsteps.html"
PORT = 8765
STATIC_FILES = {
    "/": (PAGE, "text/html"),
    "/wordsteps.html": (PAGE, "text/html"),
    "/wordsteps.css": (HERE / "wordsteps.css", "text/css"),
    "/wordsteps.js": (HERE / "wordsteps.js", "text/javascript"),
}


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def request_study_content(self, api_key, request_body):
        request = urllib.request.Request(
            "https://api.deepseek.com/chat/completions",
            data=json.dumps(request_body, ensure_ascii=False).encode("utf-8"),
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            method="POST",
        )
        usage = {}
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                result = json.loads(response.read().decode("utf-8"))
            usage = result.get("usage", {})
            parsed = json.loads(result["choices"][0]["message"]["content"])
            parsed["_usage"] = usage
            self.send_json(200, parsed)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            try:
                message = json.loads(detail).get("error", {}).get("message", detail)
            except json.JSONDecodeError:
                message = detail
            self.send_json(502, {"error": f"DeepSeek 返回错误（HTTP {exc.code}）：{message[:500]}"})
        except (urllib.error.URLError, TimeoutError) as exc:
            self.send_json(502, {"error": f"无法连接 DeepSeek：{exc}"})
        except (json.JSONDecodeError, KeyError, IndexError, TypeError, AttributeError) as exc:
            self.send_json(502, {"error": f"DeepSeek 返回内容无法解析：{exc}", "_usage": usage})

    def do_GET(self):
        asset = STATIC_FILES.get(self.path)
        if asset is None:
            self.send_error(404)
            return
        path, content_type = asset
        try:
            raw = path.read_bytes()
        except FileNotFoundError:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", f"{content_type}; charset=utf-8")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        host = self.headers.get("Host", "")
        origin = self.headers.get("Origin")
        if host != f"127.0.0.1:{PORT}" or origin not in (None, "http://" + host):
            self.send_json(403, {"error": "请从词间本地学习页面发起请求。"})
            return
        if self.path == "/export/vocabulary.docx":
            self.do_export_docx()
            return
        if self.path in ("/import/xlsx", "/import/docx"):
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= MAX_FILE_BYTES:
                    raise ValueError("请选择 12 MB 以内的词表文件。")
                rows = office_rows(self.rfile.read(size), self.path.rsplit("/", 1)[-1])
            except (BadZipFile, KeyError, ParseError, RuntimeError):
                self.send_json(400, {"error": "无法读取此 Office 文件，请确认扩展名正确且文件未加密。"})
            except ValueError as exc:
                self.send_json(400, {"error": str(exc)})
            else:
                self.send_json(200, {"rows": rows})
            return
        if self.path == "/api/passage":
            self.do_passage()
            return
        if self.path == "/api/repair-list":
            self.do_repair_list()
            return
        if self.path == "/api/repair-and-generate":
            self.do_repair_and_generate()
            return
        if self.path == "/api/translate":
            self.do_translate()
            return
        if self.path != "/api/generate":
            self.send_error(404)
            return
        api_key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
        if not api_key:
            self.send_json(503, {"error": "请在词间启动窗口设置 DeepSeek 密钥后重试。"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > 20000:
                raise ValueError("请求内容为空或过大。")
            body = json.loads(self.rfile.read(size))
            words = body.get("words")
            if not isinstance(words, list) or not words or len(words) > 8:
                raise ValueError("每次请提交 1 至 8 个单词。")
            words = [str(w).strip()[:100] for w in words if str(w).strip()]
            if not words:
                raise ValueError("没有收到有效单词。")
        except (ValueError, json.JSONDecodeError) as exc:
            self.send_json(400, {"error": str(exc)})
            return

        system_prompt = (
            "You are an expert English vocabulary teacher for Chinese-speaking learners. "
            "For every supplied English word, generate accurate, concise study content. "
            "Give a common General American IPA transcription between slashes; list the 1-3 most common senses and their parts of speech in Chinese, including common different parts of speech (for example book: n. 书; v. 预订); do not list rare senses; "
            "a clear simple-English definition; exactly two natural English example sentences and a faithful Chinese translation for each; "
            "when the headword has distinct common senses or parts of speech, make the two examples demonstrate different senses/usages; "
            "the part of speech in English (such as noun or verb) "
            "and Chinese; plus 3 or 4 useful common collocations, each with a concise Chinese translation. "
            "Use the first sense as the primary meaning and also return all common senses in the senses array. "
            "Return valid JSON only, using this format: "
            "{\"items\":[{\"word\":\"...\",\"phonetic\":\"...\",\"part_of_speech\":\"noun\","
            "\"category\":\"名词\",\"meaning\":\"书\",\"senses\":[{\"part_of_speech\":\"n.\",\"meaning\":\"书\"},{\"part_of_speech\":\"v.\",\"meaning\":\"预订\"}],\"definition\":\"...\","
            "\"collocations\":[{\"phrase\":\"business consultant\",\"meaning\":\"商业顾问\"}],"
            "\"examples\":[{\"sentence\":\"We finally reached a compromise.\",\"translation\":\"我们最终达成了妥协。\"},"
            "{\"sentence\":\"We should never compromise the quality of our research.\",\"translation\":\"我们绝不应该牺牲研究质量。\"}]}]}. Include exactly one item for each input word "
            "and preserve only the clean headword spelling, never include part-of-speech markers, backticks, list labels, or translations in the word field."
        )
        user_prompt = "Generate learning content for these English words: " + json.dumps(words, ensure_ascii=False)
        request_body = {
            "model": "deepseek-flash", "thinking": {"type": "disabled"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "response_format": {"type": "json_object"},
            "max_tokens": 4096,
        }
        self.request_study_content(api_key, request_body)

    def do_export_docx(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 32 * 1024 * 1024:
                raise ValueError("词表为空或文件过大。")
            payload = json.loads(self.rfile.read(size))
            words = payload["words"]
            if not isinstance(words, list) or not words or not all(
                isinstance(word, dict) and isinstance(word.get("word"), str) for word in words
            ):
                raise ValueError("词表中没有可导出的词条。")
            document = vocabulary_docx(str(payload.get("name") or ""), words, set(payload.get("starred") or []))
        except (ValueError, TypeError, KeyError) as exc:
            self.send_json(400, {"error": str(exc)})
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        self.send_header("Content-Disposition", 'attachment; filename="vocabulary.docx"')
        self.send_header("Content-Length", str(len(document)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(document)

    def do_passage(self):
        key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
        if not key:
            self.send_json(503, {"error": "请在词间启动窗口设置 DeepSeek 密钥后重试。"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 64000:
                raise ValueError("所选词汇过多，请分组生成。")
            body = json.loads(self.rfile.read(size))
            words = body["words"]
            if not isinstance(words, list) or not words or not all(
                isinstance(word, str) and 0 < len(word.strip()) <= 120 for word in words
            ):
                raise ValueError("请选择有效词汇。")
        except (ValueError, TypeError, KeyError) as exc:
            self.send_json(400, {"error": str(exc)})
            return
        instructions = (
            "Write one coherent, natural short English passage for a language learner. "
            "Use EVERY supplied word or phrase naturally in the prose. Common grammatical "
            "inflections count: noun plurals, verb tense and participle forms, and comparative "
            "or superlative degrees. Use the same lexeme, not a synonym or a derived word. "
            "Keep the words of supplied phrases together. "
            "Use previously_missing terms verbatim on retry. Do not append a word list. "
            "Return JSON with a paragraphs array. Each item has en (one English paragraph) "
            "and zh (a faithful natural Simplified Chinese translation of exactly that paragraph)."
        )
        inputs = {"words": words, "previously_missing": body.get("missing", [])}
        if "original" in body:
            original = body["original"]
            if not isinstance(original, list) or not original or not all(isinstance(p, str) and p.strip() for p in original):
                self.send_json(400, {"error": "原文段落无效。"})
                return
            instructions = ("Translate the supplied English paragraphs into Simplified Chinese. "
                            "Return JSON with a translations array of strings in the same order, one per paragraph.")
            inputs = {"original": original}
        self.request_study_content(key, {
            "model": "deepseek-flash", "thinking": {"type": "disabled"},
            "messages": [
                {"role": "system", "content": instructions},
                {"role": "user", "content": json.dumps(inputs, ensure_ascii=False)},
            ],
            "response_format": {"type": "json_object"},
            "max_tokens": min(8192, 1024 + 96 * len(words)),
        })

    def do_repair_list(self):
        api_key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
        if not api_key:
            self.send_json(503, {"error": "请在词间启动窗口设置 DeepSeek 密钥后重试。"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > 20000:
                raise ValueError("请求内容为空或过大。")
            body = json.loads(self.rfile.read(size))
            entries = body.get("entries")
            if not isinstance(entries, list) or not entries or len(entries) > 20:
                raise ValueError("每次请提交 1 至 20 条待校正词条。")
            entries = [{"index": int(e["index"]), "text": str(e["text"]).strip()[:120]} for e in entries]
        except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
            self.send_json(400, {"error": str(exc)})
            return

        system = (
            "You clean OCR/imported English vocabulary lists. For every indexed row, decide if it is a real English "
            "headword or useful English vocabulary phrase. Reject titles, column labels, explanations, and fragments, "
            "including 'English Vocabulary Test List' and 'Word Part of Speech'. Correct OCR noise and strip trailing "
            "POS artifacts: 'device `t noun' becomes 'device'; 'marginalised `t adjective' becomes 'marginalised'. "
            "Never substitute a different word based on a nearby definition. Preserve the exact input index. "
            "Return one compact JSON item per input row, with is_vocabulary boolean and clean English headword only. "
            "No translations or learning explanations. JSON format: {\"items\":[{\"index\":0,"
            "\"is_vocabulary\":true,\"word\":\"device\"}]}"
        )
        request_body = {"model": "deepseek-flash", "thinking": {"type": "disabled"}, "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": json.dumps(entries, ensure_ascii=False)},
        ], "response_format": {"type": "json_object"}, "max_tokens": 2048}
        self.request_study_content(api_key, request_body)

    def do_repair_and_generate(self):
        api_key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
        if not api_key:
            self.send_json(503, {"error": "请在词间启动窗口设置 DeepSeek 密钥后重试。"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > 20000:
                raise ValueError("请求内容为空或过大。")
            body = json.loads(self.rfile.read(size))
            entries = body.get("entries")
            if not isinstance(entries, list) or not entries or len(entries) > 8:
                raise ValueError("每次请提交 1 至 8 条词表内容。")
            entries = [{"index": int(e["index"]), "text": str(e["text"]).strip()[:120]} for e in entries]
        except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
            self.send_json(400, {"error": str(exc)})
            return

        system_prompt = (
            "You are repairing OCR/imported English vocabulary rows for a Chinese learner. "
            "For each input row, decide whether it is a real English word or useful vocabulary phrase. "
            "Reject headings, labels, source notes, and table headers such as 'English Vocabulary Test List' "
            "or 'Word Part of Speech'. Remove OCR debris and appended part-of-speech text from real entries: "
            "for example 'bread `t noun' means the headword is bread, and 'device `t noun' means device. "
            "Do not match a word to another similar word. Preserve each input index exactly. "
            "For valid entries, generate accurate General American IPA and list 1-3 common senses with their parts of speech and concise Chinese dictionary meanings, including common different parts of speech (book: n. 书; v. 预订; do not put '名词' in the meaning). Use the first sense as primary part_of_speech and meaning. Do not include rare senses. A simple English definition, "
            "3 useful collocations with Chinese meanings, and exactly two natural example sentences with Chinese translations. "
            "When the word has distinct common senses or parts of speech, demonstrate different senses/usages across the two examples. "
            "Also give a concise usage note in Chinese, 2-4 word-family forms, 2-4 synonyms, 1-3 antonyms when they exist, and a short memory tip in Chinese. "
            "Every word-family, synonym, and antonym entry MUST be an object with the English word, its part of speech, and a concise Chinese dictionary meaning. "
            "Return JSON only in this format: {\"items\":[{\"index\":0,\"is_vocabulary\":true,"
            "\"word\":\"bread\",\"phonetic\":\"/bred/\",\"part_of_speech\":\"noun\","
            "\"category\":\"名词\",\"meaning\":\"面包\",\"senses\":[{\"part_of_speech\":\"n.\",\"meaning\":\"面包\"}],\"definition\":\"...\","
            "\"collocations\":[{\"phrase\":\"a slice of bread\",\"meaning\":\"一片面包\"}],"
            "\"examples\":[{\"sentence\":\"...\",\"translation\":\"...\"},{\"sentence\":\"...\",\"translation\":\"...\"}],"
            "\"usage_note\":\"...\","
            "\"word_family\":[{\"word\":\"compel\",\"part_of_speech\":\"v.\",\"meaning\":\"强迫；迫使\"}],"
            "\"synonyms\":[{\"word\":\"persuasive\",\"part_of_speech\":\"adj.\",\"meaning\":\"有说服力的\"}],"
            "\"antonyms\":[{\"word\":\"unconvincing\",\"part_of_speech\":\"adj.\",\"meaning\":\"没有说服力的\"}],"
            "\"memory_tip\":\"...\"}]}. Return one item for every input index."
        )
        user_prompt = "Repair and generate content for these indexed rows: " + json.dumps(entries, ensure_ascii=False)
        request_body = {
            "model": "deepseek-flash", "thinking": {"type": "disabled"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "response_format": {"type": "json_object"},
            "max_tokens": 4096,
        }
        self.request_study_content(api_key, request_body)

    def do_translate(self):
        api_key = os.environ.get("DEEPSEEK_API_KEY", "").strip()
        if not api_key:
            self.send_json(503, {"error": "请在词间启动窗口设置 DeepSeek 密钥后重试。"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > 20000:
                raise ValueError("请求内容为空或过大。")
            body = json.loads(self.rfile.read(size))
            entries = body.get("entries")
            if not isinstance(entries, list) or not entries or len(entries) > 8:
                raise ValueError("每次请提交 1 至 8 个单词。")
            entries = [{"index": int(e["index"]), "word": str(e["word"]).strip()[:120]} for e in entries]
        except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
            self.send_json(400, {"error": str(exc)})
            return
        system = (
            "Translate English vocabulary into accurate concise Chinese dictionary meanings for learners. "
            "For each indexed English headword return its index, 1-3 common senses as objects each with part_of_speech and Chinese meaning, including common different parts of speech (book: n. 书; v. 预订). Do not include rare senses. Also use the first sense for primary part_of_speech and meaning. "
            "Use English part-of-speech abbreviations such as n., v., adj., adv., not Chinese labels in part_of_speech. "
            "Do not change or reorder indices. Return JSON only: {\"items\":[{\"index\":0,\"word\":\"book\","
            "\"part_of_speech\":\"n.\",\"meaning\":\"书\",\"senses\":[{\"part_of_speech\":\"n.\",\"meaning\":\"书\"},{\"part_of_speech\":\"v.\",\"meaning\":\"预订\"}],\"category\":\"名词\"}]}."
        )
        request_body = {"model": "deepseek-flash", "thinking": {"type": "disabled"}, "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": json.dumps(entries, ensure_ascii=False)},
        ], "response_format": {"type": "json_object"}, "max_tokens": 2048}
        self.request_study_content(api_key, request_body)

    def log_message(self, fmt, *args):
        # Keep request logs free of prompt content and credentials.
        super().log_message(fmt, *args)


if __name__ == "__main__":
    address = ("127.0.0.1", PORT)
    url = f"http://127.0.0.1:{PORT}"
    server = ThreadingHTTPServer(address, Handler)
    if len(sys.argv) == 3 and sys.argv[1] == "--ready-file":
        Path(sys.argv[2]).touch()
    else:
        print(f"WordSteps 已启动： {url}")
        print("关闭此窗口即可停止。")
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
