#!/usr/bin/env python3
"""Valida um adaptador PEFT/LoRA e grava neuron_manifest.json (nome, base, SHA-256 dos arquivos)."""
import argparse
import hashlib
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from _common import fail  # noqa: E402

WEIGHTS = ("adapter_model.safetensors", "adapter_model.bin")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def build_manifest(d, name):
    cfg_path = os.path.join(d, "adapter_config.json")
    if not os.path.isfile(cfg_path):
        fail("adapter_config.json ausente (não é um adaptador PEFT)")
    with open(cfg_path, encoding="utf-8") as f:
        cfg = json.load(f)
    if str(cfg.get("peft_type", "")).upper() != "LORA":
        fail(f"peft_type={cfg.get('peft_type')!r}; só LoRA é suportado")
    base = cfg.get("base_model_name_or_path")
    if not base:
        fail("adapter_config.json sem base_model_name_or_path")
    w = next((x for x in WEIGHTS if os.path.isfile(os.path.join(d, x))), None)
    if not w:
        fail("pesos do adaptador ausentes (adapter_model.safetensors ou .bin)")
    files = {n: sha256(os.path.join(d, n)) for n in ("adapter_config.json", w)}
    return {"name": name, "base_model": base, "peft_type": "LORA", "rank": cfg.get("r"), "weights": w, "sha256": files, "created_at": time.strftime("%Y-%m-%dT%H:%M:%S")}


def main(argv=None):
    p = argparse.ArgumentParser(prog="export_adapter.py")
    p.add_argument("adapter_dir"); p.add_argument("--name", default=None)
    a = p.parse_args(argv)
    if not os.path.isdir(a.adapter_dir):
        fail(f"diretório não encontrado: {a.adapter_dir}")
    m = build_manifest(a.adapter_dir, a.name or os.path.basename(os.path.abspath(a.adapter_dir)))
    with open(os.path.join(a.adapter_dir, "neuron_manifest.json"), "w", encoding="utf-8") as f:
        json.dump(m, f, ensure_ascii=False, indent=2)
    print(json.dumps(m, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
