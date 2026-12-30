import contextlib
import hashlib
import io
import json
import os
import stat
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "training", "scripts"))
import dataset, evaluate, export_adapter, lora_finetune, quantize  # noqa: E402


def run(mod, argv):
    out, err = io.StringIO(), io.StringIO()
    code = 0
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            code = mod.main(argv) or 0
        except SystemExit as e:
            code = e.code if isinstance(e.code, int) else 1
    return code, out.getvalue(), err.getvalue()


def write_jsonl(path, rows):
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write((r if isinstance(r, str) else json.dumps(r, ensure_ascii=False)) + "\n")


def chat(u, a):
    return {"messages": [{"role": "user", "content": u}, {"role": "assistant", "content": a}]}


class DatasetTests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()

    def test_validate_ok_and_formats(self):
        p = os.path.join(self.d, "a.jsonl")
        write_jsonl(p, [chat("oi", "olá"), {"prompt": "x", "completion": "y"}])
        code, out, _ = run(dataset, ["validate", p])
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out)["validas"], 2)

    def test_validate_reports_errors_with_line_numbers(self):
        p = os.path.join(self.d, "b.jsonl")
        write_jsonl(p, [chat("a", "b"), "{quebrado", {"messages": [{"role": "user", "content": "só user"}]}, {"messages": [{"role": "user", "content": "a"}, {"role": "robot", "content": "b"}]}, {"foo": 1}])
        code, out, err = run(dataset, ["validate", p])
        self.assertEqual(code, 1)
        self.assertEqual(json.loads(out)["invalidas"], 4)
        self.assertIn("linha 2", err)
        self.assertIn("linha 3", err)

    def test_prepare_dedupes_splits_deterministically_and_refuses_overwrite(self):
        p = os.path.join(self.d, "c.jsonl")
        write_jsonl(p, [chat(f"p{i}", f"r{i}") for i in range(20)] + [chat("p0", "r0"), "lixo"])
        o1, o2 = os.path.join(self.d, "o1"), os.path.join(self.d, "o2")
        code, out, _ = run(dataset, ["prepare", p, "--out", o1, "--val-ratio", "0.25", "--seed", "7"])
        self.assertEqual(code, 0)
        st = json.loads(out)
        self.assertEqual((st["train"], st["val"], st["descartadas"]), (15, 5, 2))
        run(dataset, ["prepare", p, "--out", o2, "--val-ratio", "0.25", "--seed", "7"])
        self.assertEqual(open(os.path.join(o1, "train.jsonl")).read(), open(os.path.join(o2, "train.jsonl")).read())
        self.assertEqual(run(dataset, ["prepare", p, "--out", o1])[0], 1)  # não sobrescreve
        self.assertEqual(run(dataset, ["prepare", p, "--out", os.path.join(self.d, "o3"), "--strict"])[0], 1)  # linha inválida em modo estrito


class Fake(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        prompt = body["messages"][-1]["content"]
        text = {"ping": "PONG", "capital?": "<think>hmm</think>Paris"}.get(prompt, "não sei")
        out = {"message": {"content": text}} if self.path == "/api/chat" else {"choices": [{"message": {"content": text}}]}
        data = json.dumps(out).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)

    def log_message(self, *a):
        pass


class EvalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = HTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.host = f"http://127.0.0.1:{cls.srv.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def ds(self):
        p = os.path.join(tempfile.mkdtemp(), "e.jsonl")
        write_jsonl(p, [{"prompt": "ping", "expected": "pong"}, {"prompt": "capital?", "expected": "Paris"}, {"prompt": "outra", "expected": "zzz"}])
        return p

    def test_ollama_and_openai_backends_strip_think_and_score(self):
        for backend in ("ollama", "openai"):
            code, out, _ = run(evaluate, [self.ds(), "--model", "m", "--backend", backend, "--host", self.host])
            self.assertEqual(code, 0)
            s = json.loads(out)
            self.assertAlmostEqual(s["exact_match"], 2 / 3)
            self.assertEqual(s["erros"], 0)

    def test_min_score_and_unreachable_server(self):
        self.assertEqual(run(evaluate, [self.ds(), "--model", "m", "--host", self.host, "--min-score", "0.9"])[0], 1)
        self.assertEqual(run(evaluate, [self.ds(), "--model", "m", "--host", "http://127.0.0.1:1", "--timeout", "1"])[0], 3)


class LoraTests(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.ds = os.path.join(self.d, "t.jsonl")
        write_jsonl(self.ds, [chat("a", "b")] * 3)

    def test_dry_run_needs_no_heavy_deps(self):
        code, out, _ = run(lora_finetune, ["--base", "org/modelo", "--dataset", self.ds, "--out", os.path.join(self.d, "novo"), "--dry-run"])
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out)["exemplos"], 3)

    def test_never_writes_into_base_model_or_existing_output(self):
        base = os.path.join(self.d, "base"); os.makedirs(base)
        self.assertEqual(run(lora_finetune, ["--base", base, "--dataset", self.ds, "--out", os.path.join(base, "adapter"), "--dry-run"])[0], 1)
        out = os.path.join(self.d, "ocupado"); os.makedirs(out); open(os.path.join(out, "x"), "w").close()
        self.assertEqual(run(lora_finetune, ["--base", "m", "--dataset", self.ds, "--out", out, "--dry-run"])[0], 1)

    def test_bad_dataset_rejected(self):
        bad = os.path.join(self.d, "bad.jsonl"); write_jsonl(bad, [{"x": 1}])
        self.assertEqual(run(lora_finetune, ["--base", "m", "--dataset", bad, "--out", os.path.join(self.d, "o"), "--dry-run"])[0], 1)

    def test_missing_training_deps_is_clear_exit_3(self):
        try:
            import torch, peft, transformers  # noqa: F401
            self.skipTest("dependências instaladas: este teste só vale sem elas")
        except ImportError:
            code, _, err = run(lora_finetune, ["--base", "m", "--dataset", self.ds, "--out", os.path.join(self.d, "o2")])
            self.assertEqual(code, 3)
            self.assertIn("requirements.txt", err)


class QuantizeTests(unittest.TestCase):
    def mk_llama(self, quant_ok=True):
        d = tempfile.mkdtemp()
        with open(os.path.join(d, "convert_hf_to_gguf.py"), "w") as f:
            f.write("import sys\nout = sys.argv[sys.argv.index('--outfile')+1]\nopen(out,'wb').write(b'GGUF-f16')\n")
        q = os.path.join(d, "llama-quantize.py")
        with open(q, "w") as f:
            f.write("import sys, shutil\n" + ("shutil.copyfile(sys.argv[1], sys.argv[2])\n" if quant_ok else "sys.exit(9)\n"))
        return d, q

    def test_pipeline_converts_quantizes_and_cleans_temp(self):
        llama, q = self.mk_llama()
        model = tempfile.mkdtemp(); out = os.path.join(tempfile.mkdtemp(), "m.gguf")
        code, _, _ = run(quantize, [model, "--out", out, "--llama-cpp-dir", llama, "--quantize-bin", q])
        self.assertEqual(code, 0)
        self.assertEqual(open(out, "rb").read(), b"GGUF-f16")
        self.assertFalse(os.path.exists(out + ".f16.tmp.gguf"))
        self.assertEqual(run(quantize, [model, "--out", out, "--llama-cpp-dir", llama, "--quantize-bin", q])[0], 1)  # não sobrescreve

    def test_failures_are_reported(self):
        llama, q = self.mk_llama(quant_ok=False)
        model = tempfile.mkdtemp(); out = os.path.join(tempfile.mkdtemp(), "m.gguf")
        self.assertEqual(run(quantize, [model, "--out", out, "--llama-cpp-dir", llama, "--quantize-bin", q])[0], 5)
        self.assertEqual(run(quantize, [model, "--out", out, "--llama-cpp-dir", "/nao/existe"])[0], 1)
        self.assertEqual(run(quantize, ["/nao/existe", "--out", out, "--llama-cpp-dir", llama])[0], 1)


class ExportTests(unittest.TestCase):
    def mk(self, cfg):
        d = tempfile.mkdtemp()
        json.dump(cfg, open(os.path.join(d, "adapter_config.json"), "w"))
        open(os.path.join(d, "adapter_model.safetensors"), "wb").write(b"pesos-falsos")
        return d

    def test_manifest_has_real_hashes(self):
        d = self.mk({"peft_type": "LORA", "base_model_name_or_path": "org/base", "r": 8})
        code, out, _ = run(export_adapter, [d, "--name", "meu"])
        self.assertEqual(code, 0)
        m = json.load(open(os.path.join(d, "neuron_manifest.json")))
        self.assertEqual(m["base_model"], "org/base")
        self.assertEqual(m["sha256"]["adapter_model.safetensors"], hashlib.sha256(b"pesos-falsos").hexdigest())

    def test_rejects_non_lora_and_incomplete(self):
        self.assertEqual(run(export_adapter, [self.mk({"peft_type": "PREFIX_TUNING", "base_model_name_or_path": "x"})])[0], 1)
        self.assertEqual(run(export_adapter, [self.mk({"peft_type": "LORA"})])[0], 1)
        self.assertEqual(run(export_adapter, [tempfile.mkdtemp()])[0], 1)


if __name__ == "__main__":
    unittest.main()
