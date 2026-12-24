// Draws doodles/no-blocked.svg (the closed gate) by hand: strokes are expanded to one filled ink outline, like the other doodles.
// Needs paper and paperjs-offset, see gen-doodles.mjs. Run it before gen-doodles.mjs.
import fs from 'node:fs';
import paper from 'paper';
import { PaperOffset } from 'paperjs-offset';
paper.setup(new paper.Size(10, 10));

const posts = ['M420 1920V580q0-120 120-120t120 120V1920', 'M2460 1920V580q0-120 120-120t120 120V1920'];
const pickets = [920, 1240, 1560, 1880, 2200].map((x, i) => {
	const top = [740, 640, 600, 640, 740][i];
	return `M${x - 110} 1760V${top + 80}L${x} ${top - 50}L${x + 110} ${top + 80}V1760`;
});
const rails = ['M660 980H2460', 'M660 1480H2460', 'M280 1940H2840'];
let ink = null;
for (const d of [...posts, ...pickets, ...rails]) {
	const line = PaperOffset.offsetStroke(new paper.Path({ pathData: d, insert: false }), 22, { cap: 'round', join: 'round', insert: false });
	ink = ink ? ink.unite(line, { insert: false }) : line;
}
const latch = new paper.Path.Circle({ center: [2220, 1230], radius: 80, insert: false });
const round = (d) => d.replace(/(\d+\.\d)\d+/g, '$1');
const out = new URL('../doodles/no-blocked.svg', import.meta.url);
fs.writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="200 340 2720 1700" fill="none"><path fill="currentColor" d="${round(ink.pathData)}"/><path fill="var(--doodle-accent, #E8735A)" d="${round(latch.pathData)}"/></svg>\n`);
