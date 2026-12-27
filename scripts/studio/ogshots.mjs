/* Share pictures (Open Graph, 1200×630) cut from the README's screenshots (docs/*.jpg, 1440×900):
 * scaled to 1200 wide, then a 630-row crop. public/og.jpg is the site's picture (the title
 * screen); public/og/<name>.jpg is each screen's, named in src/data/seo.ts. Run docshots first.
 *   node scripts/studio/ogshots.mjs [title battle ...] */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = join(ROOT, 'public', 'og');
mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'structs-og-'));
const selected = process.argv.slice(2);
const cut = (name, dest) => {
  if (selected.length && !selected.includes(name)) return;
  const src = join(ROOT, 'docs', name + '.jpg');
  if (!existsSync(src)) { console.log('△ no docs/' + name + '.jpg'); return; }
  const mid = join(tmp, name + '.jpg');
  const cover = name === 'title' || name === 'galaxy';
  const size = cover ? ['775', '1240'] : ['750', '1200'];
  execFileSync('sips', ['-z', ...size, src, '--out', mid], { stdio: 'ignore' });
  // Clear the navigation, leave the battle meters intact and keep dated events off the cover.
  const offset = cover ? ['--cropOffset', '72', '20'] : name === 'battle' ? ['--cropOffset', '42', '0'] : [];
  execFileSync('sips', ['-c', '630', '1200', ...offset, mid, '-s', 'formatOptions', '82', '--out', dest], { stdio: 'ignore' });
  console.log('✓ ' + dest.slice(ROOT.length));
};
cut('title', join(ROOT, 'public', 'og.jpg'));
for (const name of ['lobby', 'academy', 'galaxy', 'combat', 'grid', 'battle', 'codex', 'deck', 'robots', 'forge', 'economy', 'intel']) cut(name, join(OUT, name + '.jpg'));
rmSync(tmp, { recursive: true, force: true });
