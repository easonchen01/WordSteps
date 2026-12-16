"""Build the local Android APK with Google Android SDK build-tools and a JDK."""
import ast
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "android"
WORK = ROOT / "work"
TOOLS = WORK / "android-tools"
RELEASE = ROOT / "release"


def find_tool(name):
    found = next(TOOLS.rglob(name), None)
    if not found:
        raise SystemExit(f"Missing {name} under {TOOLS}")
    return found


def prompts():
    server = ast.parse((ROOT / "outputs/wordsteps_server.py").read_text(encoding="utf-8"))
    names = {
        "do_repair_and_generate": ("repair-and-generate", "system_prompt"),
        "do_repair_list": ("repair-list", "system"),
        "do_passage": ("passage", "instructions"),
    }
    out = {}
    for fn in ast.walk(server):
        if not isinstance(fn, ast.FunctionDef) or fn.name not in names:
            continue
        label, variable = names[fn.name]
        values = [node.value.value for node in ast.walk(fn)
                  if isinstance(node, ast.Assign) and isinstance(node.value, ast.Constant)
                  and any(isinstance(t, ast.Name) and t.id == variable for t in node.targets)]
        out[label] = values[0]
        if label == "passage":
            out["translate-passage"] = values[1]
    for label, prompt in out.items():
        if "json" not in prompt.lower():
            raise ValueError(f"{label}: JSON output requires an explicit JSON instruction")
    return json.dumps(out, ensure_ascii=False)


def main():
    jdk_path = os.environ.get("WORDSTEPS_JDK") or os.environ.get("JAVA_HOME")
    if not jdk_path:
        raise SystemExit("Set WORDSTEPS_JDK or JAVA_HOME to the JDK directory.")
    jdk = Path(jdk_path)
    java = jdk / "bin/java.exe"
    javac = jdk / "bin/javac.exe"
    keytool = jdk / "bin/keytool.exe"
    android_jar = find_tool("android.jar")
    aapt = find_tool("aapt2.exe")
    align = find_tool("zipalign.exe")
    d8 = find_tool("d8.jar")
    signer = find_tool("apksigner.jar")
    password = "wordsteps-local-build"
    key = WORK / "android-local-signing.p12"

    def run(*args):
        subprocess.run(list(map(str, args)), check=True)

    RELEASE.mkdir(exist_ok=True)
    if not key.exists():
        run(keytool, "-genkeypair", "-storetype", "PKCS12", "-keystore", key, "-storepass", password,
            "-alias", "wordsteps", "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
            "-dname", "CN=WordSteps Local Release")
    with tempfile.TemporaryDirectory(prefix="wordsteps-android-", dir=WORK) as folder:
        stage = Path(folder)
        assets, classes, dex = (stage / name for name in ("assets", "classes", "dex"))
        for directory in (assets, classes, dex):
            directory.mkdir()
        for name in ("wordsteps.html", "wordsteps.css", "wordsteps.js"):
            shutil.copyfile(ROOT / "outputs" / name, assets / name)
        page = assets / "wordsteps.html"
        html = page.read_text(encoding="utf-8")
        html = html.replace('<script defer src="wordsteps.js"></script>',
                            '<script defer src="mobile.js"></script>\n<script defer src="wordsteps.js"></script>')
        page.write_text(html, encoding="utf-8")
        css = assets / "wordsteps.css"
        css.write_text(css.read_text(encoding="utf-8") + "\n" +
                       (ANDROID / "mobile.css").read_text(encoding="utf-8"), encoding="utf-8")
        shutil.copyfile(ANDROID / "mobile.js", assets / "mobile.js")
        (assets / "prompts.json").write_text(prompts(), encoding="utf-8")

        run(javac, "-encoding", "UTF-8", "--release", "8", "-classpath", android_jar,
            "-d", classes, *sorted((ANDROID / "src").glob("*.java")))
        jar = stage / "classes.jar"
        with ZipFile(jar, "w", ZIP_DEFLATED) as archive:
            for compiled in classes.rglob("*.class"):
                archive.write(compiled, compiled.relative_to(classes).as_posix())
        run(java, "-cp", d8, "com.android.tools.r8.D8", "--lib", android_jar,
            "--min-api", "26", "--output", dex, jar)
        resources, unsigned, aligned = (stage / name for name in ("res.zip", "unsigned.apk", "aligned.apk"))
        run(aapt, "compile", "--dir", ANDROID / "res", "-o", resources)
        run(aapt, "link", "-o", unsigned, "--manifest", ANDROID / "AndroidManifest.xml",
            "-I", android_jar, "-A", assets, resources)
        with ZipFile(unsigned, "a", ZIP_DEFLATED) as archive:
            archive.write(dex / "classes.dex", "classes.dex")
        run(align, "-f", "-p", "4", unsigned, aligned)
        output = RELEASE / "WordSteps-Android.apk"
        signed = stage / "signed.apk"
        run(java, "-jar", signer, "sign", "--ks", key, "--ks-pass", f"pass:{password}",
            "--ks-key-alias", "wordsteps", "--v4-signing-enabled", "false", "--out", signed, aligned)
        run(java, "-jar", signer, "verify", "--verbose", signed)
        shutil.copy2(signed, output)
        print(output)


if __name__ == "__main__":
    main()
