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
 *      missing and none left over. `--local` rewrites them instead. The
 *      extractor's `(undocumented)` notice is removed first, so adding JSDoc
 *      to a member leaves its report as it is.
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
 * **A widening can be named.** A changeset this change adds may carry a line
 * `Widens: <report>: <key>` (`Widens: math: function lerp`) for a changed key
 * whose old callers and readers still compile. That key then passes at `patch`.
 * A removed key never passes this way, and a line that matches no changed key
 * is refused. The gate cannot tell a widening from a break; the owner reads
 * the report diff.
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
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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
 * A report without API Extractor's `(undocumented)` notice. The extractor
 * writes it above each member that has no JSDoc, so documenting a member would
 * change the report although no signature moved (#929). A comment line that is
 * only the notice goes; one that also holds a release tag
 * (`// @public (undocumented)`) keeps the tag. Code lines are left alone.
 */
export function stripUndocumented(report) {
  return report
    .replace(/^[ \t]*\/\/ \(undocumented\)\r?\n/gm, '')
    .replace(/^([ \t]*\/\/ .*\S) \(undocumented\)(?=\r?$)/gm, '$1');
}

/**
 * Run API Extractor on one built entry. Writes `<reportName>.api.md` into
 * `tempFolder`, removes the `(undocumented)` notices, compares the result with
 * the report in `reportFolder` (whitespace aside), and with `local` writes it
 * there when they differ. `projectFolder` must hold a `package.json`.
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
        // Both folders are the temp one: the extractor only generates. Its own comparison
        // would count the `(undocumented)` notices, so the comparison is made below.
        reportFolder: tempFolder,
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
  // A failure with no error text must still be a finding: the caller reads `messages`.
  if (!result.succeeded && messages.length === 0)
    messages.push(`API Extractor failed on ${entry} without an error message.`);
  if (messages.length > 0) return { ok: false, changed: false, messages };

  const file = `${reportName}${REPORT_SUFFIX}`;
  const built = stripUndocumented(readFileSync(join(tempFolder, file), 'utf8'));
  const committedPath = join(reportFolder, file);
  const changed =
    !existsSync(committedPath) ||
    normalize(readFileSync(committedPath, 'utf8')) !== normalize(built);
  if (changed && local) {
    mkdirSync(reportFolder, { recursive: true });
    writeFileSync(committedPath, built);
  }
  return { ok: local || !changed, changed, messages };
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

const WIDENS_LINE = /^Widens:(.*)$/gm;

/** The line that names `key` of the report `report` (`math`) as a widening. */
export const widensLine = (report, key) => `Widens: ${report}: ${key}`;

/**
 * The `Widens:` lines of one changeset, as `{ report, key }`. The report name
 * ends at the first colon, so a key may hold colons. A line with no report or
 * no key keeps what it has and matches nothing.
 */
export function parseWidens(source) {
  const lines = [];
  for (const match of source.matchAll(WIDENS_LINE)) {
    const rest = match[1];
    const colon = rest.indexOf(':');
    lines.push(
      colon === -1
        ? { report: normalize(rest), key: '' }
        : { report: normalize(rest.slice(0, colon)), key: normalize(rest.slice(colon + 1)) },
    );
  }
  return lines;
}

/**
 * The `Widens:` lines this change brings: `{ name, report, key }` per line of
 * each named changeset, without the lines the same file already has at the
 * base. `baseSourceOf(name)` is that file's text there, or `undefined`. A
 * changeset waits in `.changeset/` until the release, and by then its lines
 * name keys that no longer differ from the base.
 */
export function readWidens(changesetDir, entries, baseSourceOf = () => undefined) {
  const widens = [];
  for (const name of entries) {
    const baseSource = baseSourceOf(name);
    const atBase = new Set(
      baseSource === undefined
        ? []
        : parseWidens(baseSource).map((w) => widensLine(w.report, w.key)),
    );
    for (const w of parseWidens(readFileSync(join(changesetDir, name), 'utf8')))
      if (!atBase.has(widensLine(w.report, w.key))) widens.push({ name, ...w });
  }
  return widens;
}

/** `api/math.api.md` → `math`, the name a `Widens:` line uses. */
const reportNameOf = (report) => {
  const file = basename(report);
  return file.endsWith(REPORT_SUFFIX) ? file.slice(0, -REPORT_SUFFIX.length) : file;
};

/**
 * The gate's decision. `stale` names reports that do not match the built
 * surface (or have no entry behind them); `diffs` is one `{ report, removed,
 * changed, added }` per report; `pending` is `readPending`'s output; `widens`
 * is `readWidens`' output. `breaks` lists every removal and change. `widened`
 * are the changes a `Widens:` line names, and `refused` the other breaks, each
 * `{ text, hint }` where `hint` is the line that would allow a change; they are
 * allowed only when a pending changeset is above `patch`. `unmatched` are the
 * `Widens:` lines that name no changed key, refused at any level.
 */
export function judgeApi({ stale, diffs, pending, widens = [] }) {
  const named = new Set(widens.map((w) => widensLine(w.report, w.key)));
  const changedLines = new Set();
  const breaks = [];
  const widened = [];
  const refused = [];
  for (const d of diffs) {
    const report = reportNameOf(d.report);
    for (const key of d.removed) {
      const text = `${d.report}: removed ${key}`;
      breaks.push(text);
      refused.push({ text, hint: null });
    }
    for (const key of d.changed) {
      const text = `${d.report}: changed ${key}`;
      const line = widensLine(report, key);
      changedLines.add(line);
      breaks.push(text);
      if (named.has(line)) widened.push(text);
      else refused.push({ text, hint: line });
    }
  }
  const unmatched = widens
    .filter((w) => !changedLines.has(widensLine(w.report, w.key)))
    .map((w) => `${w.name}: ${widensLine(w.report, w.key)}`);
  const raised = raisedAbovePatch(pending).map((p) => p.name);
  return {
    allowed:
      stale.length === 0 && unmatched.length === 0 && (refused.length === 0 || raised.length > 0),
    stale,
    breaks,
    widened,
    refused,
    unmatched,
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
  const changesets = listChangesetFiles(changesetDir);
  const pending = readPending(changesetDir, changesets);
  const changesetsAtBase = new Set(
    gitLines('ls-tree', '--name-only', base, '.changeset/').map((p) => basename(p)),
  );
  const widens = readWidens(changesetDir, changesets, (name) =>
    changesetsAtBase.has(name) ? git('show', `${base}:.changeset/${name}`) : undefined,
  );
  const verdict = judgeApi({ stale, diffs, pending, widens });

  if (verdict.stale.length > 0) {
    console.error('\ncheck-api: FAILED — the built surface differs from a committed report:');
    for (const s of verdict.stale) console.error(`  - ${s}`);
    console.error(
      '\nRun `bun run build && bun run check:api --local`, read the diff under ' +
        `${REPORT_DIR}/, and commit it with the change.\n`,
    );
  }
  if (verdict.refused.length > 0 && verdict.raised.length === 0) {
    console.error(
      '\ncheck-api: FAILED — the public API lost or changed a declaration, and every pending ' +
        'changeset is `patch`:',
    );
    for (const r of verdict.refused) {
      console.error(`  - ${r.text}`);
      if (r.hint !== null) console.error(`      if it only widened: ${r.hint}`);
    }
    console.error(
      '\nA removal or a changed signature breaks a consumer who compiles against it. Either keep' +
        '\nthe old declaration (deprecate it), or ship the break in a `minor` changeset that cites' +
        '\nan accepted ADR — `check:bump` holds it to that. ' +
        `${SCOPE}* versions are lockstep.` +
        '\nA change that leaves every existing caller and reader compiling can ride on a `patch`' +
        '\nchangeset instead: put its `Widens:` line, as printed above, in the changeset body.\n',
    );
  }
  if (verdict.unmatched.length > 0) {
    console.error('\ncheck-api: FAILED — a `Widens:` line names no changed key in this change:');
    for (const u of verdict.unmatched) console.error(`  - ${u}`);
    console.error(
      '\nA `Widens:` line allows one changed key, written `Widens: <report>: <key>` as the gate' +
        '\nprints it. It never allows a removal. Correct the line or delete it.\n',
    );
  }
  if (!verdict.allowed) process.exit(1);

  const added = diffs.reduce((n, d) => n + d.added.length, 0);
  const authorised =
    verdict.refused.length > 0
      ? ` ${verdict.refused.length} removal(s) or change(s) ride on ${verdict.raised.join(', ')}.`
      : '';
  const widened =
    verdict.widened.length > 0
      ? ` ${verdict.widened.length} change(s) named by a \`Widens:\` line.`
      : '';
  console.log(
    `check-api: OK — ${expected.size} report(s) match the built surface; against ` +
      `${base.slice(0, 8)}: ${added} addition(s), ${verdict.breaks.length} break(s).` +
      `${authorised}${widened}`,
  );
  process.exit(0);
}
