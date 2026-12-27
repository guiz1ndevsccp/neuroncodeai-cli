import { arch, cpus, freemem, platform, release, totalmem } from "node:os";
import { statfsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { DEFAULTS, loadConfig, saveConfig, configPath, setConfigValue } from "../../backend/core/config.js";
import { estimateQ4Bytes, loadCatalog, recommend } from "../../backend/inference/runtime-manager/Catalog.js";
import { currentProfile } from "../../backend/core/HardwareProfile.js";
import { effectiveRamPercent, memoryPlanFor } from "../../backend/core/MemoryPlan.js";
const GiB = 1024 ** 3;
const gb = (bytes) => `${(bytes / GiB).toFixed(1)} GB`;
function gpuName() {
    for (const [cmd, args] of [["nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"]], ["rocminfo", []]]) {
        const r = spawnSync(cmd, [...args], { encoding: "utf8", timeout: 1500, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
        const first = r.stdout?.trim().split(/\r?\n/)[0];
        if (r.status === 0 && first)
            return first.slice(0, 120);
    }
    return "não detectada por nvidia-smi/rocminfo (GPU integrada pode continuar utilizável pelo runtime)";
}
export function hardwareCommand(args) {
    const [, sub = "show", key, value] = args.positionals;
    const cfg = loadConfig();
    if (sub === "set") {
        if (!key || value === undefined) {
            console.error("uso: neuroncode hardware set ram-percent <auto|30..80> | threads <auto|1..256> | context <auto|512..nativo>");
            return 2;
        }
        const k = key === "ram-percent" ? "maxModelRamPercent" : key === "threads" ? "ollamaThreads" : key === "context" ? "contextTokens" : "";
        if (!k) {
            console.error(`opção desconhecida: ${key}`);
            return 2;
        }
        try {
            saveConfig(setConfigValue(cfg, k, value === "auto" ? "0" : value));
        }
        catch (e) {
            console.error(e.message);
            return 1;
        }
        console.log(`${key} salvo em ${configPath()}. Use 'neuroncode hardware show' para conferir; 'reset' remove esses overrides.`);
        return 0;
    }
    if (sub === "reset") {
        saveConfig({ ...cfg, maxModelRamPercent: DEFAULTS.maxModelRamPercent, ollamaThreads: DEFAULTS.ollamaThreads, contextTokens: DEFAULTS.contextTokens });
        console.log(`Limites de hardware restaurados aos padrões em ${configPath()}.`);
        return 0;
    }
    if (sub !== "show" && sub !== "limits") {
        console.error("uso: neuroncode hardware [show|limits|set|reset]");
        return 2;
    }
    const cpu = cpus();
    const profile = currentProfile(cfg.profile);
    const ram = totalmem();
    const plan = memoryPlanFor(ram);
    const ramPct = effectiveRamPercent(cfg.maxModelRamPercent, ram);
    const budget = ram * ramPct / 100;
    console.log(`Sistema:       ${platform()} ${release()} (${arch()})`);
    console.log(`CPU:           ${cpu[0]?.model ?? "desconhecido"} | ${cpu.length} processador(es) lógico(s)`);
    console.log(`RAM:           ${gb(ram)} total | ${gb(freemem())} livre | reserva do modelo: ${ramPct}% (${gb(budget)}) ${cfg.maxModelRamPercent === 0 || cfg.maxModelRamPercent === 60 ? "automático" : "fixada por você"}`);
    console.log(`Plano de RAM:  faixa ${plan.label} | contexto ${plan.contextTokens} | ${plan.numThread || "auto"} thread(s) | modelo descarregado após ${plan.keepAlive} parado | KV cache ${plan.kvCache} | modelo local embutido ${plan.localModel}`);
    try {
        const d = statfsSync(process.cwd());
        console.log(`Disco livre:   ${gb(Number(d.bavail) * Number(d.bsize))} no diretório atual`);
    }
    catch {
        console.log("Disco livre:   indisponível");
    }
    console.log(`GPU:           ${gpuName()}`);
    console.log(`Perfil CLI:    ${profile.name} | contexto ${cfg.contextTokens || profile.contextTokens} tokens (${cfg.contextTokens ? "fixado" : "automático"}) | threads Ollama ${cfg.ollamaThreads || "automático"}`);
    console.log(`Config salva:  ${configPath()}`);
    console.log("Estimativa:    Q4 ≈ 0,56 byte/parâmetro; margem adicional 15% + 0,5 GB para runtime/KV. É uma aproximação, não uma reserva real de RAM.");
    const all = loadCatalog(undefined, undefined, "all");
    const { comfortable, tight } = recommend(all, ram, ramPct);
    const show = (label, list) => {
        console.log(`\n${label} (${list.length}):`);
        if (!list.length) {
            console.log("  nenhum modelo catalogado");
            return;
        }
        for (const m of list.slice(0, 8))
            console.log(`  ${m.id.padEnd(38)} pesos Q4 ≈ ${gb(estimateQ4Bytes(m.paramsTotalB))}${m.ollamaTag ? ` | ollama ${m.ollamaTag}` : " | runtime/modelo fora do Ollama padrão"}`);
        if (list.length > 8)
            console.log(`  … e mais ${list.length - 8}`);
    };
    show("Estimados confortáveis", comfortable);
    show("Estimados apertados (podem paginar/travar)", tight);
    console.log("\nInfluenciam a execução: tamanho/quantização dos pesos, RAM livre, comprimento do contexto (KV cache), CPU/instruções e largura de banda de memória, GPU/VRAM e espaço em disco para baixar o modelo.");
    console.log("Os limites persistem em config.json. Ajuste com 'neuroncode hardware set …' e remova os overrides com 'neuroncode hardware reset'. O Neuron bloqueia modelos conhecidos que excedem a estimativa configurada.");
    return 0;
}
//# sourceMappingURL=hardware.js.map