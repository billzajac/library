"""Score a local snapshot with BGE and compare the two chapter orders."""
import json
from pathlib import Path
import sys

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer


def read(path):
    return json.loads(Path(path).read_text())


pool = read("pool.json")
rows = pool["rows"]
models = Path(sys.argv[1])
tokenizer = Tokenizer.from_file(str(models / "bge-tokenizer.json"))
tokenizer.enable_truncation(max_length=160)
tokenizer.enable_padding()

options = ort.SessionOptions()
options.intra_op_num_threads = 4
options.inter_op_num_threads = 1
session = ort.InferenceSession(models / "bge-int8.onnx", sess_options=options, providers=["CPUExecutionProvider"])
features = {"input_ids": "ids", "attention_mask": "attention_mask", "token_type_ids": "type_ids"}


def encode(texts):
    # Keep offline document batches deterministic. A reader query is encoded on its own.
    order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
    vectors = [None] * len(texts)
    for offset in range(0, len(order), 16):
        ids = order[offset:offset + 16]
        encoded = tokenizer.encode_batch([texts[i] for i in ids])
        inputs = {
            node.name: np.asarray([getattr(e, features[node.name]) for e in encoded], dtype=np.int64)
            for node in session.get_inputs()
        }
        first_tokens = session.run(None, inputs)[0][:, 0, :]
        for i, vector in zip(ids, first_tokens):
            vectors[i] = vector / np.linalg.norm(vector)
    return np.stack(vectors)


def chapter_results(scores, document_ids, book):
    groups = {}
    for score, i in zip(scores, document_ids):
        row = rows[i]
        if row["n"]:
            groups.setdefault((row["b"], row["n"]), []).append((score, i))

    chapters = []
    for group in groups.values():
        strongest = sorted(group, reverse=True)[:3]
        mean = sum(score for score, _ in strongest) / len(strongest)
        chapters.append((mean, strongest[0][1]))
    ranked = [i for _, i in sorted(chapters, reverse=True)]
    per_book = {b: [i for i in ranked if rows[i]["b"] == b][:40] for b in ("tao", "yijing")}
    selected = set(per_book["tao"][:10] + per_book["yijing"][:10])
    for i in ranked:
        if len(selected) == 40:
            break
        selected.add(i)
    return per_book[book], [i for i in ranked if i in selected]


def paired_ranks(ids):
    order = list(dict.fromkeys((rows[i]["b"], rows[i]["n"]) for i in ids if rows[i]["n"]))
    return [order.index(("yijing", n)) + 1 if ("yijing", n) in order else None for n in (35, 36)]


def embed_question(text):
    return encode(["Represent this sentence for searching relevant passages: " + text])[0]


def rank_question(query):
    target = query["target"]
    if query["run"]:
        vector = embed_question(query["q"])
        scores = np.einsum("ij,j->i", vectors, vector)
        assert np.isfinite(scores).all()
        book, library = chapter_results(scores, valid, target)
    else:
        book, library = query["defaultBook"], query["defaultAll"]
    original = {"query": query["q"], "target": target, "book": book, "library": library}
    if gate is None or not query["run"]:
        return original, original
    filtered = {**original,
                "book": book if gate.accepts(vector, scores, target) else [],
                "library": library if gate.accepts(vector, scores, "library") else []}
    return original, filtered


valid = [i for i, r in enumerate(rows) if any("a" <= c <= "z" for c in r["text"])]
vectors = encode([rows[i]["text"] for i in valid])
vectors = np.round(vectors * 127).clip(-127, 127).astype(np.int8).astype(np.float32) / 127
gate = None
if "--abstention" in sys.argv[2:]:
    from abstention import AbstentionGate, report_controls
    calibration = read("abstention-controls.json")["calibration"]
    gate = AbstentionGate(rows, valid, vectors, embed_question, calibration)

output = []
ungated = []
for q in pool["queries"]:
    original, result = rank_question(q)
    if gate is None and q["q"] in pool["probes"]:
        print(q["q"], paired_ranks(result["book"]), paired_ranks(result["library"]))
    output.append(result)
    ungated.append(original)
Path("candidate.json").write_text(json.dumps(output))

if gate is not None:
    controls_pass = report_controls(read("control-pool.json"), rank_question)
    Path("abstention-audit.json").write_text(json.dumps({"ungated": ungated, "controlsPass": controls_pass}))
else:
    # The original trial ran this control through the semantic branch.
    unrelated = "how do I reset my email password?"
    _, result = rank_question({"q": unrelated, "target": "yijing", "run": True})
    print("Off-topic control", repr(unrelated), "result counts", len(result["book"]), len(result["library"]))
