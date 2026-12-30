import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { packageRoot } from "../../backend/inference/runtime-manager/Catalog.js";
import { getLayout } from "../../backend/storage/Paths.js";
const MAP = {
    validate: ["dataset.py", ["validate"]], prepare: ["dataset.py", ["prepare"]], eval: ["evaluate.py", []],
    lora: ["lora_finetune.py", []], quantize: ["quantize.py", []], export: ["export_adapter.py", []],
};
/** Delegação ao Python (opcional). Primeiro plano, saída direta no terminal; o código de saída do script é preservado. */
export function trainCommand(rest) {
    const [sub, ...args] = rest;
    const systemPython = process.env["NEURON_PYTHON"] ?? (process.platform === "win32" ? "python" : "python3");
    const venv = join(getLayout().root, "Runtime", "training-venv");
    const venvPython = process.platform === "win32" ? join(venv, "Scripts", "python.exe") : join(venv, "bin", "python");
    const py = process.env["NEURON_PYTHON"] ?? (existsSync(venvPython) ? venvPython : systemPython);
    if (sub === "setup") {
        const dirs = join(getLayout().root, "Runtime");
        try {
            mkdirSync(dirs, { recursive: true });
        }
        catch (e) {
            console.error(`não foi possível criar ambiente em ${dirs}: ${e.message}`);
            return Promise.resolve(1);
        }
        const run = (exe, argv) => new Promise((resolve) => {
            console.log(`$ ${exe} ${argv.join(" ")}`);
            const p = spawn(exe, argv, { stdio: "inherit", windowsHide: true });
            p.on("error", (e) => { console.error(e.message); resolve(1); });
            p.on("close", (code) => resolve(code ?? 1));
        });
        return (async () => {
            const version = spawnSync(systemPython, ["-c", "import sys;print('%d.%d'%sys.version_info[:2])"], { encoding: "utf8", windowsHide: true });
            const [major, minor] = (version.stdout ?? "0.0").trim().split(".").map(Number);
            if (version.status !== 0 || major !== 3 || (minor ?? 0) < 11) {
                console.error("O treino requer Python 3.11 ou superior com o módulo venv. Instale Python e defina NEURON_PYTHON se o executável tiver outro nome.");
                return 1;
            }
            console.log(`Instalando PyTorch CPU e dependências em ${venv}. Isso baixa vários GB e não modifica o Python global.`);
            let code = await run(systemPython, ["-m", "venv", venv]);
            if (code !== 0)
                return code;
            code = await run(venvPython, ["-m", "pip", "install", "--upgrade", "pip"]);
            if (code !== 0)
                return code;
            code = await run(venvPython, ["-m", "pip", "install", "torch", "--index-url", "https://download.pytorch.org/whl/cpu"]);
            if (code !== 0)
                return code;
            code = await run(venvPython, ["-m", "pip", "install", "-r", join(packageRoot(), "training", "requirements.txt")]);
            if (code !== 0)
                return code;
            console.log("Ambiente de treino pronto. Rode 'neuroncode train doctor' para verificar ou 'neuroncode train lora ...' para treinar um adaptador.");
            return 0;
        })();
    }
    if (sub === "doctor") {
        const pyInfo = spawnSync(py, ["-c", "import sys;print(sys.version.split()[0])"], { encoding: "utf8", windowsHide: true });
        console.log(`Python: ${pyInfo.status === 0 ? pyInfo.stdout.trim() : "não encontrado"} (${py})`);
        if (pyInfo.status !== 0) {
            console.log("Prepare com 'neuroncode train setup'.");
            return Promise.resolve(1);
        }
        const deps = spawnSync(py, ["-c", "import importlib.util as u;print(' '.join(n+':'+('ok' if u.find_spec(m) else 'ausente') for n,m in [('torch','torch'),('transformers','transformers'),('peft','peft'),('accelerate','accelerate')]))"], { encoding: "utf8", windowsHide: true });
        console.log(`Dependências: ${deps.status === 0 ? deps.stdout.trim() : "erro ao consultar"}`);
        const gpu = spawnSync(py, ["-c", "import torch;print('CUDA='+str(torch.cuda.is_available()))"], { encoding: "utf8", windowsHide: true });
        if (gpu.status === 0)
            console.log(`Aceleração: ${gpu.stdout.trim()}`);
        console.log("LoRA em CPU pode ser muito lenta. O setup instala PyTorch CPU; para CUDA, siga a página oficial de instalação PyTorch e substitua o torch do venv.");
        return Promise.resolve(deps.status === 0 && !deps.stdout.includes("ausente") ? 0 : 1);
    }
    const m = sub ? MAP[sub] : undefined;
    if (!m) {
        console.error(`uso: neuroncode train <setup|doctor|${Object.keys(MAP).join("|")}> [opções do script]\n('setup' prepara dependências isoladas; treino real exige RAM/GPU suficiente)`);
        return Promise.resolve(2);
    }
    const script = join(packageRoot(), "training", "scripts", m[0]);
    return new Promise((res) => {
        const c = spawn(py, [script, ...m[1], ...args], { stdio: "inherit" });
        c.on("error", (e) => { console.error(e.code === "ENOENT" ? `Python 3 não encontrado ("${py}"). Ele só é necessário para 'neuroncode train'; defina NEURON_PYTHON se estiver em outro caminho.` : e.message); res(1); });
        c.on("close", (code) => res(code ?? 1));
    });
}
//# sourceMappingURL=train.js.map