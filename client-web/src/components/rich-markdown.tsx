import * as React from 'react';
import { IconCheck, IconChevronDown, IconCopy } from '@cove-suite/icons';
import { useTranslation } from 'react-i18next';

import { highlight, highlightCached, loadHighlighter, type Token } from '@/lib/highlight';
import { loadMath, mathCached, renderMathAsync } from '@/lib/math';

/**
 * The code block and maths views. This module is loaded on demand (see markdown-text.tsx), so a chat with only plain
 * text never downloads it.
 */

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
		const id = setTimeout(() => setCopied(false), 1500);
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
					{copied ? <IconCheck size={14} className="text-success animate-in fade-in zoom-in-50 duration-200" /> : <IconCopy size={14} />}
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
export const MathView: React.FC<{ src: string; display: boolean; enabled: boolean }> = ({ src, display, enabled }) => {
	const out = useMath(src, display, enabled);
	if (out === undefined) {
		return display ? (
			<div className="my-2 overflow-x-auto text-center whitespace-pre-wrap" dir="ltr">
				{src}
			</div>
		) : (
			<span dir="ltr">{src}</span>
		);
	}
	if (out === null) {
		const source = display ? `$$${src}$$` : `$${src}$`;
		return display ? (
			<div className="my-2 overflow-x-auto" dir="ltr">
				<code className="rounded border border-border bg-[var(--code-bg)] px-1 py-px font-mono text-[0.9em] whitespace-pre-wrap">{source}</code>
			</div>
		) : (
			<code className="rounded border border-border bg-[var(--code-bg)] px-1 py-px font-mono text-[0.9em] whitespace-pre-wrap" dir="ltr">
				{source}
			</code>
		);
	}
	return display ? (
		<div className="cove-math my-2 max-w-full overflow-x-auto overflow-y-hidden text-center" dir="ltr">
			{out}
		</div>
	) : (
		<span className="cove-math" dir="ltr">
			{out}
		</span>
	);
};

