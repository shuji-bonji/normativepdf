/**
 * 書き込みの回数に比例する数の断片を持たない（#10・bytewriter-chunks）
 *
 * 0.10.1 の `ByteWriter` は `bytes()` に渡された断片を 1 つずつ持ち、名前とリテラル文字列は
 * 1 バイトごとに配列を作っていた。小さな `Uint8Array` は 1 個でヒープを約 219 バイト使うので、
 * S1000D Issue 7 を書き直すと `save()` の途中でヒープが 1,871 MB まで増えた（pdf-writer-mcp#39）。
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ByteWriter } from '../src/index.js';
import { retainedChunkCount } from '../src/serialize/object-writer.js';

describe('ByteWriter pieces (#10)', () => {
  it('SPEC-NORMATIVEPDF-SERIALIZE-002: 1 バイトの書き込みを 100 万回しても、断片は 16 個以下', () => {
    const writer = new ByteWriter();
    const count = 1_000_000;
    for (let i = 0; i < count; i += 1) writer.bytes(new Uint8Array([i & 0xff]));

    expect(retainedChunkCount(writer)).toBeLessThanOrEqual(16);
    expect(writer.length).toBe(count);
    const out = writer.toUint8Array();
    expect(out.length).toBe(count);
    for (let i = 0; i < count; i += 1) {
      if (out[i] !== (i & 0xff)) throw new Error(`byte ${i} is ${out[i]}`);
    }
  });

  it('大小の書き込みと ascii を混ぜても、書いた順につなげたバイト列と length を返す', () => {
    // 塊の境目をまたぐ書き込み・4 KiB ちょうど・その手前・大きな ascii を、決まった順に混ぜる
    const sizes = [1, 4095, 4096, 65535, 2, 70000, 3, 65536, 4097, 0, 1, 131072, 17];
    const writer = new ByteWriter();
    const expected: number[] = [];
    let seed = 1;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed & 0xff;
    };
    for (const [k, size] of sizes.entries()) {
      if (k % 3 === 2) {
        let text = '';
        for (let i = 0; i < size; i += 1) text += String.fromCharCode(0x20 + (next() % 0x5f));
        writer.ascii(text);
        for (let i = 0; i < text.length; i += 1) expected.push(text.charCodeAt(i));
      } else {
        const data = new Uint8Array(size);
        for (let i = 0; i < size; i += 1) data[i] = next();
        writer.bytes(data);
        for (const b of data) expected.push(b);
      }
    }
    expect(writer.length).toBe(expected.length);
    const out = writer.toUint8Array();
    expect(out.length).toBe(expected.length);
    expect(Buffer.from(out).equals(Buffer.from(expected))).toBe(true);
    // 2 回呼んでも同じものを返す
    expect(Buffer.from(writer.toUint8Array()).equals(Buffer.from(out))).toBe(true);
  });

  it('SPEC-NORMATIVEPDF-SERIALIZE-003: 4 MiB のリテラル文字列を持つ文書を、ヒープの上限 128 MiB で保存できる', () => {
    const viteNode = fileURLToPath(
      new URL('../node_modules/vite-node/vite-node.mjs', import.meta.url),
    );
    const script = fileURLToPath(new URL('./helpers/save-literal-strings.ts', import.meta.url));
    const run = spawnSync(process.execPath, ['--max-old-space-size=128', viteNode, script], {
      encoding: 'utf8',
      timeout: 120_000,
    });
    // 落ちたときに理由が読めるよう、標準エラーの末尾を添える
    expect({ status: run.status, stdout: run.stdout.trim() }, run.stderr.slice(-2000)).toEqual({
      status: 0,
      stdout: expect.stringMatching(/^ok \d+$/),
    });
  }, 150_000);
});
