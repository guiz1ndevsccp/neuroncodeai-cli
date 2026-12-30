import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createToolFile, loadTools } from "../../backend/storage/CustomTools.js";
import { getLayout } from "../../backend/storage/Paths.js";
export function toolsCommand(args) {
    const [, sub = "list", name] = args.positionals;
    try {
        if (sub === "path") {
            console.log(getLayout().ferramentas);
            return 0;
        }
        if (sub === "new") {
            if (!name) {
                console.error("uso: neuroncode tools new <nome>");
                return 2;
            }
            console.log(`Criada: ${createToolFile(name)}\nEdite o arquivo (nome, descricao, comando, parametros) e rode: neuroncode tools check`);
            return 0;
        }
        if (sub === "show") {
            if (!name)
                return 2;
            console.log(readFileSync(join(getLayout().ferramentas, `${name}.md`), "utf8"));
            return 0;
        }
        if (sub === "list" || sub === "check") {
            const { tools, problems } = loadTools();
            for (const t of tools)
                console.log(`${t.name}(${t.params.join(", ")})  ${t.description}\n    $ ${t.template.join(" ")}   [${t.file}]`);
            for (const p of problems)
                console.error(`INVÁLIDA ${p.file}: ${p.errors.join("; ")}`);
            if (!tools.length && !problems.length)
                console.log("Nenhuma ferramenta. Crie com: neuroncode tools new <nome>");
            return problems.length && sub === "check" ? 1 : 0;
        }
        console.error(`subcomando desconhecido: tools ${sub} (list new show check path)`);
        return 2;
    }
    catch (e) {
        console.error(`erro: ${e.message}`);
        return 1;
    }
}
//# sourceMappingURL=tools.js.map