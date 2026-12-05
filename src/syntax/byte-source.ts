/**
 * ByteSource — a synchronous, random-access view of a file's bytes, for
 * callers that do not want to hold the whole file in memory
 * (change byte-source; SPEC-NORMATIVEPDF-SYNTAX-004, FILE-010).
 *
 * This library does not know how the bytes are fetched (`fs`, HTTP, …); the
 * caller implements the interface. Reading is synchronous because object
 * parsing is: `PdfDocument#parseInUse` and the stream-Length resolver run
 * without awaiting. A caller that can only read asynchronously passes the
 * whole file as a `Uint8Array`, as before.
 *
 * Which bytes are read changes; how they are interpreted does not. Reading a
 * file from its end is what the standard asks of a reader (ISO 32000-2
 * R-7.5.5-1: "PDF processors should read a PDF file from its end").
 */

/** A synchronous, random-access view of a file's bytes. */
export interface ByteSource {
  /** Total length of the file in bytes. */
  readonly length: number;
  /**
   * Bytes `[start, end)`, clamped to `[0, length]`. The result may share the
   * source's storage: callers in this library copy whatever they keep.
   */
  read(start: number, end: number): Uint8Array;
  /** Preferred size of one read, in bytes. Defaults to {@link DEFAULT_BLOCK_SIZE}. */
  readonly blockSize?: number;
}

/** What the parser accepts: the whole file, or a source to read it from. */
export type ByteInput = Uint8Array | ByteSource;

/** Block size when the source does not state one. */
export const DEFAULT_BLOCK_SIZE = 65_536;

/** True for a {@link ByteSource}, false for a `Uint8Array`. */
export function isByteSource(input: ByteInput): input is ByteSource {
  return !(input instanceof Uint8Array);
}

/** Total length of the input in bytes. */
export function inputLength(input: ByteInput): number {
  return input.length;
}

/** Block size used for a source (at least 1). */
export function blockSizeOf(source: ByteSource): number {
  const size = source.blockSize ?? DEFAULT_BLOCK_SIZE;
  return Number.isInteger(size) && size >= 1 ? size : DEFAULT_BLOCK_SIZE;
}

/** First index at or after `from` where `seq` occurs, or -1. */
export function indexOfSequence(input: ByteInput, seq: readonly number[], from: number): number {
  if (!isByteSource(input)) {
    outer: for (let i = from; i <= input.length - seq.length; i += 1) {
      for (let j = 0; j < seq.length; j += 1) {
        if (input[i + j] !== seq[j]) {
          continue outer;
        }
      }
      return i;
    }
    return -1;
  }
  const size = blockSizeOf(input);
  const length = input.length;
  const start0 = Math.max(0, from);
  for (let start = start0 - (start0 % size); start < length; start += size) {
    // Overlap seq.length - 1 bytes into the next block so a match that
    // straddles the boundary is seen from the block it starts in.
    const buf = input.read(start, Math.min(length, start + size + seq.length - 1));
    const first = Math.max(0, start0 - start);
    const last = Math.min(size - 1, buf.length - seq.length);
    outer: for (let i = first; i <= last; i += 1) {
      for (let j = 0; j < seq.length; j += 1) {
        if (buf[i + j] !== seq[j]) {
          continue outer;
        }
      }
      return start + i;
    }
  }
  return -1;
}

/** Last index where `seq` occurs, or -1. */
export function lastIndexOfSequence(input: ByteInput, seq: readonly number[]): number {
  if (!isByteSource(input)) {
    outer: for (let i = input.length - seq.length; i >= 0; i -= 1) {
      for (let j = 0; j < seq.length; j += 1) {
        if (input[i + j] !== seq[j]) {
          continue outer;
        }
      }
      return i;
    }
    return -1;
  }
  const size = blockSizeOf(input);
  const length = input.length;
  if (length < seq.length) {
    return -1;
  }
  for (let start = length - 1 - ((length - 1) % size); start >= 0; start -= size) {
    const buf = input.read(start, Math.min(length, start + size + seq.length - 1));
    outer: for (let i = Math.min(size - 1, buf.length - seq.length); i >= 0; i -= 1) {
      for (let j = 0; j < seq.length; j += 1) {
        if (buf[i + j] !== seq[j]) {
          continue outer;
        }
      }
      return start + i;
    }
  }
  return -1;
}
