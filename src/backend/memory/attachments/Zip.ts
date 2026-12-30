import { crc32, inflateRawSync } from "node:zlib";

export interface ZipEntry { name: string; method: number; csize: number; usize: number; crc: number; offset: number; encrypted: boolean; unsafe: boolean }
export interface ZipLimits { maxEntries: number; maxEntryBytes: number; maxTotalBytes: number; maxRatio: number }
export const DEFAULT_ZIP_LIMITS: ZipLimits = { maxEntries: 500, maxEntryBytes: 10 * 1024 * 1024, maxTotalBytes: 50 * 1024 * 1024, maxRatio: 100 };

export class ZipError extends Error {}

const isUnsafeName = (n: string): boolean => n.startsWith("/") || n.includes("\\") || /(^|\/)\.\.(\/|$)/.test(n) || /^[A-Za-z]:/.test(n) || n.includes("\0");

/** Leitor de ZIP em memória (store e deflate). Sem ZIP64. Nunca grava em disco. */
export function listZip(buf: Buffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipEntry[] {
  const min = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ZipError("não é um ZIP válido (EOCD não encontrado)");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new ZipError("ZIP64 não suportado");
  if (count > limits.maxEntries) throw new ZipError(`ZIP com ${count} entradas excede o limite de ${limits.maxEntries}`);
  const out: ZipEntry[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new ZipError("diretório central corrompido");
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    if (csize === 0xffffffff || usize === 0xffffffff || offset === 0xffffffff) throw new ZipError("ZIP64 não suportado");
    const name = buf.toString("utf8", p + 46, p + 46 + nl);
    total += usize;
    if (usize > limits.maxEntryBytes) throw new ZipError(`entrada "${name}" excede ${limits.maxEntryBytes} bytes descomprimidos`);
    if (total > limits.maxTotalBytes) throw new ZipError(`ZIP excede ${limits.maxTotalBytes} bytes descomprimidos no total`);
    if (csize > 0 && usize / csize > limits.maxRatio) throw new ZipError(`entrada "${name}" com razão de compressão suspeita (possível zip bomb)`);
    out.push({ name, method, csize, usize, crc, offset, encrypted: (flags & 1) === 1, unsafe: isUnsafeName(name) });
    p += 46 + nl + el + cl;
  }
  return out;
}

export function readEntry(buf: Buffer, e: ZipEntry): Buffer {
  if (e.encrypted) throw new ZipError(`entrada "${e.name}" é criptografada`);
  if (e.unsafe) throw new ZipError(`nome de entrada inseguro: ${e.name}`);
  if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== 0x04034b50) throw new ZipError("cabeçalho local inválido");
  const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
  const raw = buf.subarray(start, start + e.csize);
  let data: Buffer;
  if (e.method === 0) data = raw;
  else if (e.method === 8) data = inflateRawSync(raw, { maxOutputLength: e.usize + 1 }); // não deixa passar do tamanho declarado
  else throw new ZipError(`método de compressão ${e.method} não suportado`);
  if (data.length !== e.usize) throw new ZipError(`tamanho de "${e.name}" não confere com o cabeçalho`);
  if (crc32(data) !== e.crc) throw new ZipError(`CRC inválido em "${e.name}"`);
  return data;
}
