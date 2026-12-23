/**
 * Tiny Zod-ish runtime schema for save data. Keeps the surface small:
 * primitives, object, array, optional, literal, union. Enough for typed
 * save games without pulling in a full validator.
 */

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface Schema<T> {
  /** Throw on invalid input. */
  parse(input: unknown): T;
  /** Non-throwing parse. */
  safeParse(input: unknown): ParseResult<T>;
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

function makeSchema<T>(check: (input: unknown) => ParseResult<T>): Schema<T> {
  return {
    parse(input) {
      const r = check(input);
      if (!r.ok) throw new Error(`[@flare-engine/storage] schema: ${r.error}`);
      return r.value;
    },
    safeParse(input) {
      return check(input);
    },
  };
}

function err(path: string, msg: string): ParseResult<never> {
  return { ok: false, error: path === '' ? msg : `${path}: ${msg}` };
}

function checkString(input: unknown, path: string): ParseResult<string> {
  if (typeof input !== 'string') return err(path, `expected string, got ${typeof input}`);
  return { ok: true, value: input };
}

function checkNumber(input: unknown, path: string): ParseResult<number> {
  if (typeof input !== 'number') return err(path, `expected number, got ${typeof input}`);
  // JSON has no NaN or Infinity: either would be saved as null and fail to load.
  if (!Number.isFinite(input)) return err(path, `expected finite number, got ${input}`);
  return { ok: true, value: input };
}

function checkBoolean(input: unknown, path: string): ParseResult<boolean> {
  if (typeof input !== 'boolean') return err(path, `expected boolean, got ${typeof input}`);
  return { ok: true, value: input };
}

type Check<T> = (input: unknown, path: string) => ParseResult<T>;

/**
 * The path-aware check of each schema built by `s`. Kept beside the schema, not
 * on it: a property would be carried into `{ ...s.number(), safeParse }`, and
 * the combinators would then run the copied check in place of that `safeParse`.
 */
const checks = new WeakMap<Schema<unknown>, Check<unknown>>();

function wrap<T>(check: Check<T>): Schema<T> {
  const schema = makeSchema<T>((input) => check(input, ''));
  checks.set(schema, check);
  return schema;
}

/**
 * The path-aware check of a schema built by `s`, or one made from the public
 * `safeParse` of any other `Schema`, whose error is then put under the path.
 */
function checkOf<T>(schema: Schema<T>): Check<T> {
  const own = checks.get(schema) as Check<T> | undefined;
  if (own !== undefined) return own;
  return (input, path) => {
    const r = schema.safeParse(input);
    return r.ok ? r : err(path, r.error);
  };
}

export const s = {
  string(): Schema<string> {
    return wrap(checkString);
  },
  number(): Schema<number> {
    return wrap(checkNumber);
  },
  boolean(): Schema<boolean> {
    return wrap(checkBoolean);
  },
  literal<L extends string | number | boolean>(value: L): Schema<L> {
    return wrap((input, path) => {
      if (input !== value) return err(path, `expected literal ${String(value)}`);
      return { ok: true, value: value };
    });
  },
  optional<T>(inner: Schema<T>): Schema<T | undefined> {
    const ic = checkOf(inner);
    return wrap<T | undefined>((input, path) => {
      if (input === undefined) return { ok: true, value: undefined };
      return ic(input, path);
    });
  },
  array<T>(item: Schema<T>): Schema<T[]> {
    const ic = checkOf(item);
    return wrap((input, path) => {
      if (!Array.isArray(input)) return err(path, `expected array, got ${typeof input}`);
      const out: T[] = [];
      for (let i = 0; i < input.length; i++) {
        const r = ic(input[i], `${path}[${i}]`);
        if (!r.ok) return r;
        out.push(r.value);
      }
      return { ok: true, value: out };
    });
  },
  object<Shape extends Record<string, Schema<unknown>>>(
    shape: Shape,
  ): Schema<{ [K in keyof Shape]: Infer<Shape[K]> }> {
    const entries = Object.entries(shape).map(([key, child]): [string, Check<unknown>] => [
      key,
      checkOf(child),
    ]);
    return wrap((input, path) => {
      if (input === null || typeof input !== 'object' || Array.isArray(input))
        return err(path, `expected object, got ${Array.isArray(input) ? 'array' : typeof input}`);
      const record = input as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (let i = 0; i < entries.length; i++) {
        const [key, check] = entries[i]!;
        const childPath = path === '' ? key : `${path}.${key}`;
        const r = check(record[key], childPath);
        if (!r.ok) return r;
        out[key] = r.value;
      }
      return { ok: true, value: out as { [K in keyof Shape]: Infer<Shape[K]> } };
    });
  },
  union<T extends Schema<unknown>[]>(...options: T): Schema<Infer<T[number]>> {
    const checks = options.map((o) => checkOf(o));
    return wrap((input, path) => {
      for (let i = 0; i < checks.length; i++) {
        const r = checks[i]!(input, path);
        if (r.ok) return { ok: true, value: r.value as Infer<T[number]> };
      }
      return err(path, 'no union variant matched');
    });
  },
};
