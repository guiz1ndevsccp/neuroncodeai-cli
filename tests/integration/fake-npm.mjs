#!/usr/bin/env node
// npm falso: registra instalações num arquivo de estado. FAKE_NPM_MODE = ok | eacces | wrongversion | fail
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const [cmd, ...rest] = process.argv.slice(2);
const state = process.env.FAKE_NPM_STATE;
const mode = process.env.FAKE_NPM_MODE ?? "ok";
if (cmd === "install") {
  const spec = rest.find((a) => a.startsWith("neuroncodeai-cli@") || a.startsWith("github:")) ?? "";
  if (process.env.FAKE_NPM_LOG) writeFileSync(process.env.FAKE_NPM_LOG, spec);
  const version = spec.startsWith("github:") ? spec.split("#v")[1] : spec.split("@")[1];
  if (mode === "eacces") { console.error("npm ERR! code EACCES\nnpm ERR! permission denied"); process.exit(243); }
  if (mode === "fail") { console.error("npm ERR! network"); process.exit(1); }
  if (mode === "notfound") { console.error("npm ERR! code E404\nnpm ERR! 404 Not Found - GET https://registry.npmjs.org/neuroncodeai-cli"); process.exit(1); }
  writeFileSync(state, mode === "wrongversion" ? "0.0.1" : version);
  console.log("added 1 package");
} else if (cmd === "ls") {
  const v = existsSync(state) ? readFileSync(state, "utf8") : null;
  console.log(JSON.stringify({ dependencies: v ? { "neuroncodeai-cli": { version: v } } : {} }));
} else process.exit(2);
