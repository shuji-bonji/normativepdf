/**
 * Inheritable entries of interactive form fields (ISO 32000-2 §12.7.4.1).
 *
 * A widget annotation or a terminal field often holds no `/FT`, `/Ff` or `/V`
 * of its own: Table 226 marks those entries inheritable, so their value is the
 * one on the nearest ancestor reached through `/Parent`. This reads upward
 * only. Walking the field tree down from `/AcroForm /Fields` (fully qualified
 * names, telling fields from widgets) is not here.
 *
 * 🔴 **Only the entries the tables mark inheritable are inherited.** The page
 * tree learnt this the hard way (R-7.7.3.3-2, `inheritedAttribute`). Table 226
 * marks `FT`, `Ff`, `V` and `DV`; `TU`, `TM`, `AA` and the rest are not, and a
 * field must not be handed its parent's tooltip. `Opt` is the awkward one:
 * Table 230 marks it inheritable for check boxes and radio buttons, and
 * Table 234 does not for choice fields. So `Opt` is followed only when the
 * `FT` read the same way is `Btn` (pdf-reader-mcp#130).
 *
 * **Never throws for what the file contains** (SPEC-NORMATIVEPDF-DOC-006). An
 * unreadable `/Parent`, a cycle and a chain deeper than
 * {@link MAX_FIELD_DEPTH} each stop the walk and are recorded; a `/Parent`
 * that resolves to null (an undefined reference, §7.3.10) means no parent.
 */

import { type CosDict, type CosObject, type CosRef, dictGet } from '../cos/types.js';

/** What reading a field's ancestors needs: the same shape as `PageTreeReader.resolve`. */
export interface FieldReader {
  resolve(value: CosObject): Promise<CosObject>;
}

/** Entries Table 226 marks inheritable. `Opt` is handled apart (Table 230 / Table 234). */
export const FIELD_INHERITABLE = ['FT', 'Ff', 'V', 'DV'] as const;

/** Steps up `/Parent` before giving up; the same bound as number and name trees (STRUCT-005). */
export const MAX_FIELD_DEPTH = 256;

/** Why the walk up `/Parent` stopped early. */
export type FieldWalkStopKind =
  /** Resolving the `/Parent` reference threw. */
  | 'unreadable-parent'
  /** The same `/Parent` reference was met a second time. */
  | 'repeated-reference'
  /** More than {@link MAX_FIELD_DEPTH} steps from the node. */
  | 'depth-exceeded';

export interface FieldWalkStop {
  readonly kind: FieldWalkStopKind;
  /** The `/Parent` reference the walk did not follow. */
  readonly ref: CosRef;
}

/** What {@link inheritedFieldAttribute} found. */
export interface InheritedFieldAttribute {
  /** The value as the dictionary holds it (not resolved). Undefined when nothing supplies it. */
  readonly value: CosObject | undefined;
  /** The dictionary the value was taken from: `node` itself or an ancestor. */
  readonly holder: CosDict | undefined;
  readonly stops: readonly FieldWalkStop[];
}

/** `node`, then each ancestor through `/Parent`, stopping where DOC-006 says to. */
async function* lineage(
  reader: FieldReader,
  node: CosDict,
  stops: FieldWalkStop[],
): AsyncGenerator<CosDict> {
  yield node;
  const seen = new Set<string>();
  let current = node;
  for (let depth = 1; ; depth += 1) {
    const parent = dictGet(current, 'Parent');
    if (parent === undefined) return;
    let resolved: CosObject;
    if (parent.kind === 'ref') {
      const key = `${parent.objectNumber} ${parent.generationNumber}`;
      if (seen.has(key)) {
        stops.push({ kind: 'repeated-reference', ref: parent });
        return;
      }
      if (depth > MAX_FIELD_DEPTH) {
        stops.push({ kind: 'depth-exceeded', ref: parent });
        return;
      }
      seen.add(key);
      try {
        resolved = await reader.resolve(parent);
      } catch {
        stops.push({ kind: 'unreadable-parent', ref: parent });
        return;
      }
    } else {
      // Table 226 says /Parent shall be an indirect reference. A direct dictionary
      // cannot form a cycle by reference, but the depth bound still holds.
      if (depth > MAX_FIELD_DEPTH) return;
      resolved = parent;
    }
    // A null (undefined reference, §7.3.10) or anything that is not a
    // dictionary is no parent: there is nothing above to read.
    if (resolved.kind !== 'dict') return;
    yield resolved;
    current = resolved;
  }
}

async function firstHolder(
  reader: FieldReader,
  node: CosDict,
  key: string,
  stops: FieldWalkStop[],
): Promise<{ value: CosObject | undefined; holder: CosDict | undefined }> {
  for await (const dict of lineage(reader, node, stops)) {
    const value = dictGet(dict, key);
    if (value !== undefined) return { value, holder: dict };
  }
  return { value: undefined, holder: undefined };
}

/**
 * The value of `key` for the field or widget `node`: its own, or for an
 * inheritable entry the nearest ancestor's through `/Parent`
 * (SPEC-NORMATIVEPDF-DOC-005). The value is returned as found, never merged.
 */
export async function inheritedFieldAttribute(
  reader: FieldReader,
  node: CosDict,
  key: string,
): Promise<InheritedFieldAttribute> {
  const stops: FieldWalkStop[] = [];
  const own = dictGet(node, key);
  if (own !== undefined) return { value: own, holder: node, stops };

  if (key === 'Opt') {
    // Table 230 (buttons) inherits /Opt; Table 234 (choice fields) does not.
    const ft = await firstHolder(reader, node, 'FT', stops);
    const type = ft.value === undefined ? undefined : await safeResolve(reader, ft.value);
    if (type?.kind !== 'name' || type.value !== 'Btn') {
      return { value: undefined, holder: undefined, stops };
    }
    // The FT walk already recorded where the lineage stops; do not record it twice.
    const found = await firstHolder(reader, node, key, []);
    return { ...found, stops };
  }

  if (!(FIELD_INHERITABLE as readonly string[]).includes(key)) {
    return { value: undefined, holder: undefined, stops };
  }
  const found = await firstHolder(reader, node, key, stops);
  return { ...found, stops };
}

async function safeResolve(reader: FieldReader, value: CosObject): Promise<CosObject | undefined> {
  try {
    return await reader.resolve(value);
  } catch {
    return undefined;
  }
}
