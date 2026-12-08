import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compareSemver, parseSemver } from "../backend/updates/Updater.js";

/** patch | minor | major | prepatch|preminor|premajor (-rc.1) | x.y.z[-pre]. Devolve a próxima versão. */
export function nextVersion(current: string, spec: string): string {
  const c = parseSemver(current);
  const base = (a: number, b: number, d: number): string => `${a}.${b}.${d}`;
  switch (spec) {
    case "major": return base(c.major + 1, 0, 0);
    case "minor": return base(c.major, c.minor + 1, 0);
    case "patch": return c.pre ? base(c.major, c.minor, c.patch) : base(c.major, c.minor, c.patch + 1);
    case "premajor": return `${base(c.major + 1, 0, 0)}-rc.1`;
    case "preminor": return `${base(c.major, c.minor + 1, 0)}-rc.1`;
    case "prepatch": return `${base(c.major, c.minor, c.patch + 1)}-rc.1`;
    default: {
      parseSemver(spec); // valida (ex.: 1.0.0, 7.5.8, 2.0.0-rc.1)
      if (compareSemver(spec, current) <= 0) throw new Error(`a nova versão (${spec}) deve ser maior que a atual (${current})`);
      return spec.replace(/^v/, "");
    }
  }
}

/** Atualiza package.json e src/version.ts (que precisam ficar iguais; há teste para isso). */
export function applyVersion(root: string, version: string): string[] {
  parseSemver(version);
  const pj = join(root, "package.json");
  const j = JSON.parse(readFileSync(pj, "utf8")) as { version: string };
  j.version = version;
  writeFileSync(pj, JSON.stringify(j, null, 2) + "\n");
  const vf = join(root, "src", "version.ts");
  const src = readFileSync(vf, "utf8");
  if (!/export const VERSION = "[^"]+";/.test(src)) throw new Error("src/version.ts em formato inesperado");
  writeFileSync(vf, src.replace(/export const VERSION = "[^"]+";/, `export const VERSION = "${version}";`));
  return ["package.json", "src/version.ts"];
}

/** Dist-tag do npm: pré-releases vão para "next" para não virarem @latest. */
export const npmTagFor = (version: string): "latest" | "next" => (parseSemver(version).pre ? "next" : "latest");
