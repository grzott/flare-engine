import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type BumpJudgement,
  findBumpProblems,
  isAccepted,
  judgePending,
  listChangesetFiles,
  maxLevel,
  parseAdrRefs,
  parseLevels,
  raisedAbovePatch,
  readPending,
  readPendingDirs,
} from '../check-bump-level.mjs';

// A throwaway repo: `.changeset/` plus a `docs/design/` holding one ADR per status.
let root: string;
let changesetDir: string;
let designDir: string;

const writeChangeset = (file: string, level: string, body: string): void => {
  writeFileSync(join(changesetDir, file), `---\n'@flare-engine/math': ${level}\n---\n\n${body}\n`);
};

// What Changesets 2 still applies: a directory holding `changes.json` and `changes.md`.
const writeVersion1 = (dir: string, level: string, summary: string): void => {
  mkdirSync(join(changesetDir, dir));
  writeFileSync(
    join(changesetDir, dir, 'changes.json'),
    JSON.stringify({ releases: [{ name: '@flare-engine/math', type: level }], dependents: [] }),
  );
  writeFileSync(join(changesetDir, dir, 'changes.md'), `${summary}\n`);
};
const VERSION_1 =
  'is a directory, which Changesets applies as a version-1 changeset (`changes.json`)';

// The same list the CLI judges: every changeset file, then every directory.
const judge = (): BumpJudgement =>
  judgePending(
    [
      ...readPending(changesetDir, listChangesetFiles(changesetDir)),
      ...readPendingDirs(changesetDir),
    ],
    designDir,
  );

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'check-bump-level-'));
  changesetDir = join(root, '.changeset');
  designDir = join(root, 'docs', 'design');
  mkdirSync(changesetDir);
  mkdirSync(designDir, { recursive: true });
  writeFileSync(join(changesetDir, 'README.md'), "'@flare-engine/math': major\n");
  writeFileSync(join(changesetDir, 'config.json'), '{}');
  writeFileSync(join(designDir, 'adr-0001-accepted.md'), '# One\n\n- **Status**: Accepted\n');
  writeFileSync(join(designDir, 'adr-0002-proposed.md'), '# Two\n\nStatus: Proposed\n');
  writeFileSync(join(designDir, 'adr-0003-superseded.md'), '# Three\n\nStatus: Superseded\n');
  writeFileSync(join(designDir, 'architecture.md'), 'Status: Accepted\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('parsers', () => {
  it('reads levels from the frontmatter only', () => {
    const source = "---\n'@flare-engine/a': patch\n'@flare-engine/b': minor\n---\n\nnot a major\n";
    expect(parseLevels(source)).toEqual(['patch', 'minor']);
    expect(parseLevels('no frontmatter: major')).toEqual([]);
  });

  it('reads every cited ADR id, case-insensitively', () => {
    expect(parseAdrRefs('See ADR-0007 and adr-0012.')).toEqual(['0007', '0012']);
    expect(parseAdrRefs('no reference, and ADR-12 is too short')).toEqual([]);
  });

  it('takes the highest level, and null for none', () => {
    expect(maxLevel(['patch', 'major', 'minor'])).toBe('major');
    expect(maxLevel(['patch', 'minor'])).toBe('minor');
    expect(maxLevel([])).toBeNull();
  });

  it('counts only an Accepted status', () => {
    expect(isAccepted('Status: Accepted')).toBe(true);
    expect(isAccepted('- **Status**: Accepted (2026-10-01)')).toBe(true);
    expect(isAccepted('Status: Proposed')).toBe(false);
    expect(isAccepted('Status: Superseded')).toBe(false);
    expect(isAccepted('Once this is Accepted, Status: Draft')).toBe(false);
  });
});

describe('listChangesetFiles / readPending', () => {
  it('lists changeset markdown only, never the README or the config', () => {
    writeChangeset('b.md', 'patch', 'fix');
    writeChangeset('a.md', 'minor', 'ADR-0001');
    expect(listChangesetFiles(changesetDir).sort()).toEqual(['a.md', 'b.md']);
  });

  it('throws on a missing directory, which the CLI reports as a setup error', () => {
    expect(() => listChangesetFiles(join(root, 'absent'))).toThrow();
    expect(() => readPendingDirs(join(root, 'absent'))).toThrow();
  });

  it('lists a directory as an entry whose level cannot be read, never as a file', () => {
    writeChangeset('a.md', 'patch', 'A fix.');
    writeVersion1('legacy', 'major', 'A fix.');
    writeVersion1('named.md', 'major', 'A fix.');
    expect(listChangesetFiles(changesetDir)).toEqual(['a.md']);
    expect(readPendingDirs(changesetDir).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'legacy', level: null, adrs: [], unreadable: [VERSION_1] },
      { name: 'named.md', level: null, adrs: [], unreadable: [VERSION_1] },
    ]);
  });

  it('finds no directory in a folder of changeset files', () => {
    writeChangeset('a.md', 'major', 'Ships 1.0.0.');
    expect(readPendingDirs(changesetDir)).toEqual([]);
  });

  it('reads each changeset into its level and citations', () => {
    writeChangeset('a.md', 'minor', 'Removes a symbol. ADR-0001, restated: ADR-0001.');
    writeChangeset('b.md', 'patch', 'A fix.');
    expect(readPending(changesetDir, ['a.md', 'b.md'])).toEqual([
      { name: 'a.md', level: 'minor', adrs: ['0001', '0001'], unreadable: [] },
      { name: 'b.md', level: 'patch', adrs: [], unreadable: [] },
    ]);
  });

  it('reads an empty changeset as no level, with nothing unreadable', () => {
    writeFileSync(join(changesetDir, 'empty.md'), '---\n---\n');
    expect(readPending(changesetDir, ['empty.md'])).toEqual([
      { name: 'empty.md', level: null, adrs: [], unreadable: [] },
    ]);
  });

  it('keeps what it cannot read of a frontmatter beside the level it could', () => {
    writeFileSync(
      join(changesetDir, 'a.md'),
      "---\n'@flare-engine/math': patch\n'@flare-engine/ecs': \"major\"\n---\n\nA fix.\n",
    );
    expect(readPending(changesetDir, ['a.md'])).toEqual([
      {
        name: 'a.md',
        level: 'patch',
        adrs: [],
        unreadable: [
          'has a frontmatter line that is not `\'name\': patch|minor|major`: "\'@flare-engine/ecs\': \\"major\\""',
        ],
      },
    ]);
  });
});

describe('judgePending', () => {
  it('allows an empty queue', () => {
    expect(judge()).toEqual({ allowed: true, highest: null, raised: [], problems: [] });
  });

  it('allows patch without any ADR', () => {
    writeChangeset('a.md', 'patch', 'A fix.');
    writeChangeset('b.md', 'patch', 'Another fix that mentions a major refactor.');
    expect(judge()).toEqual({ allowed: true, highest: 'patch', raised: [], problems: [] });
  });

  it('refuses a minor that cites no ADR', () => {
    writeChangeset('a.md', 'minor', 'Opens the next line.');
    expect(judge()).toEqual({
      allowed: false,
      highest: 'minor',
      raised: [{ name: 'a.md', level: 'minor', adrs: [], unreadable: [] }],
      problems: ['a.md is "minor" and cites no ADR.'],
    });
  });

  it('refuses a minor citing an ADR whose Status is Proposed', () => {
    writeChangeset('a.md', 'minor', 'Per ADR-0002.');
    const result = judge();
    expect(result.allowed).toBe(false);
    expect(result.problems).toEqual([
      'a.md cites ADR-0002 (adr-0002-proposed.md), whose Status is not "Accepted".',
    ]);
  });

  it('refuses a minor citing a Superseded ADR', () => {
    writeChangeset('a.md', 'minor', 'Per ADR-0003.');
    expect(judge().problems).toEqual([
      'a.md cites ADR-0003 (adr-0003-superseded.md), whose Status is not "Accepted".',
    ]);
  });

  it('refuses a minor citing an ADR that does not exist', () => {
    writeChangeset('a.md', 'minor', 'Per ADR-0099.');
    const result = judge();
    expect(result.allowed).toBe(false);
    expect(result.problems).toEqual(['a.md cites ADR-0099, which does not exist in docs/design/.']);
  });

  it('allows a minor citing an Accepted ADR', () => {
    writeChangeset('a.md', 'minor', 'Per ADR-0001.');
    expect(judge()).toEqual({
      allowed: true,
      highest: 'minor',
      raised: [{ name: 'a.md', level: 'minor', adrs: ['0001'], unreadable: [] }],
      problems: [],
    });
  });

  it('gates a major the same way', () => {
    writeChangeset('a.md', 'major', 'Ships 1.0.0.');
    expect(judge()).toEqual({
      allowed: false,
      highest: 'major',
      raised: [{ name: 'a.md', level: 'major', adrs: [], unreadable: [] }],
      problems: ['a.md is "major" and cites no ADR.'],
    });

    writeChangeset('a.md', 'major', 'Ships 1.0.0 under ADR-0002.');
    expect(judge().allowed).toBe(false);

    writeChangeset('a.md', 'major', 'Ships 1.0.0 under ADR-0001.');
    expect(judge()).toEqual({
      allowed: true,
      highest: 'major',
      raised: [{ name: 'a.md', level: 'major', adrs: ['0001'], unreadable: [] }],
      problems: [],
    });
  });

  it('refuses when one of several citations is not accepted', () => {
    writeChangeset('a.md', 'minor', 'Per ADR-0001 and ADR-0002.');
    expect(judge()).toMatchObject({
      allowed: false,
      problems: ['a.md cites ADR-0002 (adr-0002-proposed.md), whose Status is not "Accepted".'],
    });
  });

  it('holds every raised changeset to account, not just one', () => {
    writeChangeset('a.md', 'minor', 'Per ADR-0001.');
    writeChangeset('b.md', 'minor', 'No citation.');
    writeChangeset('c.md', 'patch', 'A fix, no citation needed.');
    const pending = readPending(changesetDir, ['a.md', 'b.md', 'c.md']);
    expect(raisedAbovePatch(pending).map((p) => p.name)).toEqual(['a.md', 'b.md']);
    expect(judgePending(pending, designDir)).toMatchObject({
      allowed: false,
      highest: 'minor',
      problems: ['b.md is "minor" and cites no ADR.'],
    });
  });

  it('does not let an accepted non-ADR document stand in for an ADR', () => {
    writeFileSync(join(designDir, 'notes-0050.md'), 'Status: Accepted\n');
    writeChangeset('a.md', 'minor', 'Per ADR-0050.');
    expect(judge().problems).toEqual([
      'a.md cites ADR-0050, which does not exist in docs/design/.',
    ]);
  });

  // Changesets reads each of these as the bump it names; the gate reads only the plain form.
  const NOT_PLAIN = "a.md has a frontmatter line that is not `'name': patch|minor|major`: ";
  it.each([
    [
      'a quoted level',
      `---\n'@flare-engine/math': "minor"\n---\n\nA fix.\n`,
      `${NOT_PLAIN}"'@flare-engine/math': \\"minor\\""`,
    ],
    [
      'a trailing comment',
      "---\n'@flare-engine/math': major # note\n---\n\nA fix.\n",
      `${NOT_PLAIN}"'@flare-engine/math': major # note"`,
    ],
    [
      'a flow mapping',
      "---\n{ '@flare-engine/math': major }\n---\n\nA fix.\n",
      `${NOT_PLAIN}"{ '@flare-engine/math': major }"`,
    ],
    [
      'a blank line before the fence',
      "\n---\n'@flare-engine/math': major\n---\n\nA fix.\n",
      'a.md does not start with a `---` line',
    ],
    [
      'a byte-order mark',
      "\uFEFF---\n'@flare-engine/math': major\n---\n\nA fix.\n",
      'a.md does not start with a `---` line',
    ],
    [
      'an indented closing fence',
      "---\n'@flare-engine/math': patch\n  ---\n\nA fix.\n",
      'a.md has no closing `---` line',
    ],
  ])('refuses %s, whose level it cannot read', (_name, source, problem) => {
    writeFileSync(join(changesetDir, 'a.md'), source);
    expect(judge()).toMatchObject({ allowed: false, raised: [], problems: [problem] });
  });

  it('names the file and the line it cannot read', () => {
    writeChangeset('fine.md', 'patch', 'A fix.');
    writeFileSync(join(changesetDir, 'odd.md'), "---\n'@flare-engine/math': 'minor'\n---\n");
    writeFileSync(join(changesetDir, 'prose.md'), 'A fix with no frontmatter.\n');
    const result = judge();
    expect({ ...result, problems: [...result.problems].sort() }).toEqual({
      allowed: false,
      highest: 'patch',
      raised: [],
      problems: [
        "odd.md has a frontmatter line that is not `'name': patch|minor|major`: \"'@flare-engine/math': 'minor'\"",
        'prose.md does not start with a `---` line',
      ],
    });
  });

  it('does not let an accepted ADR stand in for a level it cannot read', () => {
    writeFileSync(
      join(changesetDir, 'a.md'),
      '---\n\'@flare-engine/math\': "minor"\n---\n\nPer ADR-0001.\n',
    );
    expect(judge().allowed).toBe(false);
  });

  it('refuses a version-1 changeset directory, whose level is in its changes.json', () => {
    writeChangeset('fine.md', 'patch', 'A fix.');
    writeVersion1('legacy', 'major', 'A fix.');
    expect(judge()).toEqual({
      allowed: false,
      highest: 'patch',
      raised: [],
      problems: [`legacy ${VERSION_1}`],
    });
  });

  it('does not let an accepted ADR stand in for a version-1 changeset directory', () => {
    writeVersion1('legacy', 'minor', 'Per ADR-0001.');
    expect(judge()).toEqual({
      allowed: false,
      highest: null,
      raised: [],
      problems: [`legacy ${VERSION_1}`],
    });
  });

  it('reports an unreadable changeset beside an unauthorised bump', () => {
    writeChangeset('a.md', 'minor', 'Opens the next line.');
    writeFileSync(join(changesetDir, 'b.md'), 'No frontmatter.\n');
    expect(judge()).toMatchObject({
      allowed: false,
      highest: 'minor',
      problems: ['b.md does not start with a `---` line', 'a.md is "minor" and cites no ADR.'],
    });
  });

  it('allows an empty changeset', () => {
    writeFileSync(join(changesetDir, 'empty.md'), '---\n---\n');
    expect(judge()).toEqual({ allowed: true, highest: null, raised: [], problems: [] });
  });

  it('treats a missing design directory as no ADRs at all', () => {
    const raised = [{ name: 'a.md', level: 'minor' as const, adrs: ['0001'], unreadable: [] }];
    expect(findBumpProblems(raised, join(root, 'absent'))).toEqual([
      'a.md cites ADR-0001, which does not exist in docs/design/.',
    ]);
  });
});

describe('the CLI, run from a copy inside the throwaway repo', () => {
  // The script resolves its repo root from its own location, so it runs from a copy.
  const run = () => {
    mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
    for (const file of ['check-bump-level.mjs', 'classify-pr-risk.mjs', 'lib/pack.mjs']) {
      copyFileSync(join(import.meta.dir, '..', file), join(root, 'scripts', file));
    }
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'check-bump-level.mjs')], {
      cwd: root,
      encoding: 'utf8',
    });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  };

  const PLAIN_FORM =
    '\nWrite each changeset as one `.changeset/<name>.md` file with its frontmatter\n' +
    'in the plain form: a first line `---`, one line per package such as\n' +
    "`'@flare-engine/math': patch`, then a line `---`. No quotes around the level,\n" +
    'no comment, no indentation, nothing before the first `---`.\n\n';

  it('exits 0 on patch changesets', () => {
    writeChangeset('a.md', 'patch', 'A fix.');
    expect(run()).toEqual({
      status: 0,
      stdout:
        'check-bump-level: OK — 1 pending changeset(s), highest level patch. ' +
        'No owner decision required.\n',
      stderr: '',
    });
  });

  it('exits 1 on a level it cannot read, naming the file, the line and the plain form', () => {
    writeChangeset('a.md', 'patch', 'A fix.');
    writeChangeset('b.md', '"major"', 'Ships 1.0.0.');
    expect(run()).toEqual({
      status: 1,
      stdout: '',
      stderr:
        '\ncheck-bump-level: REFUSED — a changeset names its level in a form this\n' +
        'gate does not read, so the size of the release cannot be checked.\n\n' +
        "  - b.md has a frontmatter line that is not `'name': patch|minor|major`: " +
        '"\'@flare-engine/math\': \\"major\\""\n' +
        PLAIN_FORM,
    });
  });

  it('exits 1 on a version-1 changeset directory beside a patch changeset', () => {
    writeChangeset('fine.md', 'patch', 'A fix.');
    writeVersion1('legacy', 'major', 'A fix.');
    expect(run()).toEqual({
      status: 1,
      stdout: '',
      stderr:
        '\ncheck-bump-level: REFUSED — a changeset names its level in a form this\n' +
        'gate does not read, so the size of the release cannot be checked.\n\n' +
        `  - legacy ${VERSION_1}\n` +
        PLAIN_FORM,
    });
  });

  it('exits 1 on a minor that cites no ADR', () => {
    writeChangeset('a.md', 'minor', 'Opens the next line.');
    const { status, stdout, stderr } = run();
    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain('check-bump-level: REFUSED — a "minor" bump needs your decision');
    expect(stderr).toContain('  - a.md is "minor" and cites no ADR.\n');
  });
});
