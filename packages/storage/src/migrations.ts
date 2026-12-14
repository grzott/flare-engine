/**
 * Forward-only versioned migration step. Each migration lifts data from
 * `version - 1` to `version`. The runner applies every step whose version is
 * greater than the stored version and less than or equal to the target.
 */
export interface Migration {
  version: number;
  migrate: (old: unknown) => unknown;
}

/** The `{ version, data }` wrapper every stored slot and document is persisted in. */
export interface VersionedEnvelope {
  version: number;
  data: unknown;
}

export function isVersionedEnvelope(x: unknown): x is VersionedEnvelope {
  return (
    x !== null &&
    typeof x === 'object' &&
    typeof (x as VersionedEnvelope).version === 'number' &&
    'data' in (x as Record<string, unknown>)
  );
}

/**
 * Run every migration whose `version` is strictly greater than `from` and
 * less than or equal to `to`, in ascending version order. Throws if the
 * migrations list has gaps, duplicates, or non-positive versions, or if `to`
 * is lower than the highest migration version while `from < to`.
 *
 * A gap is a missing version between two listed steps. A version in
 * `(from, to]` with no step below the lowest or above the highest listed
 * version is a bump that changes nothing: it does not throw, and the data
 * passes through that version as it is.
 *
 * @example
 * // No v2 step: the v3 step receives v1-shaped data.
 * runMigrations(data, 1, 3, [{ version: 3, migrate }]);
 * // No steps at all: returns `data` unchanged.
 * runMigrations(data, 1, 3, []);
 * // Throws: v2 is missing between two listed steps.
 * runMigrations(data, 0, 3, [{ version: 1, migrate }, { version: 3, migrate }]);
 */
export function runMigrations(
  data: unknown,
  from: number,
  to: number,
  migrations: readonly Migration[],
): unknown {
  if (from === to) return data;
  if (from > to)
    throw new Error(`[@flare-engine/storage] cannot migrate backwards (${from} → ${to})`);

  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  for (let i = 0; i < sorted.length; i++) {
    const m = sorted[i]!;
    if (m.version <= 0 || !Number.isInteger(m.version))
      throw new Error('[@flare-engine/storage] migration version must be a positive integer');
    if (i > 0 && sorted[i - 1]!.version === m.version)
      throw new Error(`[@flare-engine/storage] duplicate migration version ${m.version}`);
    if (i > 0 && m.version !== sorted[i - 1]!.version + 1)
      throw new Error(
        `[@flare-engine/storage] migration gap between version ${sorted[i - 1]!.version} and ${m.version}`,
      );
  }
  if (sorted.length > 0 && sorted[sorted.length - 1]!.version > to)
    throw new Error(
      `[@flare-engine/storage] highest migration version ${sorted[sorted.length - 1]!.version} exceeds target ${to}`,
    );

  let current = data;
  for (let i = 0; i < sorted.length; i++) {
    const m = sorted[i]!;
    if (m.version > from && m.version <= to) {
      current = m.migrate(current);
    }
  }
  return current;
}
