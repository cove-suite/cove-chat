import * as React from 'react';

import { cn } from '@/lib/utils';
import { parseMarkdown, type BlockNode, type InlineNode, type MarkdownMode } from '@/lib/markdown';

export interface MarkdownTextProps {
	/** Raw source text. */
	text: string;
	/** `chat` for messages (default), `document` for release notes. */
	mode?: MarkdownMode;
	className?: string;
	/** Renders a plain text run; chat uses it to turn emoji and `:shortcodes:` into images. */
	renderPlain?: (value: string, key: React.Key) => React.ReactNode;
	/** Renders an `@mention`; when omitted mentions are styled text. */
	renderMention?: (value: string, key: React.Key) => React.ReactNode;
	/**
	 * Identifies this text for the parse cache, normally `message id + edited_at`, so scrolling back to a message
	 * does not parse it again. Without it the text itself is the key.
	 */
	cacheKey?: string;
}

export type RenderProps = Pick<MarkdownTextProps, 'renderPlain' | 'renderMention'> & {
	/** What the hidden parts of this text are uncovered together by. */
	id: string;
	/** Set inside covered text: wraps each piece that is not a plain word or a mention. */
	atom?: (el: React.ReactElement) => React.ReactNode;
};

/** Formulas drawn so far in one render pass; past {@link MAX_FORMULAS_PER_MESSAGE} they stay as source. */
interface FormulaBudget {
	used: number;
}

// Parse results by key, newest last (a Map keeps insertion order); the oldest of 500 goes first. The stored text
// guards against a stale key.
const parseCache = new Map<string, { text: string; blocks: BlockNode[] }>();

function parseCached(text: string, mode: MarkdownMode, cacheKey: string | undefined): BlockNode[] {
	const key = mode + (cacheKey ?? text);
	const hit = parseCache.get(key);
	if (hit?.text === text) return hit.blocks;
	const blocks = parseMarkdown(text, mode);
	parseCache.delete(key);
	parseCache.set(key, { text, blocks });
	if (parseCache.size > 500) parseCache.delete(parseCache.keys().next().value as string);
	return blocks;
}

/** Most formulas drawn in one message; later ones stay as source (same value as lib/math). */
const MAX_FORMULAS_PER_MESSAGE = 50;

// Code blocks and maths are drawn by a module that loads on first use, so plain chat text never pays for it.
const loadRich = () => import('./rich-markdown');
const SpoilerText = React.lazy(() => import('./spoiler-text'));
const RichCode = React.lazy(() => loadRich().then((m) => ({ default: m.CodeBlock })));
const RichMath = React.lazy(() => loadRich().then((m) => ({ default: m.MathView })));

const INLINE_CODE = 'rounded border border-border bg-[var(--code-bg)] px-1 py-px font-mono text-[0.9em] whitespace-pre-wrap';

/** What shows until the rich module arrives: the same text in the same box, so nothing jumps. */
const CodeFallback: React.FC<{ value: string; lang?: string }> = ({ value, lang }) => (
	<div className="my-1 overflow-hidden rounded-md border border-border bg-[var(--code-bg)] text-start" dir="ltr">
		<div className="h-8 border-b border-border px-2.5 text-xs leading-8 text-muted-foreground">{lang || ''}</div>
		<pre className="m-0 overflow-x-auto px-3 py-2.5 font-mono text-[13px] leading-[18px] whitespace-pre text-foreground [font-variant-ligatures:none]">
			<code>{value}</code>
		</pre>
	</div>
);

const MathView: React.FC<{ src: string; display: boolean; enabled: boolean }> = ({ src, display, enabled }) => (
	<React.Suspense fallback={display ? <div className="my-2 overflow-x-auto text-center whitespace-pre-wrap" dir="ltr">{src}</div> : <span dir="ltr">{src}</span>}>
		<RichMath src={src} display={display} enabled={enabled} />
	</React.Suspense>
);

function renderInline(nodes: InlineNode[], props: RenderProps, budget: FormulaBudget, keyPrefix = ''): React.ReactNode[] {
	const atom = props.atom ?? ((el: React.ReactElement) => el);
	return nodes.map((n, i) => {
		const key = `${keyPrefix}${i}`;
		switch (n.type) {
			case 'text':
				return props.renderPlain ? props.renderPlain(n.value, key) : <React.Fragment key={key}>{n.value}</React.Fragment>;
			case 'code':
				return atom(
					<code key={key} className={INLINE_CODE} dir="ltr">
						{n.value}
					</code>,
				);
			case 'math':
				return atom(<MathView key={key} src={n.value} display={n.display} enabled={budget.used++ < MAX_FORMULAS_PER_MESSAGE} />);
			case 'bold':
				return <strong key={key} className="font-semibold">{renderInline(n.children, props, budget, `${key}.`)}</strong>;
			case 'italic':
				return <em key={key}>{renderInline(n.children, props, budget, `${key}.`)}</em>;
			case 'strike':
				return <del key={key}>{renderInline(n.children, props, budget, `${key}.`)}</del>;
			case 'underline':
				return <u key={key} className="underline-offset-2">{renderInline(n.children, props, budget, `${key}.`)}</u>;
			case 'spoiler': {
				const inner = (p: RenderProps) => renderInline(n.children, p, budget, `${key}.`);
				// Hidden text inside hidden text is covered by the outer one.
				return props.atom ? (
					<React.Fragment key={key}>{inner(props)}</React.Fragment>
				) : (
					<React.Suspense key={key} fallback={null}>
						<SpoilerText base={props} render={inner} />
					</React.Suspense>
				);
			}
			case 'link':
				// noopener/noreferrer: the target page must not reach window.opener or learn which chat linked it.
				return (
					<a key={key} href={n.href} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" className="text-link hover:underline break-words [unicode-bidi:isolate]">
						{renderInline(n.children, props, budget, `${key}.`)}
					</a>
				);
			case 'url':
			case 'email':
				return atom(
					<a key={key} href={n.href} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" className="text-link hover:underline [overflow-wrap:anywhere] [unicode-bidi:isolate]">
						{n.value}
					</a>,
				);
			case 'mention':
				return props.renderMention ? (
					props.renderMention(n.value, key)
				) : (
					<span key={key} className="font-medium text-link">
						{n.value}
					</span>
				);
		}
	});
}

const HEADING_CLASS: Record<number, string> = {
	1: 'text-lg font-bold mt-3 mb-1.5',
	2: 'text-base font-bold mt-3 mb-1.5',
	3: 'text-[15px] font-semibold mt-2.5 mb-1',
	4: 'text-sm font-semibold mt-2 mb-1',
	5: 'text-sm font-semibold mt-2 mb-1',
	6: 'text-xs font-semibold mt-2 mb-1 text-muted-foreground',
};

function renderBlocks(blocks: BlockNode[], mode: MarkdownMode, props: RenderProps, budget: FormulaBudget): React.ReactNode[] {
	return blocks.map((b, i) => {
		switch (b.type) {
			case 'text':
				// Chat text keeps its newlines (the container is whitespace-pre-wrap); documents use real paragraphs that
				// still show the author's single newlines, so notices like "Device: …\nIP: …" keep their line layout.
				return mode === 'document' ? (
					<p key={i} className="my-1.5 whitespace-pre-wrap">
						{renderInline(b.children, props, budget)}
					</p>
				) : (
					<React.Fragment key={i}>{renderInline(b.children, props, budget)}</React.Fragment>
				);
			case 'code':
				return (
					<React.Suspense key={i} fallback={<CodeFallback value={b.value} lang={b.lang} />}>
						<RichCode value={b.value} lang={b.lang} />
					</React.Suspense>
				);
			case 'math':
				return <MathView key={i} src={b.value} display enabled={budget.used++ < MAX_FORMULAS_PER_MESSAGE} />;
			case 'quote':
				return (
					<blockquote key={i} className="my-1 border-s-[3px] border-primary/60 ps-2.5 text-foreground/80 whitespace-pre-wrap">
						{renderBlocks(b.children, mode, props, budget)}
					</blockquote>
				);
			case 'heading': {
				const Tag = `h${Math.min(b.level, 6)}` as 'h1';
				return (
					<Tag key={i} className={cn('whitespace-normal', HEADING_CLASS[b.level])}>
						{renderInline(b.children, props, budget)}
					</Tag>
				);
			}
			case 'list': {
				const Tag = b.ordered ? 'ol' : 'ul';
				return (
					<Tag
						key={i}
						start={b.ordered ? b.start : undefined}
						className={cn('my-1 ps-5 whitespace-normal', b.ordered ? 'list-decimal' : 'list-disc')}
					>
						{b.items.map((item, j) => (
							<li key={j} className="my-0.5 marker:text-muted-foreground">
								{renderBlocks(item, mode, props, budget)}
							</li>
						))}
					</Tag>
				);
			}
			case 'hr':
				return <hr key={i} className="my-3 border-border" />;
		}
	});
}

/**
 * Renders chat text or release notes as Markdown through React elements only (no HTML injection), with
 * http(s)/mailto links, highlighted code blocks with a copy button, maths (native MathML) and selectable text.
 *
 * @param text - Raw source.
 * @param mode - `chat` (default) or `document`.
 */
export const MarkdownText: React.FC<MarkdownTextProps> = React.memo(({ text, mode = 'chat', className, renderPlain, renderMention, cacheKey }) => {
	const blocks = React.useMemo(() => parseCached(text, mode, cacheKey), [text, mode, cacheKey]);
	// `contents` in chat so the text still flows inline with the "(edited)" mark; user-select is inherited either way.
	return (
		<div className={cn('select-text', mode === 'document' ? 'block' : 'contents', className)}>
			{renderBlocks(blocks, mode, { renderPlain, renderMention, id: cacheKey ?? text }, { used: 0 })}
		</div>
	);
});
MarkdownText.displayName = 'MarkdownText';
