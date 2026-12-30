import type { ApprovalRequest, Approver } from "../../backend/tools/Approver.js";
import { theme } from "../terminal/TerminalTheme.js";

export type ApprovalMode = "suggest" | "auto-edit" | "full-auto";
export const APPROVAL_MODES: ApprovalMode[] = ["suggest", "auto-edit", "full-auto"];

/**
 * suggest (padrão, como o Codex "suggest"): toda escrita/comando pergunta.
 * auto-edit: criar/editar arquivos no workspace é automático; comandos perguntam.
 * full-auto: escritas e comandos normais automáticos.
 * Em QUALQUER modo, operações destrutivas (sobrescrever, excluir, checkout --, branch -D...) perguntam; sem terminal interativo são negadas.
 */
export function makeApprover(opts: { getMode: () => ApprovalMode; ask: ((q: string) => Promise<string>) | null }): Approver {
  return {
    async approve(req: ApprovalRequest): Promise<boolean> {
      const mode = opts.getMode();
      if (req.risk !== "destructive") {
        if (mode === "full-auto") return true;
        if (mode === "auto-edit" && req.risk === "write") return true;
      }
      if (!opts.ask) {
        console.error(theme.yellow(`[negado] ${req.tool}: ${req.summary} (sem terminal interativo para aprovar)`));
        return false;
      }
      const tag = req.risk === "destructive" ? theme.red("DESTRUTIVO") : theme.yellow(req.risk);
      const ans = (await opts.ask(`\n${tag} ${req.tool}: ${req.summary}\nAprovar? [s/N] `)).trim().toLowerCase();
      return ans === "s" || ans === "y" || ans === "sim" || ans === "yes";
    },
  };
}
