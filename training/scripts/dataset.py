#!/usr/bin/env python3
"""Preparação de datasets JSONL: validate | prepare (normaliza, deduplica, embaralha e divide)."""
import argparse
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _common import DataError, fail, normalize, read_jsonl  # noqa: E402


def cmd_validate(a):
    rows = read_jsonl(a.input)
    errors, ok = [], 0
    for n, obj in rows:
        try:
            normalize(obj)
            ok += 1
        except DataError as e:
            errors.append((n, str(e)))
    for n, e in errors[: a.max_errors]:
        print(f"linha {n}: {e}", file=sys.stderr)
    print(json.dumps({"total": len(rows), "validas": ok, "invalidas": len(errors)}, ensure_ascii=False))
    return 0 if not errors and rows else 1


def cmd_prepare(a):
    if not 0 < a.val_ratio < 1:
        fail("--val-ratio deve estar entre 0 e 1", 2)
    seen, items, dropped = set(), [], 0
    for path in a.input:
        for n, obj in read_jsonl(path):
            try:
                msgs = normalize(obj)
            except DataError as e:
                if a.strict:
                    fail(f"{path}:{n}: {e}")
                dropped += 1
                continue
            key = json.dumps(msgs, ensure_ascii=False, sort_keys=True)
            if key in seen:
                dropped += 1
                continue
            seen.add(key)
            items.append(msgs)
    if len(items) < 2:
        fail("menos de 2 exemplos válidos após a limpeza")
    random.Random(a.seed).shuffle(items)
    n_val = max(1, int(len(items) * a.val_ratio))
    val, train = items[:n_val], items[n_val:]
    os.makedirs(a.out, exist_ok=True)
    outs = {name: os.path.join(a.out, f"{name}.jsonl") for name in ("train", "val")}
    if not a.force and any(os.path.exists(p) for p in outs.values()):
        fail(f"{a.out} já contém train/val; use --force para sobrescrever")
    for name, data in (("train", train), ("val", val)):
        with open(outs[name], "w", encoding="utf-8") as f:
            for m in data:
                f.write(json.dumps({"messages": m}, ensure_ascii=False) + "\n")
    stats = {"train": len(train), "val": len(val), "descartadas": dropped, "seed": a.seed}
    with open(os.path.join(a.out, "stats.json"), "w", encoding="utf-8") as f:
        json.dump(stats, f, ensure_ascii=False, indent=2)
    print(json.dumps(stats, ensure_ascii=False))
    return 0


def main(argv=None):
    p = argparse.ArgumentParser(prog="dataset.py")
    sp = p.add_subparsers(dest="cmd", required=True)
    v = sp.add_parser("validate"); v.add_argument("input"); v.add_argument("--max-errors", type=int, default=20); v.set_defaults(f=cmd_validate)
    q = sp.add_parser("prepare"); q.add_argument("input", nargs="+"); q.add_argument("--out", required=True)
    q.add_argument("--val-ratio", type=float, default=0.1); q.add_argument("--seed", type=int, default=42)
    q.add_argument("--strict", action="store_true"); q.add_argument("--force", action="store_true"); q.set_defaults(f=cmd_prepare)
    a = p.parse_args(argv)
    return a.f(a)


if __name__ == "__main__":
    sys.exit(main())
