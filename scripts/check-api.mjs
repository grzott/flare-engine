#!/usr/bin/env bun
/**
 * check-api — the published type surface is a committed file, and a break in it
 * needs a release above `patch`.
 *
 * **The hole this closes.** `classify-pr-risk` reads a changed `export` line as
 * "the public API moved"; a member of an exported interface changes on a line
 * without that keyword. `check:bump` reads the level a changeset states, not
 * the API. `check:exported-types` proves the surface is importable, not that it
 * matches the last one. So a removed interface member could ship as `patch`
 * across every package (#744).
 *
 * **What it does.** API Extractor writes each `exports` entry's surface, from
 * the built `dist/*.d.mts`, to `api/<package>[.<entry>].api.md`. One report per
 * entry, not per package: the pinned version (7.61.0) takes a single
 * `mainEntryPointFilePath` per config.
 *
 *   1. Every committed report must equal the built surface, with no report
 *      missing and none left over. `--local` rewrites them instead.
 *   2. Each report is compared with the same file at the base commit. A
 *      declaration or member that is gone, or whose text changed, needs a
 *      pending changeset above `patch`; `check:bump` then holds that changeset
 *      to an accepted ADR. An addition needs only the refreshed report.
 *
 * **What it does NOT claim.** Step 2 compares report text per declaration and
 * per interface, class and enum member. A new required member of an interface
 * that consumers implement is an addition here, and a signature that only
 * widened (a new optional parameter) is a change here. Behaviour is not in a
 * `.d.mts` at all. The report diff is in the pull request for the reviewer, and
 * `api/**` is a held path.
 *
 * **A re-export's origin is compared.** `export { step }` of an imported name
 * carries the module and the source name it is imported from, so the same name
 * from another package, or aliasing another symbol, is a change. That includes
 * a declaration moved to another package and re-exported unchanged. The order
 * of the imports, and an import nothing re-exports, are not compared.
 *
 * The base commit is `FLARE_API_BASE_REF` when it names one (on a pull
 * request's merge ref that is `HEAD^1`, the base `check:perf` is given), else
 * the merge-base of HEAD and `origin/main`. With neither it exits 1 rather than compare with nothing.
 *
 * Requires `bun run build` first (reads `dist/`). Usage:
 *   bun scripts/check-api.mjs           # gate
 *   bun scripts/check-api.mjs --local   # rewrite the reports, then gate
 * Exit codes: 0 = allowed · 1 = refused.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Extractor, ExtractorConfig } from '@microsoft/api-extractor';
import ts from 'typescript';
import { listChangesetFiles, raisedAbovePatch, readPending } from './check-bump-level.mjs';
import { typesEntriesOf } from './check-exported-types.mjs';
import { gitAt } from './lib/git.mjs';
import { discoverPublishTargets, REPO_ROOT, SCOPE } from './lib/pack.mjs';

/** Repo-relative folder holding the committed reports. */
export const REPORT_DIR = 'api';

const REPORT_SUFFIX = '.api.md';
/** Names the commit the change starts from; see the header. */
const BASE_REF = 'FLARE_API_BASE_REF';

/**
 * Report base name for one entry: `math` for `./dist/index.d.mts` of the
 * package in `packages/math`, `engine.headless` for `./dist/headless.d.mts`.
 */
export function reportNameFor(packageDir, typesEntry) {
  const entry = basename(typesEntry).replace(/\.d\.[cm]?ts$/, '');
  return entry === 'index' ? packageDir : `${packageDir}.${entry}`;
}

/** Every report a manifest calls for: `{ name, entry }`, `entry` relative to the package. */
export function reportsOf(packageDir, manifest) {
  return typesEntriesOf(manifest).map((entry) => ({
    name: reportNameFor(packageDir, entry),
    entry,
  }));
}

/**
 * Run API Extractor on one built entry. Writes `<reportName>.api.md` into
 * `tempFolder`, compares it with the one in `reportFolder`, and with `local`
 * copies it there when they differ. `projectFolder` must hold a `package.json`.
 * Returns `{ ok, changed, messages }`: `changed` is true when the committed
 * report was missing or different; `ok` is false on an extractor error or, when
 * not `local`, on `changed`.
 */
export function extractReport({
  projectFolder,
  entry,
  reportName,
  reportFolder,
  tempFolder,
  local,
}) {
  const quiet = { default: { logLevel: 'none', addToApiReportFile: false } };
  const config = ExtractorConfig.prepare({
    configObject: {
      projectFolder,
      mainEntryPointFilePath: join(projectFolder, entry),
      newlineKind: 'lf',
      compiler: {
        overrideTsconfig: {
          compilerOptions: {
            target: 'ESNext',
            module: 'ESNext',
            moduleResolution: 'Bundler',
            jsx: 'react-jsx',
            strict: true,
            skipLibCheck: true,
            // `@flare-engine/create` types a parameter as `NodeJS.ProcessEnv`; the extractor
            // throws on a global it cannot resolve.
            types: ['node'],
          },
          files: [join(projectFolder, entry)],
        },
      },
      apiReport: {
        enabled: true,
        reportFileName: reportName,
        reportFolder,
        reportTempFolder: tempFolder,
      },
      docModel: { enabled: false },
      dtsRollup: { enabled: false },
      tsdocMetadata: { enabled: false },
      // The report is the product. Release tags and TSDoc syntax are not gated here, and a
      // type the surface reaches without exporting is `check:exported-types`' finding.
      messages: {
        compilerMessageReporting: quiet,
        extractorMessageReporting: quiet,
        tsdocMessageReporting: quiet,
      },
    },
    configObjectFullPath: undefined,
    packageJsonFullPath: join(projectFolder, 'package.json'),
  });

  const messages = [];
  let result;
  try {
    result = Extractor.invoke(config, {
      localBuild: local,
      messageCallback: (message) => {
        if (message.logLevel === 'error') messages.push(message.text);
        message.handled = true;
      },
    });
  } catch (err) {
    // An internal extractor error is a finding for this entry, not a reason to drop the rest.
    messages.push(err instanceof Error ? err.message : String(err));
    return { ok: false, changed: false, messages };
  }
  return {
    ok: result.succeeded && messages.length === 0,
    changed: result.apiReportChanged,
    messages,
  };
}

const normalize = (text) => text.replace(/\s+/g, ' ').trim();

const hasModifier = (node, kind) =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);

/** A member's key inside its container: its name, or its own text when it has none. */
const memberKey = (member, source) =>
  member.name ? member.name.getText(source) : normalize(member.getText(source));

/**
 * The surface a report records, as `key → Set<normalized text>`. A key is a
 * declaration (`interface Shape`), a member (`Shape.side`) or an export
 * specifier (`export area`); overloads share a key and each adds a text. The
 * text of a specifier that re-exports an import ends with its origin. Comments are trivia, so a release-tag or warning comment never counts.
 */
export function parseReport(markdown) {
  const surface = new Map();
  const code = /```ts\r?\n([\s\S]*?)```/.exec(markdown);
  if (code === null) return surface;
  const source = ts.createSourceFile('report.d.ts', code[1], ts.ScriptTarget.Latest, true);

  const add = (key, text) => {
    const set = surface.get(key);
    if (set) set.add(text);
    else surface.set(key, new Set([text]));
  };
  const text = (node) => normalize(node.getText(source));
  const prefixOf = (node) => (hasModifier(node, ts.SyntaxKind.DefaultKeyword) ? 'default ' : '');

  // Local name → where it is imported from. Read before any export, so an import's line and
  // its neighbours never matter; an import nothing re-exports leaves no trace.
  const origins = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause) continue;
    const module = JSON.stringify(statement.moduleSpecifier.text);
    const { name, namedBindings } = statement.importClause;
    if (name) origins.set(name.text, `default from ${module}`);
    if (namedBindings && ts.isNamespaceImport(namedBindings)) {
      origins.set(namedBindings.name.text, `* from ${module}`);
    } else if (namedBindings) {
      for (const el of namedBindings.elements)
        origins.set(el.name.text, `${(el.propertyName ?? el.name).text} from ${module}`);
    }
  }
  const originOf = (el) => {
    const origin = origins.get((el.propertyName ?? el.name).text);
    return origin === undefined ? '' : ` (${origin})`;
  };

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) continue;
    if (
      ts.isInterfaceDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isEnumDeclaration(statement)
    ) {
      const kind = ts.isInterfaceDeclaration(statement)
        ? 'interface'
        : ts.isClassDeclaration(statement)
          ? 'class'
          : 'enum';
      const name = statement.name ? statement.name.text : 'default';
      // The header alone: modifiers, name, type parameters and heritage, without the body.
      const header = code[1].slice(statement.getStart(source), statement.members.pos);
      add(`${prefixOf(statement)}${kind} ${name}`, normalize(header));
      for (const member of statement.members) {
        const staticPrefix = hasModifier(member, ts.SyntaxKind.StaticKeyword) ? 'static ' : '';
        add(`${name}.${staticPrefix}${memberKey(member, source)}`, text(member));
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations)
        add(`const ${d.name.getText(source)}`, text(d));
    } else if (ts.isFunctionDeclaration(statement)) {
      add(`${prefixOf(statement)}function ${statement.name?.text ?? 'default'}`, text(statement));
    } else if (ts.isTypeAliasDeclaration(statement)) {
      add(`type ${statement.name.text}`, text(statement));
    } else if (ts.isModuleDeclaration(statement)) {
      add(`namespace ${statement.name.getText(source)}`, text(statement));
    } else if (ts.isExportDeclaration(statement)) {
      const from = statement.moduleSpecifier ? ` from ${text(statement.moduleSpecifier)}` : '';
      const clause = statement.exportClause;
      if (clause && ts.isNamedExports(clause)) {
        for (const el of clause.elements) {
          // `export { a } from 'm'` names its module in the key; only a bare specifier
          // can refer to an import.
          const origin = statement.moduleSpecifier ? '' : originOf(el);
          add(`export ${el.name.text}${from}`, `${text(el)}${origin}`);
        }
      } else {
        add(`export *${from}`, text(statement));
      }
    } else if (ts.isExportAssignment(statement)) {
      add('export default', text(statement));
    } else {
      add(`statement ${text(statement)}`, text(statement));
    }
  }
  return surface;
}

/**
 * What moved between two reports. `removed` are keys the head no longer has,
 * `changed` are keys present in both where a base text is gone, `added` are
 * keys only the head has. A missing report is `undefined`: no base makes every
 * key an addition, no head makes every key a removal. All three lists sorted.
 */
export function diffReports(baseMarkdown, headMarkdown) {
  const base = baseMarkdown === undefined ? new Map() : parseReport(baseMarkdown);
  const head = headMarkdown === undefined ? new Map() : parseReport(headMarkdown);
  const removed = [];
  const changed = [];
  const added = [];
  for (const [key, texts] of base) {
    const now = head.get(key);
    if (now === undefined) removed.push(key);
    else if ([...texts].some((t) => !now.has(t))) changed.push(key);
  }
  for (const key of head.keys()) if (!base.has(key)) added.push(key);
  return { removed: removed.sort(), changed: changed.sort(), added: added.sort() };
}

/**
 * The gate's decision. `stale` names reports that do not match the built
 * surface (or have no entry behind them); `diffs` is one `{ report, removed,
 * changed, added }` per report; `pending` is `readPending`'s output. `breaks`
 * lists every removal and change; they are allowed only when a pending
 * changeset is above `patch`.
 */
export function judgeApi({ stale, diffs, pending }) {
  const breaks = [];
  for (const d of diffs) {
    for (const key of d.removed) breaks.push(`${d.report}: removed ${key}`);
    for (const key of d.changed) breaks.push(`${d.report}: changed ${key}`);
  }
  const raised = raisedAbovePatch(pending).map((p) => p.name);
  return {
    allowed: stale.length === 0 && (breaks.length === 0 || raised.length > 0),
    stale,
    breaks,
    raised,
  };
}

/**
 * The commit a change starts from in the repository `git` is bound to:
 * `requested` when it names a commit, else the merge-base of HEAD and
 * `origin/main`, else null. An all-zero SHA is a push that created the branch.
 */
export function resolveApiBase(requested, git) {
  const ref = requested?.trim();
  if (ref && !/^0+$/.test(ref)) {
    const sha = git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
    if (sha) return sha;
  }
  return git('merge-base', 'HEAD', 'origin/main') || null;
}

if (import.meta.main) {
  const local = process.argv.includes('--local');
  const reportFolder = join(REPO_ROOT, REPORT_DIR);
  const tempFolder = mkdtempSync(join(tmpdir(), 'flare-api-'));
  if (local) mkdirSync(reportFolder, { recursive: true });

  const stale = [];
  const expected = new Set();
  let failed = false;
  try {
    for (const { name, dir } of discoverPublishTargets()) {
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      const reports = reportsOf(basename(dir), manifest);
      if (reports.length === 0) {
        console.error(`check-api: ${name} declares no types entry in its exports map.`);
        failed = true;
        continue;
      }
      for (const { name: reportName, entry } of reports) {
        const file = `${reportName}${REPORT_SUFFIX}`;
        expected.add(file);
        if (!existsSync(join(dir, entry))) {
          console.error(`check-api: ${name}: ${entry} is missing — run \`bun run build\` first.`);
          failed = true;
          continue;
        }
        const result = extractReport({
          projectFolder: dir,
          entry,
          reportName,
          reportFolder,
          tempFolder,
          local,
        });
        for (const message of result.messages) console.error(`check-api: ${name}: ${message}`);
        if (result.messages.length > 0) failed = true;
        else if (result.changed && !local) stale.push(`${REPORT_DIR}/${file} (${name})`);
      }
    }
  } finally {
    rmSync(tempFolder, { recursive: true, force: true });
  }
  if (failed) process.exit(1);

  const committed = existsSync(reportFolder)
    ? readdirSync(reportFolder).filter((n) => n.endsWith(REPORT_SUFFIX))
    : [];
  for (const file of committed) {
    if (expected.has(file)) continue;
    if (local) rmSync(join(reportFolder, file));
    else stale.push(`${REPORT_DIR}/${file} (no exports entry behind it)`);
  }

  const { git, gitLines } = gitAt(REPO_ROOT);
  const base = resolveApiBase(process.env[BASE_REF], git);
  if (base === null) {
    console.error(
      '\ncheck-api: FAILED — cannot resolve a comparison base (no FLARE_API_BASE_REF, no ' +
        'merge-base with origin/main).\n\nWithout it a removed member would pass unseen. Fetch ' +
        'history (`git fetch origin`, or `fetch-depth: 0` on actions/checkout) or set ' +
        'FLARE_API_BASE_REF.\n',
    );
    process.exit(1);
  }

  const atBase = gitLines('ls-tree', '--name-only', base, `${REPORT_DIR}/`)
    .map((p) => basename(p))
    .filter((n) => n.endsWith(REPORT_SUFFIX));
  const diffs = [];
  for (const file of [...new Set([...atBase, ...expected])].sort()) {
    const headPath = join(reportFolder, file);
    const baseText = atBase.includes(file)
      ? git('show', `${base}:${REPORT_DIR}/${file}`)
      : undefined;
    const headText =
      expected.has(file) && existsSync(headPath) ? readFileSync(headPath, 'utf8') : undefined;
    diffs.push({ report: `${REPORT_DIR}/${file}`, ...diffReports(baseText, headText) });
  }

  const changesetDir = join(REPO_ROOT, '.changeset');
  const pending = readPending(changesetDir, listChangesetFiles(changesetDir));
  const verdict = judgeApi({ stale, diffs, pending });

  if (verdict.stale.length > 0) {
    console.error('\ncheck-api: FAILED — the built surface differs from a committed report:');
    for (const s of verdict.stale) console.error(`  - ${s}`);
    console.error(
      '\nRun `bun run build && bun run check:api --local`, read the diff under ' +
        `${REPORT_DIR}/, and commit it with the change.\n`,
    );
  }
  if (verdict.breaks.length > 0 && verdict.raised.length === 0) {
    console.error(
      '\ncheck-api: FAILED — the public API lost or changed a declaration, and every pending ' +
        'changeset is `patch`:',
    );
    for (const b of verdict.breaks) console.error(`  - ${b}`);
    console.error(
      '\nA removal or a changed signature breaks a consumer who compiles against it. Either keep' +
        '\nthe old declaration (deprecate it), or ship the break in a `minor` changeset that cites' +
        '\nan accepted ADR — `check:bump` holds it to that. ' +
        `${SCOPE}* versions are lockstep.\n`,
    );
  }
  if (!verdict.allowed) process.exit(1);

  const added = diffs.reduce((n, d) => n + d.added.length, 0);
  const authorised =
    verdict.breaks.length > 0
      ? ` ${verdict.breaks.length} removal(s) or change(s) ride on ${verdict.raised.join(', ')}.`
      : '';
  console.log(
    `check-api: OK — ${expected.size} report(s) match the built surface; against ` +
      `${base.slice(0, 8)}: ${added} addition(s), ${verdict.breaks.length} break(s).${authorised}`,
  );
  process.exit(0);
}
