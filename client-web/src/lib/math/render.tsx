import * as React from 'react';

import type { MathNode } from './parse';

/** Attributes that map to inline style instead of a MathML attribute. */
function propsOf(attrs: Record<string, string> | undefined, key: number): Record<string, unknown> {
	const props: Record<string, unknown> = { key };
	if (!attrs) return props;
	const style: React.CSSProperties = {};
	for (const [k, v] of Object.entries(attrs)) {
		if (k === 'bold') style.fontWeight = 700;
		else if (k === 'sans') style.fontFamily = 'ui-sans-serif, system-ui, sans-serif';
		else if (k === 'mono') style.fontFamily = 'ui-monospace, Consolas, monospace';
		else props[k] = v;
	}
	if (Object.keys(style).length) props.style = style;
	return props;
}

/** Builds React elements (native MathML) from the parsed tree. Nothing here is ever an HTML string. */
export function toElements(nodes: MathNode[]): React.ReactNode[] {
	return nodes.map((n, i) => {
		const props = propsOf(n.attrs, i);
		if (n.text !== undefined) return React.createElement(n.tag, props, n.text);
		return React.createElement(n.tag, props, ...(n.children ? toElements(n.children) : []));
	});
}

/**
 * Wraps a formula in `<math>`.
 *
 * @param nodes - Output of `parseLatex`.
 * @param display - True for display maths (centred, big operators with limits above and below).
 */
export function renderMathml(nodes: MathNode[], display: boolean): React.ReactElement {
	return React.createElement('math', { display: display ? 'block' : 'inline', dir: 'ltr' }, ...toElements(nodes));
}
