// Fails the build when the main entry chunk of the web client grows by more than 2 KB over the committed baseline
// (bundle-baseline.json), and prints the size of every lazy chunk so growth there is visible too.
//
//   node scripts/check-bundle-size.mjs            check dist/ against the baseline
//   node scripts/check-bundle-size.mjs --update   write the current size as the new baseline (do this on purpose, in
//                                                 a commit that says why the entry chunk had to grow)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const baselinePath = join(root, 'bundle-baseline.json');
const ALLOWED_GROWTH = 2 * 1024;

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const size = (file) => {
	const buf = readFileSync(file);
	return { raw: buf.length, gzip: gzipSync(buf).length };
};

// The entry chunk is the module script index.html loads.
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entryMatch = /<script[^>]+type="module"[^>]+src="\/?(assets\/[^"]+\.js)"/.exec(html);
if (!entryMatch) {
	console.error('check-bundle-size: no module script found in dist/index.html. Run the build first.');
	process.exit(2);
}
const entryFile = entryMatch[1];
const entry = size(join(dist, entryFile));

const lazy = readdirSync(join(dist, 'assets'))
	.filter((f) => f.endsWith('.js') && `assets/${f}` !== entryFile)
	.map((f) => ({ name: f, ...size(join(dist, 'assets', f)) }))
	.sort((a, b) => b.raw - a.raw);

console.log(`entry chunk  ${entryFile}  ${kb(entry.raw)} (gzip ${kb(entry.gzip)})`);
console.log('lazy chunks:');
for (const c of lazy) console.log(`  ${c.name.padEnd(48)} ${kb(c.raw).padStart(10)}  gzip ${kb(c.gzip).padStart(9)}`);

if (process.argv.includes('--update')) {
	writeFileSync(baselinePath, `${JSON.stringify({ entryBytes: entry.raw, entryGzipBytes: entry.gzip }, null, 2)}\n`);
	console.log(`baseline updated to ${entry.raw} bytes`);
	process.exit(0);
}

const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const growth = entry.raw - baseline.entryBytes;
console.log(`baseline     ${baseline.entryBytes} bytes, now ${entry.raw} (${growth >= 0 ? '+' : ''}${growth} bytes, limit +${ALLOWED_GROWTH})`);
if (growth > ALLOWED_GROWTH) {
	console.error(
		`The entry chunk grew by ${kb(growth)}, more than the allowed ${kb(ALLOWED_GROWTH)}.\n` +
			'Move the new code into a lazy chunk (dynamic import), or, if the growth is deliberate, run\n' +
			'`node scripts/check-bundle-size.mjs --update` and commit bundle-baseline.json with the reason.',
	);
	process.exit(1);
}
