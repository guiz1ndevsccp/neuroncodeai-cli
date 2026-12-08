#!/usr/bin/env python3
"""Fumaça em TERMINAL REAL (pty): cores, banner, prompt, Tab, spinner, resposta, /exit. Uso: pty_smoke.py <comando...> (env NEURON_HOME e Ollama já configurados)."""
import os, pty, re, select, sys, time, struct, fcntl, termios

def run(cmd, script, cols=100, rows=40, timeout=25):
    pid, fd = pty.fork()
    if pid == 0:
        os.environ.update({"TERM": "xterm-256color", "COLORTERM": "truecolor", "COLUMNS": str(cols), "LINES": str(rows)})
        os.environ.pop("NO_COLOR", None); os.environ.pop("NEURON_ASCII", None); os.environ["NEURON_UI"] = "classic"  # este smoke cobre o modo clássico (linha a linha)
        os.execvp(cmd[0], cmd)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
    out, steps, t0, last = b"", list(script), time.time(), time.time()
    while time.time() - t0 < timeout:
        r, _, _ = select.select([fd], [], [], 0.2)
        if r:
            try: d = os.read(fd, 65536)
            except OSError: break
            if not d: break
            out += d; last = time.time()
        elif steps and time.time() - last > 0.9:   # terminal "ocioso": manda o próximo passo
            step = steps.pop(0)
            for ch in (step if "\t" in step else [step]):  # Tab só vale como tecla isolada (o readline trata blocos colados como texto)
                os.write(fd, ch.encode()); time.sleep(0.12)
            last = time.time()
        elif not steps and time.time() - last > 2: break
    try: os.kill(pid, 9)
    except OSError: pass
    return out.decode("utf-8", "replace")

if __name__ == "__main__":
    text = run(sys.argv[1:], ["ping\r", "/co\t\t", "\x15/status\r", "/exit\r"])
    plain = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", text).replace("\r", "")
    checks = {
        "cores 24 bits no logo (ANSI truecolor)": "\x1b[38;2;" in text,
        "logo em blocos": "███╗   ██╗" in plain,
        "versão e criador": "v1.0.0" in plain and "guiz1ndevsccp" in plain,
        "prompt com barra lateral e seta": "┃ ❯" in plain,
        "linha de status sob o prompt": re.search(r"build  ·  .*  ·  ctx \d+  ·  (lite|standard|pro)", plain) is not None,
        "resposta do modelo": "pong" in plain,
        "spinner limpo (CR + apagar linha)": "\x1b[K" in text,
        "Tab completou /co (lista de comandos)": "/compact" in plain and "/context" in plain,
        "/status executou depois do Ctrl+U": "perfil:" in plain,
        "saiu sem erro": "Error" not in plain and "erro fatal" not in plain,
    }
    bad = [k for k, v in checks.items() if not v]
    for k, v in checks.items(): print(("PASS  " if v else "FAIL  ") + k)
    if bad:
        print("---- saída (últimos 1500 caracteres) ----"); print(plain[-1500:])
    sys.exit(1 if bad else 0)
