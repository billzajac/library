"""Local abstention for the chapter-ranking branch. See abstention-controls.json."""
from collections import defaultdict

import numpy as np


class AbstentionGate:
    def __init__(self, rows, document_ids, vectors, embed_question, calibration):
        by_class = {
            label: np.stack([embed_question(text) for text in calibration[label]])
            for label in ('answer', 'empty')
        }
        centers = [by_class[label].mean(axis=0) for label in ('answer', 'empty')]
        positive, negative = [center / np.linalg.norm(center) for center in centers]
        self.direction = positive - negative

        # positions in the quantized vector array, whose order follows document_ids
        self.positions = {
            surface: np.array([
                pos for pos, doc in enumerate(document_ids) if rows[doc]['n']
                and (surface == 'library' or rows[doc]['b'] == surface)
            ], dtype=np.intp)
            for surface in ('yijing', 'tao', 'library')
        }
        calibration_scores = [
            np.einsum('ij,j->i', vectors, question)
            for question in by_class['empty']
        ]
        self.cutoffs = {
            surface: max(float(scores[indices].max()) for scores in calibration_scores)
            for surface, indices in self.positions.items()
        }

    def accepts(self, vector, scores, surface):
        if np.dot(vector, self.direction) >= 0:
            return True
        best_similarity = float(scores[self.positions[surface]].max())
        return best_similarity > self.cutoffs[surface]


def report_controls(controls, rank_question):
    outcomes = defaultdict(list)
    password_counts = {}
    for control in controls:
        _, result = rank_question(control)
        for surface in ("book", "library"):
            reader = control["target"] if surface == "book" else "library/" + control["target"]
            label = control["label"]
            shown = len(result[surface])
            outcomes[reader, control["split"], label].append(bool(shown) == (label == "answer"))
            if control["q"] == "how do I reset my email password?":
                password_counts[reader] = shown

    print("Held-out controls labelled for the two-book collection: shown / answerable, empty / unrelated")
    preserved = True
    for reader in ("yijing", "library/yijing", "tao", "library/tao"):
        for split in ("ordinary", "overlap", "final"):
            answer = outcomes[reader, split, "answer"]
            empty = outcomes[reader, split, "empty"]
            print(f"{reader} {split}: {sum(answer)}/{len(answer)} shown, {sum(empty)}/{len(empty)} empty")
            if not all(answer):
                preserved = False
        print(f"{reader} password reset: {password_counts[reader]} results")
    return preserved and all(count == 0 for count in password_counts.values())
