/**
 * Document-level encryption — the inverse of `document-decryptor.ts`.
 * §7.6.2 decides which strings and streams become ciphertext and which
 * the clause excepts; the same rules run in reverse here.
 *
 * The §7.6.2 exceptions, applied on the way out:
 * - the Encrypt dictionary object is never encrypted (`encryptPdf` builds
 *   it after transformation and never routes it through here);
 * - trailer /ID values are not objects, so they never reach `transform`;
 * - a signature dictionary's /Contents (recognised by a sibling
 *   /ByteRange) is left as-is;
 * - the document-level metadata stream is left plaintext when
 *   /EncryptMetadata is false;
 * - a cross-reference stream is never encrypted — but `encryptPdf` writes
 *   a classic table, so no such stream is produced here.
 *
 * For revision 6/7 the file key is used directly (no per-object key), so
 * `transform` needs no object number.
 */

import type { CosDict, CosObject, CosStream } from '../cos/types.js';
import { dictGet } from '../cos/types.js';
import { EncryptionError } from './standard-handler.js';
import { encryptBytes, type RandomBytes, type WriteMethod } from './standard-handler-writer.js';

/**
 * The write-side §7.6.2 transform: encrypts strings and stream bytes with
 * the file key, leaving the exempt objects alone (the module comment lists
 * the exemptions). The inverse of `DocumentDecryptor`.
 */
export class DocumentEncryptor {
  /** Turns one string or one stream body into ciphertext. */
  #cipher: (data: Uint8Array) => Uint8Array;
  readonly #encryptMetadata: boolean;
  /**
   * Set for the encryptor of an existing document
   * (SPEC-NORMATIVEPDF-ENCRYPT-004): streams this class cannot encrypt the
   * way the document's dictionary says are refused instead of written.
   */
  #forUpdate = false;

  constructor(
    method: WriteMethod,
    fileKey: Uint8Array,
    encryptMetadata: boolean,
    random: RandomBytes,
  ) {
    this.#cipher = (data) => encryptBytes(method, fileKey, data, random);
    this.#encryptMetadata = encryptMetadata;
  }

  /**
   * The encryptor for objects an incremental update adds to an already
   * encrypted document. `cipher` encrypts with that document's key, which
   * stays wherever the caller keeps it — this class never sees it.
   *
   * Differences from the whole-file encryptor, all from §7.6.2 / §7.5.8.2:
   * a cross-reference stream is returned untouched, and a stream that names
   * a /Crypt filter or an external file is refused (the first would need
   * the crypt filter its DecodeParms selects, the second shall not be
   * encrypted at all, and the reading side of this library handles neither
   * for writing back).
   */
  static forUpdate(
    cipher: (data: Uint8Array) => Uint8Array,
    encryptMetadata: boolean,
  ): DocumentEncryptor {
    const encryptor = new DocumentEncryptor('AESV3', new Uint8Array(0), encryptMetadata, () => {
      throw new Error('unreachable: the update encryptor uses the cipher it was given');
    });
    encryptor.#cipher = cipher;
    encryptor.#forUpdate = true;
    return encryptor;
  }

  /** Return `object` with every to-be-encrypted string and stream replaced by ciphertext. */
  transform(object: CosObject): CosObject {
    return this.#walk(object);
  }

  #walk(object: CosObject): CosObject {
    switch (object.kind) {
      case 'string':
        return {
          kind: 'string',
          bytes: this.#cipher(object.bytes),
          form: object.form,
        };
      case 'array':
        return { kind: 'array', items: object.items.map((item) => this.#walk(item)) };
      case 'dict':
        return this.#walkDict(object);
      case 'stream': {
        const type = dictGet(object.dict, 'Type');
        if (this.#forUpdate) {
          if (type?.kind === 'name' && type.value === 'XRef') {
            // §7.5.8.2: a cross-reference stream shall not be encrypted, and
            // neither shall the strings in its dictionary.
            return object;
          }
          refuseUnsupportedStream(object.dict);
        }
        const dict = this.#walkDict(object.dict);
        if (!this.#encryptMetadata && type?.kind === 'name' && type.value === 'Metadata') {
          return { kind: 'stream', dict, raw: object.raw };
        }
        return {
          kind: 'stream',
          dict,
          raw: this.#cipher(object.raw),
        };
      }
      default:
        return object;
    }
  }

  #walkDict(dict: CosDict): CosDict {
    const byteRange = dict.entries.has('ByteRange');
    const entries = new Map<string, CosObject>();
    for (const [key, value] of dict.entries) {
      if (byteRange && key === 'Contents' && value.kind === 'string') {
        // §7.6.2: the /Contents of a signature dictionary is not encrypted
        // — the ByteRange digest is computed over it in the clear.
        entries.set(key, value);
        continue;
      }
      entries.set(key, this.#walk(value));
    }
    return { kind: 'dict', entries };
  }
}

/** Refuse the streams the update encryptor has no rule for (SPEC-NORMATIVEPDF-ENCRYPT-004). */
function refuseUnsupportedStream(dict: CosDict): void {
  const filter = dictGet(dict, 'Filter');
  const names = filter === undefined ? [] : filter.kind === 'array' ? filter.items : [filter];
  if (names.some((f) => f.kind === 'name' && f.value === 'Crypt')) {
    throw new EncryptionError(
      'a stream whose Filter names /Crypt selects its own crypt filter (§7.4.10 Table 14); ' +
        'encrypting such a stream in an update is not supported',
    );
  }
  if (dictGet(dict, 'F') !== undefined) {
    throw new EncryptionError(
      'a stream with an F entry keeps its data in an external file, which shall not be encrypted (§7.6.2); ' +
        'writing such a stream in an encrypted update is not supported',
    );
  }
}

/** True when a stream carries /Type /Metadata (the document metadata stream). */
export function isMetadataStream(stream: CosStream): boolean {
  const type = dictGet(stream.dict, 'Type');
  return type?.kind === 'name' && type.value === 'Metadata';
}
