/**
 * Structure-tree fixtures (§14.7.2), held as objects in a store.
 *
 * **Why these are needed at all.** Counted over 2,913 corpus files and S1000D
 * Issue 4.2 (2026-12-24): unreadable references, elements shared by two
 * parents, elements without `/S`, an MCID without a `/Pg`, and every other
 * shape `readStructTree` records occur zero times. The corpus can show a
 * change broke nothing; it can never show one of these detectors fires.
 */

import type { CosDict, CosObject } from '../../src/index.js';
import { arr, dict, int, ObjectStore, ref } from './key-trees.js';

export { arr, dict, int, ObjectStore, ref };

export const name = (value: string): CosObject => ({ kind: 'name', value });

/** The object number every fixture puts the structure tree root at. */
export const ROOT = 1;

/** A structure element dictionary: `/S` plus whatever else. Pass `S: null`-less entries to omit `/S`. */
export const elem = (type: string | null, entries: Record<string, CosObject> = {}): CosDict =>
  dict({ ...(type === null ? {} : { S: name(type) }), ...entries });

export const mcr = (entries: Record<string, CosObject>): CosDict =>
  dict({ Type: name('MCR'), ...entries });

export const objr = (entries: Record<string, CosObject>): CosDict =>
  dict({ Type: name('OBJR'), ...entries });

/** A store holding a structure tree root with the given `/K`, and the objects given by number. */
export function tree(
  rootKids: CosObject | null,
  objects: Record<number, CosObject> = {},
): ObjectStore {
  const store = new ObjectStore();
  store.put(
    ROOT,
    dict({ Type: name('StructTreeRoot'), ...(rootKids === null ? {} : { K: rootKids }) }),
  );
  for (const [number, object] of Object.entries(objects)) {
    store.put(Number(number), object);
  }
  return store;
}
