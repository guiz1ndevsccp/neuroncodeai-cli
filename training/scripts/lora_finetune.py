#!/usr/bin/env python3
"""
LoRA/PEFT sobre um modelo base do Hugging Face. Treina SOMENTE o adaptador: os pesos originais nunca são alterados.
Execução em primeiro plano. Recusa máquinas sem recursos mínimos (use --allow-cpu para forçar).
Dependências (torch, transformers, peft) só são importadas no treino real; --dry-run não precisa delas.
"""
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
from _common import DataError, fail, normalize, read_jsonl  # noqa: E402

EXIT_MISSING_DEPS = 3


def inside(child, parent):
    c, p = os.path.realpath(child), os.path.realpath(parent)
    return c == p or c.startswith(p + os.sep)


def ram_gb():
    if os.name == "nt":
        try:
            import ctypes
            class MemoryStatus(ctypes.Structure):
                _fields_ = [("length", ctypes.c_ulong), ("memory_load", ctypes.c_ulong),
                            ("total_phys", ctypes.c_ulonglong), ("avail_phys", ctypes.c_ulonglong),
                            ("total_page", ctypes.c_ulonglong), ("avail_page", ctypes.c_ulonglong),
                            ("total_virtual", ctypes.c_ulonglong), ("avail_virtual", ctypes.c_ulonglong),
                            ("avail_extended", ctypes.c_ulonglong)]
            status = MemoryStatus()
            status.length = ctypes.sizeof(status)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
                return status.total_phys / 1024 ** 3
        except (AttributeError, OSError, TypeError):
            pass
    try:
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 1024 ** 3
    except (ValueError, OSError, AttributeError):
        return None


def check_output(out, base):
    if os.path.isdir(base) and inside(out, base):
        fail("--out está dentro do modelo base: o treino não pode tocar nos pesos originais")
    if os.path.exists(out) and os.listdir(out):
        fail(f"{out} já existe e não está vazio; escolha um diretório novo (nada é sobrescrito)")


def load_dataset_rows(path):
    msgs = []
    for n, obj in read_jsonl(path):
        try:
            msgs.append(normalize(obj))
        except DataError as e:
            fail(f"{path}:{n}: {e}")
    if not msgs:
        fail("dataset vazio")
    return msgs


def main(argv=None):
    p = argparse.ArgumentParser(prog="lora_finetune.py")
    p.add_argument("--base", required=True, help="id HF ou diretório local do modelo base")
    p.add_argument("--dataset", required=True); p.add_argument("--out", required=True)
    p.add_argument("--epochs", type=float, default=1.0); p.add_argument("--lr", type=float, default=2e-4)
    p.add_argument("--rank", type=int, default=8); p.add_argument("--alpha", type=int, default=16); p.add_argument("--dropout", type=float, default=0.05)
    p.add_argument("--target-modules", default="q_proj,k_proj,v_proj,o_proj")
    p.add_argument("--batch-size", type=int, default=1); p.add_argument("--grad-accum", type=int, default=8)
    p.add_argument("--max-len", type=int, default=1024)
    p.add_argument("--allow-cpu", action="store_true"); p.add_argument("--dry-run", action="store_true")
    a = p.parse_args(argv)

    check_output(a.out, a.base)
    rows = load_dataset_rows(a.dataset)
    plan = {"base": a.base, "exemplos": len(rows), "lora": {"r": a.rank, "alpha": a.alpha, "dropout": a.dropout, "target_modules": a.target_modules.split(",")},
            "epochs": a.epochs, "lr": a.lr, "max_len": a.max_len, "ram_gb": ram_gb()}
    if a.dry_run:
        print(json.dumps({"dry_run": True, **plan}, ensure_ascii=False))
        return 0

    try:
        import torch  # noqa: WPS433
        from peft import LoraConfig, get_peft_model
        from transformers import AutoModelForCausalLM, AutoTokenizer, DataCollatorForLanguageModeling, Trainer, TrainingArguments
    except ImportError as e:
        print(f"erro: dependências de treino ausentes ({e}). Instale com: pip install -r training/requirements.txt", file=sys.stderr)
        return EXIT_MISSING_DEPS

    has_cuda = torch.cuda.is_available()
    r = ram_gb()
    if not has_cuda and not a.allow_cpu:
        fail("sem GPU CUDA detectada: treino em CPU é muito lento. Use --allow-cpu para forçar", 4)
    if r is not None and r < 8:
        fail(f"RAM insuficiente ({r:.1f} GB < 8 GB). Treino foi bloqueado para evitar esgotar a memória; --allow-cpu não ignora este limite físico", 4)
    if r is None:
        fail("não consegui medir a RAM do sistema; o treino foi bloqueado por segurança", 4)

    tok = AutoTokenizer.from_pretrained(a.base)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    dtype = torch.bfloat16 if has_cuda and torch.cuda.is_bf16_supported() else (torch.float16 if has_cuda else torch.float32)
    model = AutoModelForCausalLM.from_pretrained(a.base, torch_dtype=dtype)
    model = get_peft_model(model, LoraConfig(r=a.rank, lora_alpha=a.alpha, lora_dropout=a.dropout, target_modules=a.target_modules.split(","), task_type="CAUSAL_LM"))

    class DS(torch.utils.data.Dataset):
        def __init__(self, data):
            self.enc = [tok(tok.apply_chat_template(m, tokenize=False), truncation=True, max_length=a.max_len) for m in data]

        def __len__(self):
            return len(self.enc)

        def __getitem__(self, i):
            return {"input_ids": self.enc[i]["input_ids"], "attention_mask": self.enc[i]["attention_mask"]}

    args = TrainingArguments(output_dir=os.path.join(a.out, "_trainer"), per_device_train_batch_size=a.batch_size, gradient_accumulation_steps=a.grad_accum,
                             num_train_epochs=a.epochs, learning_rate=a.lr, logging_steps=5, save_strategy="no", report_to="none",
                             bf16=dtype == torch.bfloat16, fp16=dtype == torch.float16)
    Trainer(model=model, args=args, train_dataset=DS(rows), data_collator=DataCollatorForLanguageModeling(tok, mlm=False)).train()
    model.save_pretrained(a.out)  # só o adaptador (adapter_config.json + adapter_model.safetensors)
    with open(os.path.join(a.out, "neuron_train_info.json"), "w", encoding="utf-8") as f:
        json.dump({**plan, "finished_at": time.strftime("%Y-%m-%dT%H:%M:%S")}, f, ensure_ascii=False, indent=2)
    print(f"adaptador salvo em {a.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
