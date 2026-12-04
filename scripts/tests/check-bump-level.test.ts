import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
} from '../check-bump-level.mjs';

// A throwaway repo: `.changeset/` plus a `docs/design/` holding one ADR per status.
let root: string;
let changesetDir: string;
let designDir: string;

const writeChangeset = (file: string, level: string, body: string): void => {
  writeFileSync(join(changesetDir, file), `---\n'@flare-engine/math': ${level}\n---\n\n${body}\n`);
};

const judge = (): BumpJudgement =>
  judgePending(readPending(changesetDir, listChangesetFiles(changesetDir)), designDir);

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
  });

  it('reads each changeset into its level and citations', () => {
    writeChangeset('a.md', 'minor', 'Removes a symbol. ADR-0001, restated: ADR-0001.');
    writeChangeset('b.md', 'patch', 'A fix.');
    expect(readPending(changesetDir, ['a.md', 'b.md'])).toEqual([
      { name: 'a.md', level: 'minor', adrs: ['0001', '0001'] },
      { name: 'b.md', level: 'patch', adrs: [] },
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
      raised: [{ name: 'a.md', level: 'minor', adrs: [] }],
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
      raised: [{ name: 'a.md', level: 'minor', adrs: ['0001'] }],
      problems: [],
    });
  });

  it('gates a major the same way', () => {
    writeChangeset('a.md', 'major', 'Ships 1.0.0.');
    expect(judge()).toEqual({
      allowed: false,
      highest: 'major',
      raised: [{ name: 'a.md', level: 'major', adrs: [] }],
      problems: ['a.md is "major" and cites no ADR.'],
    });

    writeChangeset('a.md', 'major', 'Ships 1.0.0 under ADR-0002.');
    expect(judge().allowed).toBe(false);

    writeChangeset('a.md', 'major', 'Ships 1.0.0 under ADR-0001.');
    expect(judge()).toEqual({
      allowed: true,
      highest: 'major',
      raised: [{ name: 'a.md', level: 'major', adrs: ['0001'] }],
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

  it('treats a missing design directory as no ADRs at all', () => {
    const raised = [{ name: 'a.md', level: 'minor' as const, adrs: ['0001'] }];
    expect(findBumpProblems(raised, join(root, 'absent'))).toEqual([
      'a.md cites ADR-0001, which does not exist in docs/design/.',
    ]);
  });
});
