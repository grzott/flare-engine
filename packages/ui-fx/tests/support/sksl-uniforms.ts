/** One `uniform` of an SkSL source, as a runtime effect reports it. */
export interface DeclaredUniform {
  name: string;
  columns: number;
  rows: number;
  /** Declared as `int` or as a vector of them. */
  isInteger: boolean;
  /** The index of its first float among all the uniforms' floats. */
  slot: number;
}

const DECLARATION = /\buniform\s+(\w+)\s+(\w+)\s*;/g;

/**
 * The float count of a scalar or vector type: `float` and `int` are 1, `float2`, `half2`, `vec2`
 * and `int2` are 2.
 */
const floatsOf = (type: string): number => {
  const size = /^(?:float|half|vec|int)([234])$/.exec(type);
  return size === null ? 1 : Number(size[1]);
};

/**
 * The uniforms `sksl` declares, in declaration order, as the mocked runtime effects report them.
 * A `uniform shader` is a child, not a uniform, as in Skia.
 */
export function declaredUniforms(sksl: string): DeclaredUniform[] {
  const found: DeclaredUniform[] = [];
  let slot = 0;
  for (const [, type, name] of sksl.matchAll(DECLARATION)) {
    if (type === 'shader') continue;
    const columns = floatsOf(type!);
    const isInteger = /^int[234]?$/.test(type!);
    found.push({ name: name!, columns, rows: 1, isInteger, slot });
    slot += columns;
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
