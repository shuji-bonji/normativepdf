/**
 * ByteCursor — the single place where index access into the input buffer
 * happens (docs/adr/0002-type-strictness.md: bounds checking is quarantined
 * here so `noUncheckedIndexedAccess` friction does not spread through the
 * lexer and parsers).
 *
 * Out-of-range reads return the {@link EOF} sentinel (-1), which no byte
 * classifier accepts. This is an implementation choice, not a claim about
 * PDF syntax.
 */

import { EOF, isNewline, isWhitespace } from './byte-classes.js';
import { type ByteInput, type ByteSource, blockSizeOf, isByteSource } from './byte-source.js';

/**
 * Position-tracked cursor over the file's raw bytes — the layer the lexer
 * (`nextToken`) and the raw stream reader share, so token reading and byte
 * reading stay in step (§7.2).
 */
export class ByteCursor {
  /**
   * The bytes currently held: the whole input for a `Uint8Array`, or one
   * block for a {@link ByteSource} (SPEC-NORMATIVEPDF-SYNTAX-004).
   */
  #window: Uint8Array;
  /** Offset of `#window[0]` in the input. */
  #windowStart: number;
  readonly #length: number;
  readonly #source: ByteSource | undefined;
  readonly #blockSize: number;
  #pos: number;

  constructor(input: ByteInput, pos = 0) {
    if (isByteSource(input)) {
      this.#source = input;
      this.#blockSize = blockSizeOf(input);
      this.#window = new Uint8Array(0);
      this.#windowStart = 0;
    } else {
      this.#source = undefined;
      this.#blockSize = input.length;
      this.#window = input;
      this.#windowStart = 0;
    }
    this.#length = input.length;
    this.#pos = pos;
  }

  /** Byte at absolute index `i`, loading the block that holds it if needed. */
  #byteAt(i: number): number {
    const rel = i - this.#windowStart;
    const b = this.#window[rel];
    if (b !== undefined) {
      return b;
    }
    if (this.#source === undefined || i < 0 || i >= this.#length) {
      return EOF;
    }
    const start = i - (i % this.#blockSize);
    this.#window = this.#source.read(start, Math.min(this.#length, start + this.#blockSize));
    this.#windowStart = start;
    return this.#window[i - start] ?? EOF;
  }

  /** Current byte offset from the start of the buffer. */
  get pos(): number {
    return this.#pos;
  }

  /** Total length of the underlying buffer. */
  get length(): number {
    return this.#length;
  }

  get atEnd(): boolean {
    return this.#pos >= this.#length;
  }

  /** Byte at current position + offset, or {@link EOF}. Does not advance. */
  peek(offset = 0): number {
    // Fast path: inside the window (always, for a Uint8Array).
    const b = this.#window[this.#pos + offset - this.#windowStart];
    return b !== undefined ? b : this.#byteAt(this.#pos + offset);
  }

  /** Byte at current position; advances by one. Returns {@link EOF} at end. */
  next(): number {
    const b = this.peek();
    if (b !== EOF) {
      this.#pos += 1;
    }
    return b;
  }

  /** Advance by n bytes (clamped to the buffer end). */
  advance(n = 1): void {
    this.#pos = Math.min(this.#pos + n, this.#length);
  }

  /** True and advances if the current byte equals `byte`; false otherwise. */
  tryConsume(byte: number): boolean {
    if (this.peek() === byte) {
      this.#pos += 1;
      return true;
    }
    return false;
  }

  /**
   * Consume one EOL marker per ISO 32000-2 §7.2.3: CR, LF, or CRLF
   * ("The combination of a CARRIAGE RETURN followed immediately by a
   * LINE FEED shall be treated as one EOL marker"). Returns true if a
   * marker was consumed.
   */
  tryConsumeEol(): boolean {
    const b = this.peek();
    if (b === 0x0d) {
      this.#pos += 1;
      if (this.peek() === 0x0a) {
        this.#pos += 1;
      }
      return true;
    }
    if (b === 0x0a) {
      this.#pos += 1;
      return true;
    }
    return false;
  }

  /**
   * Skip white-space (Table 1) and comments (§7.2.4: a comment runs from
   * `%` to before the EOL marker and "shall be treated as a single
   * white-space character"). The `%PDF-n.m` / `%%EOF` comments of §7.5 are
   * significant to the *file-structure* parser, which reads them before
   * handing offsets to token-level code — at token level every comment is
   * white-space.
   */
  skipWhitespaceAndComments(): void {
    for (;;) {
      const b = this.peek();
      if (isWhitespace(b)) {
        this.#pos += 1;
        continue;
      }
      if (b === 0x25 /* % */) {
        this.#pos += 1;
        while (!this.atEnd && !isNewline(this.peek())) {
          this.#pos += 1;
        }
        continue;
      }
      return;
    }
  }

  /** Copy of `n` bytes starting at `start` (clamped). Never throws. */
  slice(start: number, end: number): Uint8Array {
    if (this.#source === undefined) {
      return this.#window.slice(start, end);
    }
    // Uint8Array.prototype.slice semantics: negative indices count from the end.
    const clamp = (n: number) =>
      n < 0 ? Math.max(this.#length + n, 0) : Math.min(n, this.#length);
    const s = clamp(start);
    const e = clamp(end);
    if (e <= s) {
      return new Uint8Array(0);
    }
    const ws = this.#windowStart;
    if (s >= ws && e <= ws + this.#window.length) {
      return this.#window.slice(s - ws, e - ws);
    }
    // A copy: the source may hand out its own storage.
    return this.#source.read(s, e).slice();
  }

  /** True if the bytes at the current position equal `expected` (no advance). */
  matches(expected: readonly number[]): boolean {
    for (let i = 0; i < expected.length; i += 1) {
      if (this.peek(i) !== expected[i]) {
        return false;
      }
    }
    return true;
  }

  /** Reposition the cursor (used by xref-driven random access and recovery). */
  seek(pos: number): void {
    this.#pos = Math.max(0, Math.min(pos, this.#length));
  }
}
