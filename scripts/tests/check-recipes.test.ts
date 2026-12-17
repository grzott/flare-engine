import { afterAll, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkRecipes, findFormatProblems, RULES } from '../check-recipes.mjs';

const ROOT = join(import.meta.dir, '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'check-recipes.mjs');
const RECIPES_DIR = join(ROOT, 'docs', 'recipes');

const FENCE = '```';

/** A guide that meets every rule; each test breaks one thing in it. */
const GOOD = [
  '# Bake a cake',
  '',
  'How to bake a cake with `@flare-engine/oven`, version 1.2 or later.',
  '',
  '## Mix',
  '',
  'Read the [oven README](https://example.com/oven#heat) first. `Array<number>` is code, not HTML.',
  '',
  `${FENCE}ts`,
  '# not a heading',
  'const tag = "<div>";',
  'const link = "[x](./y.md)";',
  FENCE,
  '',
  '### Bake',
  '',
  'See <https://example.com/timer> for timings.',
  '',
].join('\n');

const rulesOf = (source: string): string[] => findFormatProblems(source).map((p) => p.rule);

describe('findFormatProblems', () => {
  it('passes a guide that meets every rule', () => {
    expect(findFormatProblems(GOOD)).toEqual([]);
  });

  it('fails a first line that is not a level-one title', () => {
    expect(findFormatProblems(GOOD.replace('# Bake a cake', '## Bake a cake'))).toEqual([
      { line: 1, rule: RULES.title },
    ]);
    expect(rulesOf(`\n${GOOD}`)).toContain(RULES.title);
  });

  it('fails a first paragraph of two sentences', () => {
    const source = GOOD.replace('1.2 or later.', '1.2 or later. It takes an hour.');
    expect(findFormatProblems(source)).toEqual([{ line: 3, rule: RULES.summary }]);
  });

  it('fails a first paragraph that does not end as a sentence', () => {
    expect(rulesOf(GOOD.replace('1.2 or later.', '1.2 or later'))).toEqual([RULES.summary]);
  });

  it('fails a guide that opens with something other than a paragraph', () => {
    const source = GOOD.replace(/^How to bake.*$/m, '- How to bake a cake.');
    expect(findFormatProblems(source)).toEqual([{ line: 3, rule: RULES.summary }]);
    expect(rulesOf('# Bake a cake\n')).toEqual([RULES.summary]);
  });

  it('reads a summary wrapped over several lines as one paragraph', () => {
    const source = GOOD.replace('with `@flare-engine/oven`, ', 'with `@flare-engine/oven`,\n');
    expect(findFormatProblems(source)).toEqual([]);
  });

  it('fails a second level-one heading and a level-four heading', () => {
    expect(findFormatProblems(GOOD.replace('## Mix', '# Mix'))).toEqual([
      { line: 5, rule: RULES.headings },
    ]);
    expect(findFormatProblems(GOOD.replace('### Bake', '#### Bake'))).toEqual([
      { line: 15, rule: RULES.headings },
    ]);
  });

  it('fails a code fence without a language, on its opening line only', () => {
    expect(findFormatProblems(GOOD.replace(`${FENCE}ts`, FENCE))).toEqual([
      { line: 9, rule: RULES.fenceLanguage },
    ]);
    expect(findFormatProblems(GOOD.replace(`${FENCE}ts`, '~~~'))).toContainEqual({
      line: 9,
      rule: RULES.fenceLanguage,
    });
  });

  it('accepts a language followed by more words', () => {
    expect(findFormatProblems(GOOD.replace(`${FENCE}ts`, `${FENCE}ts no-check`))).toEqual([]);
  });

  it('fails a relative link, an anchor link and a relative link definition', () => {
    for (const target of ['../README.md', './other.md', '#mix', 'http://example.com/oven']) {
      const source = GOOD.replace('https://example.com/oven#heat', target);
      expect(findFormatProblems(source)).toEqual([{ line: 7, rule: RULES.absoluteLinks }]);
    }
    expect(findFormatProblems(`${GOOD}\n[oven]: ../oven.md\n`)).toEqual([
      { line: 19, rule: RULES.absoluteLinks },
    ]);
    expect(findFormatProblems(`${GOOD}\n[oven]: https://example.com/oven\n`)).toEqual([]);
  });

  it('fails raw HTML outside code', () => {
    for (const html of ['<br>', '<img src="a.png" />', '</details>', '<!-- note -->']) {
      const source = GOOD.replace('See <https', `${html} See <https`);
      expect(findFormatProblems(source)).toEqual([{ line: 17, rule: RULES.noHtml }]);
    }
  });

  it('reports every broken rule of a guide, in line order', () => {
    const source = GOOD.replace('## Mix', '# Mix').replace(`${FENCE}ts`, FENCE);
    expect(findFormatProblems(source)).toEqual([
      { line: 5, rule: RULES.headings },
      { line: 9, rule: RULES.fenceLanguage },
    ]);
  });
});

describe('docs/recipes', () => {
  it('every guide meets the how-to format', () => {
    const { files, problems } = checkRecipes(RECIPES_DIR);
    expect(files.length).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});

describe('check-recipes CLI', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'check-recipes-'));

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const run = (dir: string) => {
    const r = spawnSync(process.execPath, [SCRIPT, dir], { cwd: scratch, encoding: 'utf8' });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };

  it('passes a real guide and names the count', () => {
    const dir = mkdtempSync(join(scratch, 'ok-'));
    writeFileSync(join(dir, 'bullet-pool.md'), readFileSync(join(RECIPES_DIR, 'bullet-pool.md')));
    const r = run(dir);
    expect(r.out).toContain('check-recipes: OK, 1 guide(s)');
    expect(r.code).toBe(0);
  });

  it('fails a real guide whose code fence lost its language, naming the file and the rule', () => {
    const dir = mkdtempSync(join(scratch, 'bad-'));
    const source = readFileSync(join(RECIPES_DIR, 'bullet-pool.md'), 'utf8');
    const broken = source.replace(`${FENCE}ts\n`, `${FENCE}\n`);
    expect(broken).not.toBe(source);
    writeFileSync(join(dir, 'bullet-pool.md'), broken);

    const r = run(dir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/bullet-pool\.md:\d+: every code fence has a language/);
    expect(r.out).toContain('check-recipes: FAILED, 1 broken rule(s).');
  });

  it('exits 2 on a directory with no Markdown files', () => {
    const r = run(mkdtempSync(join(scratch, 'empty-')));
    expect(r.code).toBe(2);
    expect(r.out).toContain('check-recipes: no Markdown files in');
  });
});
