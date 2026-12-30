import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
export class ToolError extends Error {
}
function exists(p) {
    try {
        lstatSync(p);
        return true;
    }
    catch {
        return false;
    }
}
export class PathGuard {
    root;
    protectedDirs;
    constructor(root, protectedDirs = []) {
        this.root = realpathSync(root);
        this.protectedDirs = protectedDirs.map((d) => { try {
            return realpathSync(d);
        }
        catch {
            return resolve(d);
        } });
    }
    /** Dados internos do Neuron (config, tokens de MCP, banco): o agente nunca lê nem escreve aqui. */
    isProtected(abs) {
        return this.protectedDirs.some((d) => { const rel = relative(d, abs); return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel)); });
    }
    inside(p) {
        const rel = relative(this.root, p);
        return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
    }
    /**
     * Resolve `p` dentro do workspace seguindo symlinks: o destino REAL precisa estar dentro da raiz.
     * Caminhos que ainda não existem são validados pelo ancestral existente mais profundo.
     */
    resolve(p) {
        if (p.includes("\0"))
            throw new ToolError("caminho inválido");
        const abs = resolve(this.root, p);
        let probe = abs;
        const tail = [];
        while (!exists(probe)) {
            const up = dirname(probe);
            if (up === probe)
                break;
            tail.unshift(basename(probe));
            probe = up;
        }
        let real;
        try {
            real = realpathSync(probe);
        }
        catch {
            throw new ToolError(`symlink inválido ou quebrado: ${p}`);
        }
        const full = join(real, ...tail);
        if (!this.inside(full))
            throw new ToolError(`caminho fora do workspace: ${p}`);
        if (this.isProtected(full))
            throw new ToolError(`área protegida do Neuron (configurações e credenciais): ${p}`);
        return full;
    }
    rel(abs) {
        return relative(this.root, abs).split(sep).join("/") || ".";
    }
    /** Escritas em .git são sempre recusadas (use a ferramenta git permitida). */
    assertWritable(abs) {
        const parts = this.rel(abs).split("/");
        if (parts.includes(".git"))
            throw new ToolError("escrita em .git não permitida");
    }
}
//# sourceMappingURL=PathGuard.js.map