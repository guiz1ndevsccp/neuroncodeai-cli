const useColor = () => Boolean(process.stdout.isTTY) && !process.env["NO_COLOR"] && process.env["TERM"] !== "dumb";
const wrap = (open, close = "39") => (s) => useColor() ? `\x1b[${open}m${s}\x1b[${close}m` : s;
export const theme = {
    cyan: wrap("38;2;0;229;255"),
    blue: wrap("38;2;41;121;255"),
    violet: wrap("38;2;156;99;255"),
    dim: wrap("2", "22"),
    bold: wrap("1", "22"),
    red: wrap("31"),
    yellow: wrap("33"),
    green: wrap("32"),
};
export function banner(version, model) {
    const w = 46;
    const line = (t) => "║" + t.padStart(Math.floor((w + t.length) / 2)).padEnd(w) + "║";
    const [tl, tr, bl, br, h] = useColor() || process.platform !== "win32" ? ["╔", "╗", "╚", "╝", "═"] : ["+", "+", "+", "+", "-"];
    const top = tl + h.repeat(w) + tr;
    const bot = bl + h.repeat(w) + br;
    return [
        theme.cyan(top),
        theme.cyan(line("NEURON CODE CLI")),
        theme.violet(line("LOCAL MULTIMODEL AI AGENT")),
        theme.cyan(bot),
        `Version: ${version}`,
        `Runtime: Local`,
        `Model: ${model ?? "Not selected"}`,
        `Status: Ready`,
        theme.dim("Type /help to view available commands."),
    ].join("\n");
}
//# sourceMappingURL=TerminalTheme.js.map