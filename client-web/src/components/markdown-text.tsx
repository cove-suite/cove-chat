import * as React from 'react';
import { IconCheck, IconChevronDown, IconCopy } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';
import { highlight, highlightCached, loadHighlighter, type Token } from '@/lib/highlight';
import { LRU } from '@/lib/lru';
import { parseMarkdown, type BlockNode, type InlineNode, type MarkdownMode } from '@/lib/markdown';
import { loadMath, mathCached, MAX_FORMULAS_PER_MESSAGE, renderMathAsync } from '@/lib/math';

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

type RenderProps = Pick<MarkdownTextProps, 'renderPlain' | 'renderMention'>;

/** Formulas drawn so far in one render pass; past {@link MAX_FORMULAS_PER_MESSAGE} they stay as source. */
interface FormulaBudget {
	used: number;
}

const PARSE_CACHE_SIZE = 500;
const parseCache = new LRU<string, { text: string; blocks: BlockNode[] }>(PARSE_CACHE_SIZE);

/** Parses once per key; the stored text guards against a stale key. */
function parseCached(text: string, mode: MarkdownMode, cacheKey: string | undefined): BlockNode[] {
	const key = `${mode}\u0000${cacheKey ?? text}`;
	const hit = parseCache.get(key);
	if (hit && hit.text === text) return hit.blocks;
	const blocks = parseMarkdown(text, mode);
	parseCache.set(key, { text, blocks });
	return blocks;
}

let prefetchQueued = false;
/**
 * After the first code or maths chunk is needed, fetches the other one while the browser is idle, so the next
 * message of the other kind draws immediately.
 */
function prefetchRichChunks(): void {
	if (prefetchQueued) return;
	prefetchQueued = true;
	const run = () => {
		void loadHighlighter().catch(() => undefined);
		void loadMath().catch(() => undefined);
	};
	if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 4000 });
	else setTimeout(run, 1500);
}

/** Highlighted tokens for a block, or null until the chunk arrives (the block then shows plain text in the same box). */
function useHighlighted(lang: string, code: string): Token[] | null {
	const key = `${lang}\u0000${code}`;
	const cached = lang ? highlightCached(lang, code) : undefined;
	const [loaded, setLoaded] = React.useState<{ key: string; tokens: Token[] } | null>(null);
	React.useEffect(() => {
		if (!lang || cached) return;
		let live = true;
		prefetchRichChunks();
		highlight(lang, code).then(
			(tokens) => live && setLoaded({ key, tokens }),
			() => undefined,
		);
		return () => {
			live = false;
		};
	}, [lang, code, cached, key]);
	return cached ?? (loaded?.key === key ? loaded.tokens : null);
}

const TOKEN_CLASS: Record<string, string> = {
	keyword: 'tok-keyword',
	string: 'tok-string',
	comment: 'tok-comment',
	number: 'tok-number',
	type: 'tok-type',
	function: 'tok-function',
};

/** Lines shown before a long block collapses. */
const COLLAPSE_LINES = 15;
/** Must match `leading-[18px]` on the code. */
const CODE_LINE_HEIGHT = 18;

/** Copies [value] to the clipboard, resolving to whether it worked (it can be denied or unavailable). */
async function copyText(value: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(value);
		return true;
	} catch {
		return false;
	}
}

/**
 * Fenced code block: a header with the language and a copy button, then the code. With a language the code is
 * coloured once the highlighter chunk has loaded; until then (and for unlabelled blocks) the same text shows plain in
 * the same box, so the height never changes and the message list does not jump. Blocks over 15 lines collapse.
 *
 * @param value - Code to show and copy.
 * @param lang - Optional language label from the fence.
 */
export const CodeBlock: React.FC<{ value: string; lang?: string }> = ({ value, lang }) => {
	const { t } = useTranslation();
	const [copied, setCopied] = React.useState(false);
	const [expanded, setExpanded] = React.useState(false);
	const tokens = useHighlighted(lang ?? '', value);
	const lineCount = React.useMemo(() => value.split('\n').length, [value]);
	const collapsed = lineCount > COLLAPSE_LINES && !expanded;

	React.useEffect(() => {
		if (!copied) return;
		const id = setTimeout(() => setCopied(false), 1400);
		return () => clearTimeout(id);
	}, [copied]);

	return (
		<div className="group/code relative my-1 overflow-hidden rounded-md border border-border bg-[var(--code-bg)] text-start" dir="ltr" data-testid="code-block">
			<div className="flex h-8 items-center justify-between gap-2 border-b border-border px-2.5 text-xs text-muted-foreground select-none">
				<span className="truncate">{lang || ''}</span>
				<button
					type="button"
					onClick={async (e) => {
						e.stopPropagation();
						if (await copyText(value)) setCopied(true);
					}}
					onMouseDown={(e) => e.stopPropagation()}
					aria-label={t('chat.copy_code')}
					title={t('chat.copy_code')}
					className="flex size-6 cursor-pointer items-center justify-center rounded hover:bg-accent hover:text-foreground"
				>
					{copied ? <IconCheck size={14} className="text-success" /> : <IconCopy size={14} />}
					<span className="sr-only">{copied ? t('chat.copied') : t('chat.copy_code')}</span>
				</button>
			</div>
			<pre
				dir="ltr"
				className="m-0 overflow-x-auto px-3 py-2.5 font-mono text-[13px] leading-[18px] whitespace-pre text-foreground select-text [font-variant-ligatures:none]"
				style={collapsed ? { maxHeight: COLLAPSE_LINES * CODE_LINE_HEIGHT + 10, overflowY: 'hidden' } : undefined}
			>
				<code>
					{tokens
						? tokens.map((tk, i) =>
								tk.kind ? (
									<span key={i} className={TOKEN_CLASS[tk.kind]}>
										{tk.text}
									</span>
								) : (
									<React.Fragment key={i}>{tk.text}</React.Fragment>
								),
							)
						: value}
				</code>
			</pre>
			{lineCount > COLLAPSE_LINES && collapsed && (
				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation();
						setExpanded(true);
					}}
					onMouseDown={(e) => e.stopPropagation()}
					className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 border-t border-border text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
				>
					<IconChevronDown size={14} />
					{t('chat.show_all_lines', { count: lineCount })}
				</button>
			)}
		</div>
	);
};

/** Maths state: the drawn element, null when it cannot be drawn, or undefined while the chunk loads. */
function useMath(src: string, display: boolean, enabled: boolean): React.ReactElement | null | undefined {
	const key = `${display ? 'd' : 'i'}\u0000${src}`;
	const cached = enabled ? mathCached(src, display) : null;
	const [loaded, setLoaded] = React.useState<{ key: string; out: React.ReactElement | null } | null>(null);
	React.useEffect(() => {
		if (!enabled || cached !== undefined) return;
		let live = true;
		prefetchRichChunks();
		renderMathAsync(src, display).then(
			(out) => live && setLoaded({ key, out }),
			() => live && setLoaded({ key, out: null }),
		);
		return () => {
			live = false;
		};
	}, [src, display, enabled, cached, key]);
	if (cached !== undefined) return cached;
	return loaded?.key === key ? loaded.out : undefined;
}

/**
 * Inline or display maths. While the chunk loads it shows its source at the same font size; a formula outside the
 * supported subset (or past the per-message limit) stays as its source in the inline-code style, never an error.
 */
const MathView: React.FC<{ src: string; display: boolean; enabled: boolean }> = ({ src, display, enabled }) => {
	const out = useMath(src, display, enabled);
	if (out === undefined) {
		return display ? (
			<div className="my-1 overflow-x-auto text-center whitespace-pre-wrap" dir="ltr">
				{src}
			</div>
		) : (
			<span dir="ltr">{src}</span>
		);
	}
	if (out === null) {
		const source = display ? `$$${src}$$` : `$${src}$`;
		return display ? (
			<div className="my-1 overflow-x-auto" dir="ltr">
				<code className="rounded border border-border bg-[var(--code-bg)] px-1 py-px font-mono text-[0.9em] whitespace-pre-wrap">{source}</code>
			</div>
		) : (
			<code className="rounded border border-border bg-[var(--code-bg)] px-1 py-px font-mono text-[0.9em] whitespace-pre-wrap" dir="ltr">
				{source}
			</code>
		);
	}
	return display ? (
		<div className="cove-math my-1 max-w-full overflow-x-auto overflow-y-hidden text-center" dir="ltr">
			{out}
		</div>
	) : (
		<span className="cove-math" dir="ltr">
			{out}
		</span>
	);
};

function renderInline(nodes: InlineNode[], props: RenderProps, budget: FormulaBudget, keyPrefix = ''): React.ReactNode[] {
	return nodes.map((n, i) => {
		const key = `${keyPrefix}${i}`;
		switch (n.type) {
			case 'text':
				return props.renderPlain ? props.renderPlain(n.value, key) : <React.Fragment key={key}>{n.value}</React.Fragment>;
			case 'code':
				return (
					<code key={key} className="rounded border border-border bg-[var(--code-bg)] px-1 py-px font-mono text-[0.9em] whitespace-pre-wrap" dir="ltr">
						{n.value}
					</code>
				);
			case 'math':
				return <MathView key={key} src={n.value} display={n.display} enabled={budget.used++ < MAX_FORMULAS_PER_MESSAGE} />;
			case 'bold':
				return <strong key={key} className="font-semibold">{renderInline(n.children, props, budget, `${key}.`)}</strong>;
			case 'italic':
				return <em key={key}>{renderInline(n.children, props, budget, `${key}.`)}</em>;
			case 'strike':
				return <del key={key}>{renderInline(n.children, props, budget, `${key}.`)}</del>;
			case 'link':
				// noopener/noreferrer: the target page must not reach window.opener or learn which chat linked it.
				return (
					<a key={key} href={n.href} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" className="text-link hover:underline break-words [unicode-bidi:isolate]">
						{renderInline(n.children, props, budget, `${key}.`)}
					</a>
				);
			case 'url':
			case 'email':
				return (
					<a key={key} href={n.href} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" className="text-link hover:underline [overflow-wrap:anywhere] [unicode-bidi:isolate]">
						{n.value}
					</a>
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
				return <CodeBlock key={i} value={b.value} lang={b.lang} />;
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
			{renderBlocks(blocks, mode, { renderPlain, renderMention }, { used: 0 })}
		</div>
	);
});
MarkdownText.displayName = 'MarkdownText';
