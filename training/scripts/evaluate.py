#!/usr/bin/env python3
"""Avalia um modelo servido localmente (Ollama ou OpenAI-compatível) num JSONL {"prompt","expected"}."""
import argparse
import json
import os
import re
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from _common import fail, read_jsonl  # noqa: E402


def ask(backend, host, model, prompt, timeout):
    if backend == "ollama":
        url, body = f"{host}/api/chat", {"model": model, "messages": [{"role": "user", "content": prompt}], "stream": False}
    else:
        url, body = f"{host}/v1/chat/completions", {"model": model, "messages": [{"role": "user", "content": prompt}], "stream": False}
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        j = json.load(r)
    text = j["message"]["content"] if backend == "ollama" else j["choices"][0]["message"]["content"]
    return re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()


def norm(s):
    return " ".join(s.casefold().split())


def main(argv=None):
    p = argparse.ArgumentParser(prog="evaluate.py")
    p.add_argument("dataset"); p.add_argument("--model", required=True)
    p.add_argument("--backend", choices=["ollama", "openai"], default="ollama")
    p.add_argument("--host", default="http://127.0.0.1:11434"); p.add_argument("--timeout", type=float, default=120)
    p.add_argument("--min-score", type=float, default=None, help="falha (exit 1) se exact_match ficar abaixo")
    p.add_argument("--out", default=None)
    a = p.parse_args(argv)
    rows = [(n, o) for n, o in read_jsonl(a.dataset)]
    items = []
    for n, o in rows:
        if not isinstance(o, dict) or not isinstance(o.get("prompt"), str) or not isinstance(o.get("expected"), str):
            fail(f"{a.dataset}:{n}: esperado objeto com prompt e expected (strings)")
        items.append(o)
    if not items:
        fail("dataset vazio")
    exact = contains = errors = 0
    detail = []
    for o in items:
        try:
            got = ask(a.backend, a.host.rstrip("/"), a.model, o["prompt"], a.timeout)
        except Exception as e:  # noqa: BLE001 - erro de rede/formato conta como falha do item
            errors += 1
            detail.append({"prompt": o["prompt"], "error": str(e)})
            continue
        e_ok, c_ok = norm(got) == norm(o["expected"]), norm(o["expected"]) in norm(got)
        exact += e_ok
        contains += c_ok
        detail.append({"prompt": o["prompt"], "expected": o["expected"], "got": got, "exact": e_ok, "contains": c_ok})
    n = len(items)
    summary = {"n": n, "exact_match": exact / n, "contains": contains / n, "erros": errors}
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            json.dump({"summary": summary, "items": detail}, f, ensure_ascii=False, indent=2)
    print(json.dumps(summary, ensure_ascii=False))
    if errors == n:
        fail("todas as requisições falharam (servidor acessível?)", 3)
    return 1 if a.min_score is not None and summary["exact_match"] < a.min_score else 0


if __name__ == "__main__":
    sys.exit(main())
