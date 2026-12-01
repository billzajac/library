"""Reproduce the chapter-ranking experiment from local Git objects and model files."""
import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory


HERE = Path(__file__).resolve().parent
LIBRARY = HERE.parents[2]
BOOK_INDEX = [
    "app/data/search/index.json",
    "app/data/search/library.json",
    "app/data/search/vecs.bin",
]


def extract(repo, revision, paths, destination):
    for path in paths:
        target = destination / path
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("wb") as output:
            subprocess.run(["git", "-C", repo, "cat-file", "blob", f"{revision}:{path}"],
                           stdout=output, check=True)


def verify(path, expected):
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    if actual != expected:
        raise SystemExit(f"{path.name}: expected SHA-256 {expected}, got {actual}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", required=True, type=Path,
                        help="directory holding bge-int8.onnx and bge-tokenizer.json")
    parser.add_argument("--library", type=Path, default=LIBRARY)
    parser.add_argument("--yijing", type=Path, default=LIBRARY.parent / "book-of-changes")
    parser.add_argument("--tao", type=Path, default=LIBRARY.parent / "tao-of-power")
    parser.add_argument("--gate", action="store_true",
                        help="check the offline candidate against the accepted six-run baseline and chapter orders")
    parser.add_argument("--abstention", action="store_true",
                        help="enable abstention, report held-out controls and golden preservation, and run --gate")
    args = parser.parse_args()
    models = args.models.resolve()
    for line in (HERE / "SHA256SUMS").read_text().splitlines():
        checksum, filename = line.split()
        verify(models / filename, checksum)

    with TemporaryDirectory() as directory:
        work = Path(directory)
        extract(args.yijing, "231dd32714d9abc81d855f8fc9c03e38e45c9374", [
            *BOOK_INDEX, "app/js/core/search.js", "app/js/core/search-view.js",
            "app/js/core/ui.js", "app/js/core/track.js",
        ], work / "book-of-changes")
        extract(args.tao, "e66a46eebe71d100fb61f9fc668c2768c826fb82", [
            *BOOK_INDEX, "app/js/search-core.js",
        ], work / "tao-of-power")
        extract(args.library, "a14356fc2aa3036fa433d9866f60e5e598149a6f", [
            "site/model/potion-r29k-256-q4.json", "site/model/potion-r29k-256-q4.bin",
            "site/search/books.json", "site/search/core.js", "site/search/data.js",
            "eval/golden/yijing.json", "eval/golden/tao.json", "scripts/eval/metrics.mjs",
        ], work / "library")
        (work / "package.json").write_text('{"type":"module"}')
        for filename in ("prepare.mjs", "probes.json", "scores.mjs"):
            shutil.copyfile(HERE / filename, work / filename)

        mode = ["--abstention"] if args.abstention else []
        if args.abstention:
            controls = HERE / "abstention-controls.json"
            verify(controls, "7fdbc422cb3c6326ab1e7c372c554ad89f2b47355c1565a6e986deee5c2f034e")
            shutil.copyfile(controls, work / controls.name)
        subprocess.run(["node", "prepare.mjs", *mode], cwd=work, check=True)
        verify(work / "pool.json", "58bd9a9c2a6e18bfc3afbc20cb3a462c230aa620ef68f36d2e315cef53285585")
        if args.abstention:
            verify(work / "control-pool.json", "853a49c665ec4f1df210ee343dca37e60c83376c597c89d8d4366109764c180f")
        subprocess.run([sys.executable, "-B", HERE / "rank.py", models, *mode], cwd=work, check=True,
                       stdout=subprocess.DEVNULL if args.gate and not args.abstention else None)
        score = ["node", "scores.mjs", *mode]
        if args.gate or args.abstention:
            # Overlay the accepted evaluation rules after preparing the original corpus and queries.
            extract(args.library, "d2209b8dbb5c514478e8cf4f7795b78633685a46", [
                "scripts/eval-search.mjs", "scripts/eval/metrics.mjs", "eval/baseline.json",
                "eval/golden/yijing.json", "eval/golden/tao.json",
            ], work / "library")
            with (work / "published.json").open("wb") as published:
                subprocess.run(["node", "library/scripts/eval-search.mjs", "--json"],
                               cwd=work, stdout=published, check=True)
            score.append("--gate")
        return subprocess.run(score, cwd=work).returncode


if __name__ == "__main__":
    sys.exit(main())
