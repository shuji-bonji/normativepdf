/**
 * Byte-exact fixtures for cross-reference streams (§7.5.8), shared by
 * `xref-stream.test.ts` and `byte-source.test.ts`.
 */

const enc = (s: string) => new TextEncoder().encode(s);

export class Builder {
  readonly #parts: Uint8Array[] = [];
  #length = 0;

  get length(): number {
    return this.#length;
  }

  /** Append; returns the offset the part starts at. */
  add(part: string | Uint8Array): number {
    const bytes = typeof part === 'string' ? enc(part) : part;
    this.#parts.push(bytes);
    const at = this.#length;
    this.#length += bytes.length;
    return at;
  }

  bytes(): Uint8Array {
    const out = new Uint8Array(this.#length);
    let pos = 0;
    for (const part of this.#parts) {
      out.set(part, pos);
      pos += part.length;
    }
    return out;
  }
}

/** Big-endian fixed-width fields (§7.5.8.3: high-order byte first). */
export function entry(widths: readonly number[], fields: readonly number[]): Uint8Array {
  const total = widths.reduce((a, b) => a + b, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (let i = 0; i < widths.length; i += 1) {
    const w = widths[i] ?? 0;
    let v = fields[i] ?? 0;
    for (let b = w - 1; b >= 0; b -= 1) {
      out[pos + b] = v & 0xff;
      v = Math.floor(v / 256);
    }
    pos += w;
  }
  return out;
}

/**
 * Hybrid-reference file (§7.5.8.4), the clause's EXAMPLE reduced: a main
 * classic table (objects 0-1; the hidden objects would be free there), an
 * empty update table whose trailer carries Prev + XRefStm, and the
 * cross-reference stream (object 11) that reveals the hidden objects —
 * object 3 lives in object stream 2.
 */
export function buildHybrid(): {
  bytes: Uint8Array;
  mainOff: number;
  updateOff: number;
  xrefStmOff: number;
} {
  const pad = (n: number, w: number): string => n.toString().padStart(w, '0');
  const W3 = [1, 2, 2] as const;
  const b = new Builder();
  b.add('%PDF-1.7\n');
  const off1 = b.add('1 0 obj << /Type /Catalog /StructTreeRoot 3 0 R >> endobj\n');
  const pairs = '3 0 ';
  const stmData = `${pairs}<< /Type /StructTreeRoot >>`;
  const off2 = b.add(
    `2 0 obj << /Type /ObjStm /N 1 /First ${pairs.length} /Length ${stmData.length} >> stream\n${stmData}\nendstream endobj\n`,
  );
  const mainOff = b.add(
    `xref\n0 2\n0000000000 65535 f \n${pad(off1, 10)} 00000 n \ntrailer\n<< /Size 12 /Root 1 0 R >>\n`,
  );
  const xrefStmOff = b.length;
  const rows = [
    entry(W3, [1, off2, 0]), //       obj 2: the object stream
    entry(W3, [2, 2, 0]), //          obj 3: hidden, in objstm 2 at index 0
    entry(W3, [1, xrefStmOff, 0]), // obj 11: the cross-reference stream itself
  ];
  const dataLen = rows.reduce((a, r) => a + r.length, 0);
  const data = new Uint8Array(dataLen);
  let p = 0;
  for (const r of rows) {
    data.set(r, p);
    p += r.length;
  }
  b.add(
    `11 0 obj << /Type /XRef /Size 12 /Index [2 1 3 1 11 1] /W [1 2 2] /Length ${dataLen} >> stream\n`,
  );
  b.add(data);
  b.add('\nendstream endobj\n');
  const updateOff = b.add(
    `xref\n0 0\ntrailer\n<< /Size 12 /Root 1 0 R /Prev ${mainOff} /XRefStm ${xrefStmOff} >>\n`,
  );
  b.add(`startxref\n${updateOff}\n%%EOF\n`);
  return { bytes: b.bytes(), mainOff, updateOff, xrefStmOff };
}
