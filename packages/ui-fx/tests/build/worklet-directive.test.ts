import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PKG = join(import.meta.dir, '..', '..');
const SRC = join(PKG, 'src');
const DIST = join(PKG, 'dist');

/** A function body whose first statement is the directive, in either quote style. */
const WORKLET_BODY = /\{\s*(['"])worklet\1/g;

const IDENTIFIER_AT_END = /([\w$]+)$/;
const FUNCTION_NAME = /\bfunction\s+([\w$]+)/g;

/** The index of the `(` that the `)` at `close` closes. */
const openingParen = (text: string, close: number): number => {
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    if (text[i] === ')') depth++;
    else if (text[i] === '(' && --depth === 0) return i;
  }
  throw new Error('a ) with no ( before it');
};

/** The index of the `)` that closes the `(` at `open`, or -1 when nothing does. */
const closingParen = (text: string, open: number): number => {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  return -1;
};

/** The index of the `(` of the call whose arguments hold position `at`. */
const enclosingCall = (text: string, at: number): number => {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    if (text[i] === ')') depth++;
    else if (text[i] === '(' && depth-- === 0) return i;
  }
  throw new Error('an argument with no call around it');
};

// A bundler gives the second top-level `written` of a chunk the name `written$1`.
const unsuffixed = (name: string): string => name.replace(/\$\d+$/, '');

/**
 * A name for the function whose body opens at the `{` that ends `head`. A function declaration
 * and an arrow function held in a variable are named as they are; an arrow function passed to a
 * call is named after the call, as `useFrameCallback()`. The name is the same in the source and
 * in both builds of it. Any other shape throws, so that a worklet this cannot name fails the gate.
 */
const workletName = (head: string): string => {
  const before = head.trimEnd();
  if (!before.endsWith('=>')) {
    const last = [...before.matchAll(FUNCTION_NAME)].at(-1);
    // Between the name and the body: type parameters, the parameter list, a return type.
    const rest = last === undefined ? '' : before.slice(last.index + last[0].length);
    const open = rest.indexOf('(');
    const close = open === -1 ? -1 : closingParen(rest, open);
    if (
      last === undefined ||
      close === -1 ||
      !/^\s*(<[^()]*>)?\s*$/.test(rest.slice(0, open)) ||
      !/^\s*(:[^;()]*)?$/.test(rest.slice(close + 1))
    ) {
      throw new Error(`cannot name the worklet after: ${before.slice(-120)}`);
    }
    return unsuffixed(last[1]!);
  }
  const close = before.lastIndexOf(')');
  // Between the parameter list and the arrow there is a return type at most.
  if (!/^\)\s*(:[^;()]*)?=>$/.test(before.slice(close))) {
    throw new Error(`cannot name the worklet after: ${before.slice(-120)}`);
  }
  const open = openingParen(before, close);
  // What is left once the type parameters of `<T>(value: T) => …` are gone.
  const lead = before
    .slice(0, open)
    .trimEnd()
    .replace(/<[^<>]*>$/, '')
    .trimEnd();
  if (lead.endsWith('=')) {
    const name = lead.slice(0, -1).trimEnd().match(IDENTIFIER_AT_END);
    if (name === null) throw new Error(`cannot name the worklet after: ${lead.slice(-120)}`);
    return unsuffixed(name[1]!);
  }
  // The CommonJS build calls an import as `(0, module.useFrameCallback)(…)`.
  const callee = before
    .slice(0, enclosingCall(before, open))
    .trimEnd()
    .replace(/\)$/, '')
    .match(IDENTIFIER_AT_END);
  if (callee === null) throw new Error(`cannot name the worklet after: ${lead.slice(-120)}`);
  return `${unsuffixed(callee[1]!)}()`;
};

/** The name of every worklet function in `text`, in the order they are written. */
const workletsIn = (text: string): string[] =>
  [...text.matchAll(WORKLET_BODY)].map((match) => workletName(text.slice(0, match.index)));

/** The name of every worklet function in `files`, sorted, one entry per function. */
const workletsOf = (files: readonly string[]): string[] =>
  files.flatMap((file) => workletsIn(readFileSync(file, 'utf8'))).sort();

const filesUnder = (dir: string, extension: RegExp): string[] => {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...filesUnder(full, extension));
    else if (extension.test(entry.name)) found.push(full);
  }
  return found;
};

const sourceFiles = (): string[] => filesUnder(SRC, /\.tsx?$/);
const esmFiles = (): string[] => filesUnder(DIST, /\.mjs$/);
const cjsFiles = (): string[] => filesUnder(DIST, /(?<!\.m)\.js$/);

describe("dist keeps the 'worklet' directive", () => {
  test('the package is built', () => {
    // Without this an unbuilt package would compare nothing against nothing and pass.
    expect(existsSync(DIST)).toBe(true);
    expect(esmFiles().length).toBeGreaterThan(0);
    expect(cjsFiles().length).toBeGreaterThan(0);
  });

  test('src has worklet functions to keep', () => {
    expect(workletsOf(sourceFiles()).length).toBeGreaterThan(0);
  });

  // One entry per function, so a directive lost by one function is not made up for by another
  // function that the build wrote out twice.
  test('the ESM build has the worklet functions of src, each as often as src has it', () => {
    expect(workletsOf(esmFiles())).toEqual(workletsOf(sourceFiles()));
  });

  test('the CJS build has the worklet functions of src, each as often as src has it', () => {
    expect(workletsOf(cjsFiles())).toEqual(workletsOf(sourceFiles()));
  });
});

describe('the matcher itself', () => {
  test('counts a directive and ignores the bare word', () => {
    const sample = 'function a() {\n  \'worklet\';\n}\nconst b = () => { "worklet"; };\n// worklet';
    expect(sample.match(WORKLET_BODY)?.length).toBe(2);
  });

  test('names a function declaration, in src and as a build renames it', () => {
    const src =
      "export function written<T>(\n  value: T,\n): T {\n  'worklet';\n  return value;\n}";
    const dist = 'function written$3(value) {\n\t"worklet";\n\treturn value;\n}';
    expect(workletsIn(src)).toEqual(['written']);
    expect(workletsIn(dist)).toEqual(['written']);
  });

  test('names an arrow function after the variable that holds it', () => {
    const src =
      "const cut = <T extends Float32Array>(buffer: T): T => {\n  'worklet';\n  return buffer;\n};";
    const dist = 'const cut = (buffer) => {\n\t"worklet";\n\treturn buffer;\n};';
    expect(workletsIn(src)).toEqual(['cut']);
    expect(workletsIn(dist)).toEqual(['cut']);
  });

  test('names an arrow function passed to a call after the call, in all three spellings', () => {
    const src = "const style = useAnimatedStyle((): ViewStyle => {\n  'worklet';\n}, [progress]);";
    const esm = 'style: useAnimatedStyle(() => {\n\t"worklet";\n}, [progress])';
    const cjs = 'style: (0, react_native_reanimated.useAnimatedStyle)(() => {\n\t"worklet";\n})';
    expect(workletsIn(src)).toEqual(['useAnimatedStyle()']);
    expect(workletsIn(esm)).toEqual(['useAnimatedStyle()']);
    expect(workletsIn(cjs)).toEqual(['useAnimatedStyle()']);
  });

  test('names a callback after its call when other arguments come first', () => {
    const src =
      "t.value = withTiming(\n  c.duration,\n  { duration: c.duration * 1000, easing: Easing.linear },\n  (finished) => {\n    'worklet';\n  },\n);";
    expect(workletsIn(src)).toEqual(['withTiming()']);
  });

  test('tells two functions of one file apart, in order', () => {
    const sample =
      "function first() {\n  'worklet';\n}\nfunction plain() {}\nfunction second() {\n  'worklet';\n}";
    expect(workletsIn(sample)).toEqual(['first', 'second']);
  });

  test('refuses a function it cannot name', () => {
    const method = "const preset = {\n  pose(t, out) {\n    'worklet';\n  },\n};";
    expect(() => workletsIn(method)).toThrow('cannot name the worklet');
  });
});
