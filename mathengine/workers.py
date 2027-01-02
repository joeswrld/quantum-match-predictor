"""Batches across CPU processes, with a checkpoint file so a stopped job resumes. One machine only."""
import json, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from mathengine import core

def _batch(args):
    m, size, seed, index = args
    out = core.simulate(m, size, seed=[seed, index])
    return index, {k: round(v["p"] * size) for k, v in out.items()}

def run(m, runs, path, batch=5_000_000, seed=7, workers=2, stop_after=None):
    job = {"runs": runs, "batch": batch, "seed": seed, "matrix_sum": float((m * np.arange(m.size).reshape(m.shape)).sum())}
    state = {"job": job, "done": {}}
    if os.path.exists(path):
        with open(path) as f:
            state = json.load(f)
        if state["job"] != job:
            raise ValueError("checkpoint belongs to a different job")
    todo = [(m, min(batch, runs - i * batch), seed, i) for i in range((runs + batch - 1) // batch)
            if str(i) not in state["done"]][:stop_after]
    with ProcessPoolExecutor(workers) as pool:
        for index, counts in pool.map(_batch, todo):
            state["done"][str(index)] = counts
            with open(path + ".tmp", "w") as f:
                json.dump(state, f)
            os.replace(path + ".tmp", path)  # a crash cannot leave half a checkpoint
    done = sum(min(batch, runs - int(i) * batch) for i in state["done"])
    totals = {k: sum(c[k] for c in state["done"].values()) for k in next(iter(state["done"].values()))}
    return {"completed": done, "finished": done == runs, "p": {k: v / done for k, v in totals.items()}}
