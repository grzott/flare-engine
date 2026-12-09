/** One `uniform` of an SkSL source, as a runtime effect reports it. */
export interface DeclaredUniform {
  name: string;
  /** The width of a vector or a matrix, and 1 for a scalar. */
  columns: number;
  /** The height of a matrix, 1 for a scalar or a vector, times the length of an array. */
  rows: number;
  /** Declared as `int` or as a vector of them. */
  isInteger: boolean;
  /** The index of its first float among all the uniforms' floats. */
  slot: number;
}

const COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const STATEMENT = /\buniform\b([^;{}]*)[;{}]/g;
const DECLARATOR = /^(\w+)(?:\s*\[\s*(\d+)\s*\])?$/;

// A child of the effect, not a uniform, as in Skia.
const CHILD_TYPES = new Set(['shader', 'colorFilter', 'blender']);

/**
 * The columns and rows of one value of `type`, as RN-Skia's `fromUniform` gives them: a scalar is
 * 1 by 1, a vector `N` by 1 and a matrix `N` by `N`. `null` for a type that is neither.
 */
const shapeOf = (type: string): { columns: number; rows: number; isInteger: boolean } | null => {
  if (/^(?:float|half)$/.test(type)) return { columns: 1, rows: 1, isInteger: false };
  if (type === 'int') return { columns: 1, rows: 1, isInteger: true };
  const vector = /^(float|half|vec|int|ivec)([234])$/.exec(type);
  if (vector !== null) {
    return {
      columns: Number(vector[2]),
      rows: 1,
      isInteger: vector[1] === 'int' || vector[1] === 'ivec',
    };
  }
  const matrix = /^(?:(?:float|half)([234])x\1|mat([234]))$/.exec(type);
  if (matrix !== null) {
    const side = Number(matrix[1] ?? matrix[2]);
    return { columns: side, rows: side, isInteger: false };
  }
  return null;
};

/**
 * The uniforms `sksl` declares, in declaration order, as the mocked runtime effects report them.
 * An array multiplies the rows by its length, and a `uniform shader` is a child, not a uniform,
 * as in Skia.
 *
 * Throws on a `uniform` declaration it cannot read, so that no uniform is ever left out of the
 * reflection without a test saying so.
 */
export function declaredUniforms(sksl: string): DeclaredUniform[] {
  const found: DeclaredUniform[] = [];
  let slot = 0;
  for (const [statement, body] of sksl.replace(COMMENT, ' ').matchAll(STATEMENT)) {
    const refuse = (): Error =>
      new Error(`mock: cannot read the uniform declaration "${statement.trim()}"`);
    const declaration = /^\s+(\w+)\s+(\S[\s\S]*)$/.exec(body ?? '');
    if (declaration === null || !statement.endsWith(';')) throw refuse();
    const type = declaration[1]!;
    const declarators = declaration[2]!.split(',').map((part) => DECLARATOR.exec(part.trim()));
    if (declarators.includes(null)) throw refuse();
    if (CHILD_TYPES.has(type)) continue;
    const shape = shapeOf(type);
    if (shape === null) throw refuse();
    for (const declarator of declarators) {
      const length = declarator![2] === undefined ? 1 : Number(declarator![2]);
      if (length < 1) throw refuse();
      const rows = shape.rows * length;
      found.push({
        name: declarator![1]!,
        columns: shape.columns,
        rows,
        isInteger: shape.isInteger,
        slot,
      });
      slot += shape.columns * rows;
    }
  }
  return found;
}

/** The reflection methods of a runtime effect compiled from `sksl`, shared by both mocks. */
export function uniformReflection(sksl: string): {
  getUniformCount(): number;
  getUniformFloatCount(): number;
  getUniformName(index: number): string;
  getUniform(index: number): DeclaredUniform;
} {
  const uniforms = declaredUniforms(sksl);
  const at = (index: number): DeclaredUniform => {
    const uniform = uniforms[index];
    if (uniform === undefined) throw new Error(`mock: there is no uniform ${index}`);
    return uniform;
  };
  return {
    getUniformCount: () => uniforms.length,
    getUniformFloatCount: () => uniforms.reduce((sum, u) => sum + u.columns * u.rows, 0),
    getUniformName: (index) => at(index).name,
    getUniform: (index) => ({ ...at(index) }),
  };
}
