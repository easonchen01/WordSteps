"""Build the self-contained Windows x64 release using the current CPython runtime."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
PYTHON = Path(sys.base_prefix)
COMPILER = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
APP_FILES = ("wordsteps.html", "wordsteps.css", "wordsteps.js", "wordsteps_server.py",
             "wordsteps_docx.py", "wordsteps_import.py")
PORTABLE_PORT = 8766
SKIP = {"__pycache__", "site-packages", "test", "tests", "ensurepip", "idlelib", "tkinter", "turtledemo"}
EXTENSIONS = (
    "_sqlite3.pyd", "sqlite3.dll",
    "_socket.pyd", "select.pyd", "_ssl.pyd", "_hashlib.pyd", "_decimal.pyd", "_queue.pyd",
    "_elementtree.pyd", "pyexpat.pyd", "unicodedata.pyd", "_bz2.pyd", "_lzma.pyd",
    "libcrypto-3.dll", "libssl-3.dll",
)


def build_payload(path):
    with ZipFile(path, "w", ZIP_DEFLATED) as zip_file:
        notice = ROOT / "work" / "windows-runtime-notices.rst"
        zip_file.write(notice, notice.name)
        for pattern in ("python.exe", "python*.dll", "vcruntime*.dll", "LICENSE.txt"):
            for item in PYTHON.glob(pattern):
                zip_file.write(item, item.name)
        for name in EXTENSIONS:
            zip_file.write(PYTHON / "DLLs" / name, f"DLLs/{name}")
        for item in (PYTHON / "Lib").rglob("*"):
            relative = item.relative_to(PYTHON)
            if item.suffix == ".py" and not SKIP.intersection(relative.parts):
                zip_file.write(item, relative.as_posix())
        for name in (*APP_FILES, "desktop_storage.js"):
            file = ROOT / "outputs" / name
            if name == "wordsteps.js":
                script = file.read_text(encoding="utf-8")
                script = script.replace("wordsteps.v1", "wordsteps.portable.v1")
                script = script.replace("wordsteps.usage.session.v1", "wordsteps.portable.usage.session.v1")
                zip_file.writestr(name, script)
            elif name == "wordsteps_server.py":
                server = file.read_text(encoding="utf-8")
                zip_file.writestr(name, server.replace("PORT = 8765", f"PORT = {PORTABLE_PORT}"))
            else:
                zip_file.write(file, name)


def main():
    release = ROOT / "release"
    release.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix="wordsteps-build-", dir=ROOT / "work") as directory:
        staging = Path(directory)
        archive = staging / "payload.zip"
        build_payload(archive)
        binary = staging / "WordSteps.exe"
        subprocess.run([
            str(COMPILER), "/nologo", "/codepage:65001", "/target:winexe", "/platform:x64", "/optimize+",
            f"/out:{binary}", f"/resource:{archive},WordSteps.Payload",
            "/reference:System.Drawing.dll", "/reference:System.Windows.Forms.dll",
            "/reference:System.IO.Compression.dll", "/reference:System.IO.Compression.FileSystem.dll",
            "/reference:System.Security.dll", str(ROOT / "work" / "WordStepsLauncher.cs"),
        ], check=True)
        shutil.copy2(binary, release / binary.name)
    print(release / "WordSteps.exe")


if __name__ == "__main__":
    main()
