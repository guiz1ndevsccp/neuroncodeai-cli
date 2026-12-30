import { importAdapter, listAdapters, modelfileFor } from "../../backend/adapters/AdapterStore.js";
import { flagString } from "../args.js";
export async function adaptersCommand(args) {
    const [, sub = "list", arg] = args.positionals;
    try {
        if (sub === "list") {
            const l = listAdapters();
            if (!l.length) {
                console.log("Nenhum adaptador. Importe com: neuroncode adapters import <diretório>");
                return 0;
            }
            for (const a of l)
                console.log(`${a.name.padEnd(24)} base: ${a.baseModel}  r=${a.rank ?? "?"}  ${a.verified ? "hash verificado" : "sem manifesto (hash gerado na importação)"}`);
            return 0;
        }
        if (sub === "import") {
            if (!arg) {
                console.error("uso: neuroncode adapters import <diretório> [--name n]");
                return 2;
            }
            const a = await importAdapter(arg, flagString(args, "name"));
            console.log(`Importado: ${a.name} (base ${a.baseModel}; ${a.verified ? "SHA-256 conferido" : "sem manifesto"}). Pesos do modelo base não foram alterados.`);
            return 0;
        }
        if (sub === "modelfile") {
            const base = flagString(args, "base");
            const a = listAdapters().find((x) => x.name === arg);
            if (!a || !base) {
                console.error("uso: neuroncode adapters modelfile <nome> --base <modelo-ollama>");
                return 2;
            }
            process.stdout.write(modelfileFor(a, base));
            console.error(`\n# Salve como Modelfile e rode: ollama create ${a.name}-ft -f Modelfile\n# O base (${base}) deve ser o mesmo modelo usado no treino (${a.baseModel}). Não testado contra um Ollama real.`);
            return 0;
        }
        console.error(`subcomando desconhecido: adapters ${sub} (list import modelfile)`);
        return 2;
    }
    catch (e) {
        console.error(`erro: ${e.message}`);
        return 1;
    }
}
//# sourceMappingURL=adapters.js.map