import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { NEURON_MD } from "../../backend/storage/Projects.js";
export function initCommand() {
    const p = join(process.cwd(), "NEURON.md");
    if (existsSync(p)) {
        console.log("NEURON.md já existe; nada foi alterado.");
        return 0;
    }
    writeFileSync(p, NEURON_MD);
    console.log("Criado NEURON.md. Edite com as convenções do projeto; o agente o lê a cada conversa neste diretório.");
    return 0;
}
//# sourceMappingURL=init.js.map