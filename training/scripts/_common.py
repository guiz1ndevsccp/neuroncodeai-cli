"""Utilitários compartilhados (somente biblioteca padrão)."""
import json
import sys

VALID_ROLES = {"system", "user", "assistant"}


class DataError(Exception):
    pass


def read_jsonl(path):
    rows = []
    with open(path, "r", encoding="utf-8-sig") as f:
        for n, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                rows.append((n, json.loads(line)))
            except json.JSONDecodeError as e:
                rows.append((n, DataError(f"JSON inválido: {e.msg}")))
    return rows


def normalize(obj):
    """Aceita {"messages": [...]} ou {"prompt","completion"}; devolve lista de mensagens ou levanta DataError."""
    if isinstance(obj, DataError):
        raise obj
    if not isinstance(obj, dict):
        raise DataError("linha deve ser um objeto JSON")
    if "messages" in obj:
        msgs = obj["messages"]
    elif "prompt" in obj and "completion" in obj:
        msgs = [{"role": "user", "content": obj["prompt"]}, {"role": "assistant", "content": obj["completion"]}]
    else:
        raise DataError('esperado "messages" ou "prompt"+"completion"')
    if not isinstance(msgs, list) or len(msgs) < 2:
        raise DataError("messages deve ter ao menos 2 mensagens")
    for m in msgs:
        if not isinstance(m, dict) or m.get("role") not in VALID_ROLES:
            raise DataError(f"role inválido (use {sorted(VALID_ROLES)})")
        if not isinstance(m.get("content"), str) or not m["content"].strip():
            raise DataError("content deve ser string não vazia")
    if msgs[-1]["role"] != "assistant":
        raise DataError("a última mensagem deve ser do assistant")
    return [{"role": m["role"], "content": m["content"]} for m in msgs]


def fail(msg, code=1):
    print(f"erro: {msg}", file=sys.stderr)
    sys.exit(code)
