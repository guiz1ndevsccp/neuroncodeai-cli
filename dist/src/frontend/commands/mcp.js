import { McpManager } from "../../backend/mcp/McpManager.js";
import { findPreset, installPreset } from "../../backend/extensions/McpPresets.js";
import { presetsText } from "../../backend/extensions/Views.js";
import { flagString } from "../args.js";
export async function mcpCommand(args) {
    const [, sub = "list", name, ...rest] = args.positionals;
    const m = new McpManager();
    const need = (what) => { if (!name) {
        console.error(`uso: neuroncode mcp ${sub} <servidor>${what}`);
        return false;
    } return true; };
    try {
        switch (sub) {
            case "list": {
                const s = m.servers();
                if (!Object.keys(s).length) {
                    console.log("Nenhum servidor MCP. Adicione: neuroncode mcp add <nome> --command \"npx -y pacote\"  |  --url https://host/mcp");
                    return 0;
                }
                for (const [n, c] of Object.entries(s))
                    console.log(`${c.enabled ? "on " : "off"} ${n.padEnd(16)} ${c.transport === "stdio" ? `stdio: ${c.command} ${(c.args ?? []).join(" ")}` : `http: ${c.url}`}  [autorizadas: ${c.allow.join(", ") || "nenhuma"}]`);
                return 0;
            }
            case "add": {
                if (!need(" --command <cmd> | --url <url>"))
                    return 2;
                const headers = flagString(args, "header")?.split(":");
                m.add(name, { ...(flagString(args, "command") && { command: flagString(args, "command") }), ...(flagString(args, "url") && { url: flagString(args, "url") }), ...(headers && headers.length >= 2 && { headers: { [headers[0].trim()]: headers.slice(1).join(":").trim() } }) });
                console.log(`Servidor "${name}" adicionado (nenhuma ferramenta autorizada ainda).`);
                return 0;
            }
            case "presets":
                console.log(presetsText());
                return 0;
            case "add-preset": {
                if (!need(" [--allow-read]"))
                    return 2;
                const p = findPreset(name);
                if (!p) {
                    console.error(`preset desconhecido: ${name}\n\n${presetsText()}`);
                    return 2;
                }
                const r = installPreset(m, p, process.cwd(), { allowReadOnly: args.flags.has("allow-read") });
                console.log(r.added ? `Servidor "${p.id}" cadastrado: ${r.note}.` : `"${p.id}": ${r.note}.`);
                return 0;
            }
            case "remove":
                if (!need(""))
                    return 2;
                console.log(m.remove(name) ? "Removido." : "Não existe.");
                return 0;
            case "enable":
            case "disable":
                if (!need(""))
                    return 2;
                m.setEnabled(name, sub === "enable");
                console.log("OK");
                return 0;
            case "allow":
            case "deny":
                if (!need(" <ferramenta...>") || rest.length === 0) {
                    console.error(`uso: neuroncode mcp ${sub} <servidor> <ferramenta...>`);
                    return 2;
                }
                (sub === "allow" ? m.allow : m.deny).call(m, name, rest);
                console.log("OK");
                return 0;
            case "tools": {
                if (!need(""))
                    return 2;
                const c = await m.connect(name);
                const allow = m.servers()[name].allow;
                for (const t of await c.listTools())
                    console.log(`${allow.includes(t.name) ? "[autorizada]" : "[bloqueada] "} ${t.name} — ${t.description ?? ""}`);
                return 0;
            }
            case "resources": {
                if (!need(""))
                    return 2;
                const c = await m.connect(name);
                const rs = await c.listResources();
                if (!rs.length)
                    console.log("Sem recursos.");
                for (const r of rs)
                    console.log(`${r.uri}  ${r.name ?? ""} ${r.mimeType ?? ""}`);
                return 0;
            }
            case "read": {
                if (!need(" <uri>") || !rest[0])
                    return 2;
                console.log(await (await m.connect(name)).readResource(rest[0]));
                return 0;
            }
            case "call": {
                if (!need(" <ferramenta> [--data '{json}']") || !rest[0])
                    return 2;
                const data = JSON.parse(flagString(args, "data") ?? "{}");
                const r = await (await m.connect(name)).callTool(rest[0], data); // chamada manual do próprio usuário
                console.log(r.text);
                return r.isError ? 1 : 0;
            }
            default:
                console.error(`subcomando desconhecido: mcp ${sub} (list presets add-preset add remove enable disable allow deny tools resources read call)`);
                return 2;
        }
    }
    catch (e) {
        console.error(`erro: ${e.message}`);
        return 1;
    }
    finally {
        await m.closeAll();
    }
}
//# sourceMappingURL=mcp.js.map