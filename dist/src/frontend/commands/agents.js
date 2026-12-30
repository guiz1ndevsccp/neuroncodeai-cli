import { AGENTS } from "../../backend/agents/definitions.js";
export function agentsCommand() {
    console.log("auto         roteia por heurística entre os abaixo (padrão)");
    for (const a of Object.values(AGENTS))
        console.log(`${a.id.padEnd(12)} ${a.label.padEnd(17)} ferramentas: ${a.tools.join(", ")}`);
    console.log("\nUse: neuroncode chat --agent <id>   |   --full-power liga o pipeline plano → execução → verificação → revisão");
    return 0;
}
//# sourceMappingURL=agents.js.map