#!/usr/bin/env python3
"""Converte um modelo HF para GGUF e quantiza usando as ferramentas do llama.cpp (convert_hf_to_gguf.py e llama-quantize)."""
import argparse
import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _common import fail  # noqa: E402


def run(cmd, dry):
    # llama.cpp's native quantizer is normally an executable, but accepting a
    # Python wrapper makes the same pipeline portable to Windows and testing.
    if cmd[0].lower().endswith(".py"):
        cmd = [sys.executable, *cmd]
    print("$ " + " ".join(cmd))
    if dry:
        return
    r = subprocess.run(cmd)
    if r.returncode != 0:
        fail(f"comando falhou (código {r.returncode}): {cmd[0]}", 5)


def main(argv=None):
    p = argparse.ArgumentParser(prog="quantize.py")
    p.add_argument("model_dir"); p.add_argument("--out", required=True, help="arquivo .gguf quantizado de saída")
    p.add_argument("--type", default="Q4_K_M"); p.add_argument("--llama-cpp-dir", required=True)
    p.add_argument("--quantize-bin", default=None); p.add_argument("--dry-run", action="store_true")
    a = p.parse_args(argv)
    if not os.path.isdir(a.model_dir):
        fail(f"modelo não encontrado: {a.model_dir}")
    if os.path.exists(a.out):
        fail(f"{a.out} já existe; não sobrescrevo")
    convert = os.path.join(a.llama_cpp_dir, "convert_hf_to_gguf.py")
    if not os.path.isfile(convert):
        fail(f"convert_hf_to_gguf.py não encontrado em {a.llama_cpp_dir}")
    qbin = a.quantize_bin or shutil.which("llama-quantize") or os.path.join(a.llama_cpp_dir, "build", "bin", "llama-quantize")
    if not (os.path.isfile(qbin) and (os.access(qbin, os.X_OK) or qbin.lower().endswith(".py"))):
        fail(f"llama-quantize não encontrado/executável ({qbin}); compile o llama.cpp ou use --quantize-bin")
    f16 = a.out + ".f16.tmp.gguf"
    run([sys.executable, convert, a.model_dir, "--outfile", f16, "--outtype", "f16"], a.dry_run)
    run([qbin, f16, a.out, a.type], a.dry_run)
    if not a.dry_run:
        os.remove(f16)
        print(f"GGUF quantizado: {a.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
