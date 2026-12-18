import type * as React from 'react';

import { parseLatex } from './parse';
import { renderMathml } from './render';

/**
 * The lazily loaded part of the maths renderer (parser plus MathML builder). Only `./index.ts` imports it, with a
 * dynamic `import()`.
 *
 * @returns The `<math>` element, or null when the formula is outside the supported subset.
 */
export function renderMath(src: string, display: boolean): React.ReactElement | null {
	const nodes = parseLatex(src);
	return nodes ? renderMathml(nodes, display) : null;
}
