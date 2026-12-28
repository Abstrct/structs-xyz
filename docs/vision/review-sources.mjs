// Offline inventory. Run from any directory. No source in either sibling is executed.
import { execFileSync } from 'node:child_process';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = fileURLToPath(new URL('.', import.meta.url));
const local = name => readFileSync(join(here, name), 'utf8');
const count = (a, re) => a.filter(x => re.test(x)).length;
const num = n => n.toLocaleString('en-US');
const decode = new TextDecoder('utf-8', { fatal: true });

function inspect(project, prefix = '') {
  const root = join(here, '../../..', project);
  const git = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args],
    { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } });
  const files = git('ls-files', '-z', '--', prefix || '.').split('\0').filter(Boolean).map(f => f.slice(prefix.length));
  const text = new Map();
  for (const f of files) {
    assert(!/(^|\/)(\.env($|\.)|\.secrets?|credentials|id_rsa)|\.(key|pem|p12|pfx)$/i.test(f), 'Review sensitive paths before reading');
    const p = join(root, prefix, f);
    assert(lstatSync(p).isFile(), 'Expected regular tracked files');
    const bytes = readFileSync(p);
    if (!/\.(png|gif|ico|ttf|woff2?)$/i.test(f)) text.set(f, decode.decode(bytes));
  }
  const diff = git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--numstat', 'HEAD', '--', prefix || '.')
    .trim().split('\n').filter(Boolean).map(line => line.split('\t'));
  const read = f => {
    assert(text.has(f), 'Missing tracked text file ' + f);
    return text.get(f);
  };
  return { files, read, diff, textN: text.size, head: git('rev-parse', 'HEAD').trim().slice(0, 8) };
}

const ai = inspect('structs-ai');
const desktop = inspect('structs-universe', 'frontend/console/');
const generator = ai.read('scripts/generate-llms-full.sh');
function bundle(tier) {
  // Read literal lists only. Never source the shell program.
  const match = generator.match(new RegExp('^' + tier.toUpperCase() + '_FILES=\\(\\n([\\s\\S]*?)^\\)', 'm'));
  assert(match, 'Missing bundle manifest');
  const paths = match[1].replace(/#.*$/gm, '').trim().split(/\s+/);
  const body = ai.read('llms-' + tier + '.txt');
  const actual = [...body.matchAll(/^<source>([^<]+)<\/source>$/gm)].map(m => m[1]);
  assert.deepEqual(paths, actual, 'Bundle and source sequence differ');
  assert.equal(paths.length, new Set(paths).size, 'Repeated source in bundle');
  for (const p of paths) assert(ai.read(p).trim(), 'Empty play source');
  return { paths, body };
}
const full = bundle('full'), start = bundle('start'), core = bundle('core');
const pool = new Set(full.paths);
const groups = [
  ['Knowledge and tokenomics', /^(knowledge|tokenomics)\//],
  ['Playbooks, awareness and strategy', /^(playbooks|awareness|strategy)\//],
  ['Guild profiles, directory and data', /^guilds\//],
  ['API, schemas, reference, protocols and patterns', /^(api|schemas|reference|protocols|patterns)\//],
  ['Developer docs, examples and troubleshooting', /^(develop|examples|troubleshooting)\//],
  ['Canonical skills and support files', /^\.cursor\/skills\//],
  ['Published skill mirror and marker', /^skills\//],
  ['Site Markdown exports', /^md\//],
  ['Lab code, tests, vendor and build tools', /^scripts\/lab\//],
  ['Other scripts, fixtures, CI checks and notes', /^scripts\//],
  ['Generated reference files', /^generated\//],
  ['Social preview images', /^assets\/og\//],
  ['Published Lab assets', /^assets\/lab\//],
  ['Other assets including SUI and fonts', /^assets\//],
  ['Remaining guides, entry pages, data and site files', /./],
];
const rows = groups.map(([name]) => ({ name, files: 0, md: 0, full: 0 }));
for (const f of ai.files) {
  const g = rows[groups.findIndex(([, re]) => re.test(f))];
  g.files++;
  if (f.endsWith('.md')) g.md++;
  if (pool.has(f)) g.full++;
}
const row = g => '| ' + [g.name, num(g.files), g.md, g.full].join(' | ') + ' |';
const skills = ai.files.filter(x => x.startsWith('.cursor/skills/'));
for (const f of skills) assert.equal(ai.read(f), ai.read(f.slice('.cursor/'.length)), 'Skills mirror differs');
const mirrors = ai.files.filter(x => x.startsWith('md/') && x.endsWith('.txt'));
for (const f of mirrors) ai.read(f.slice(3, -4) + '.md');

const claims = k => {
  const data = JSON.parse(ai.read('_data/' + k + '.json'));
  const ids = data[k].map(r => r.id);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate claim');
  const labels = new Set(full.body.match(/[RF]\.[\w.-]*[\w-]/g));
  assert(ids.every(id => labels.has(id)), 'Claim missing from play bundle');
  return { n: ids.length, pin: data.verified_against.match(/structsd v[\d.]+/)?.[0] };
};
const facts = claims('facts'), rules = claims('rules');
assert(facts.pin && facts.pin === rules.pin, 'Different source versions');
const names = new Set([...local('messages.js').matchAll(/"name": "(Msg\w+)"/g)].map(m => m[1]));
const mentioned = new Set(full.body.match(/\bMsg[A-Z]\w*\b/g));
assert(names.size && [...names].every(k => mentioned.has(k)), 'XYZ message missing from bundle');

const js = desktop.files.filter(f => f.endsWith('.js'));
const pages = desktop.files.filter(f => f.endsWith('.html'));
const loaded = new Set();
const entry = pages.map(page => {
  const refs = [...desktop.read(page).matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map(m => m[1]);
  const scripts = [...new Set(refs.filter(s => !s.startsWith('../')))];
  for (const f of scripts) { assert(js.includes(f), 'Unresolved console script'); loaded.add(f); }
  return '| [' + page + '](../../../structs-universe/frontend/console/' + page + ') | ' +
    [scripts.length, count(scripts, /^rooms\//), count(refs, /^\.\.\//)].join(' | ') + ' |';
});
const crosswalks = local('DESKTOP-TEAM.md') + local('DESKTOP-ROOMS.md');
const linked = new Set([...crosswalks.matchAll(/\]\(\.\.\/\.\.\/\.\.\/structs-universe\/frontend\/console\/([^#)]+\.js)(?:#L[\d-]+)?\)/g)].map(m => m[1]));
assert(js.every(f => linked.has(f)), 'A console script is missing from the two reviews');
const changed = desktop.diff.map(d => d[2]);
const edits = i => desktop.diff.reduce((n, d) => n + Number(d[i]), 0);
const rooms = count(js, /^rooms\//);
const outside = ['run/found-a-guild.md', 'awareness/briefing.md', 'schemas/records.md', 'examples/workflows/permission-checking.md']
  .filter(f => ai.files.includes(f) && !pool.has(f)).map(f => '[' + f + '](../../../structs-ai/' + f + ')');

const report = `# What this review covers

[Gameplay](RULES.md) · [Desktop rooms](DESKTOP-ROOMS.md) · [Desktop coordination and windows](DESKTOP-TEAM.md) · [XYZ message register](MESSAGES.md)

**This inventory measures source coverage.** The design review reads gameplay and console behaviour in depth. The offline check separately opens every tracked file in the two scopes, decodes text, counts assets and checks the relationships below. It cannot establish line-by-line human review, current server behaviour or player preferences.

## Structs.ai

The local [structs-ai](../../../structs-ai/README.md) checkout at \`${ai.head}\` has **${num(ai.files.length)} tracked files** and ${ai.diff.length} tracked changes against HEAD. The scan decoded ${num(ai.textN)} text files and counted ${ai.files.length - ai.textN} image or font binaries. Each file belongs to one row. The last two columns are subsets.

| Group | Files | Markdown | Full play sources |
| --- | ---: | ---: | ---: |
${rows.map(row).join('\n')}
${row({ name: '**Total**', files: ai.files.length, md: count(ai.files, /\.md$/), full: pool.size })}

- The [bundle generator](../../../structs-ai/scripts/generate-llms-full.sh) declares ${start.paths.length} Start, ${core.paths.length} Core and **${pool.size} Full** sources. The source tags in each tracked bundle match its manifest in order. The sets overlap. This comparison does not rebuild their contents.
- [Facts](../../../structs-ai/_data/facts.json) and [rules](../../../structs-ai/_data/rules.json) cite **${facts.pin}**. The [full bundle](../../../structs-ai/llms-full.txt) mentions all ${facts.n} fact IDs, ${rules.n} rule IDs and ${names.size} XYZ message names. A mention establishes discoverability. The [rules review](RULES.md) checks specific effects against game code.
- All ${skills.length} canonical skill files match their published copies. Each of the ${mirrors.length} exported text pages maps to a Markdown path. Generated copies, bundles and artwork add no independent evidence for a rule.
- The full bundle leaves out material relevant to the experience, including ${outside.join(', ')}. Use the full repository when checking stewardship, briefings, state and rights.

## Desktop console

[structs-universe](../../../structs-universe/frontend/console/index.html) at \`${desktop.head}\` plus local edits has **${desktop.files.length} tracked files under \`frontend/console\`**. The two reviews link all ${js.length} scripts, with ${rooms} under \`rooms/\` and ${js.length - rooms} at console level. The remainder includes ${pages.length} HTML entries, ${count(desktop.files, /\.css$/)} stylesheets and ${count(desktop.files, /^fonts\//)} font-related files. Compared with HEAD, ${changed.length} files changed, including ${count(changed, /\.js$/)} scripts and ${count(changed, /\.css$/)} stylesheets, with ${edits(0)} lines added and ${edits(1)} removed.

| HTML entry | Direct scripts in console | Of those, room scripts | References above console |
| --- | ---: | ---: | ---: |
${entry.join('\n')}

The entries share dependencies. Together their static script tags load **${loaded.size} distinct console scripts**. The other ${js.length - loaded.size} are covered under [older chat](DESKTOP-TEAM.md#what-this-review-covers). Static tags cannot show which conditional actions a user can perform. The selected native handlers and fixtures cited in the reviews sit outside this console count. The packaged client and deployed structs.app were not exercised by this inventory.

## Reproduce offline

Run \`node docs/vision/review-sources.mjs --check\` in XYZ with both sibling checkouts present. Omit the flag to print an updated report. The [script](review-sources.mjs) uses \`git ls-files\` and reads tracked working copies, including staged and unstaged edits. It excludes untracked files, runs no sibling scripts and makes no network requests.
`;
if (process.argv[2] === '--check') {
  assert(local('SOURCES.md') === report, 'Source inventory changed. Run the script without --check to see the new report.');
  console.log('Offline source inventory matches.');
} else if (process.argv[2]) {
  throw Error('Use --check or no argument');
} else {
  process.stdout.write(report);
}
