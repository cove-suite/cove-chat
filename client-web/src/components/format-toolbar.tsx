import * as React from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { IconBold, IconCheck, IconCode, IconEyeOff, IconItalic, IconLink, IconQuote, IconStrikethrough, IconUnderline } from '@cove-suite/icons';

import type { ComposerInputHandle } from '@/domains/emoji/components/rich-input';
import { hasMark, toggleMark, type Mark } from '@/lib/formatting';
import { afterExit, animate } from '@/lib/motion/animate';
import { MOTION } from '@/lib/motion/values';
import { safeHref } from '@/lib/markdown';
import { cn } from '@/lib/utils';

export interface FormatToolbarProps {
	/** The composer field, or the textarea of a message being edited. */
	inputRef: React.RefObject<ComposerInputHandle | HTMLTextAreaElement | null>;
	value: string;
	onChange: (value: string) => void;
}

const BUTTONS: [Mark, React.FC<{ size?: number }>, string, string][] = [
	['bold', IconBold, 'row_bold', 'B'],
	['italic', IconItalic, 'row_italic', 'I'],
	['underline', IconUnderline, 'row_underline', 'U'],
	['strike', IconStrikethrough, 'row_strike', 'Shift+X'],
	['spoiler', IconEyeOff, 'row_hidden', 'Shift+P'],
	['code', IconCode, 'row_code', 'E'],
	['link', IconLink, 'row_link', 'K'],
	['quote', IconQuote, 'row_quote', ''],
];

/** Ctrl/Cmd with these keys (by position, so other keyboard layouts work); `+` means with Shift. */
const SHORTCUTS: Record<string, Mark> = { KeyB: 'bold', KeyI: 'italic', KeyU: 'underline', '+KeyX': 'strike', '+KeyP': 'spoiler', KeyE: 'code', KeyK: 'link' };

const GAP = 8;

/** The bar floats up as it appears, and a copy of it fades where it was as it leaves. */
function float(el: HTMLDivElement) {
	const host = el.parentElement ?? document.body;
	animate(el, [{ opacity: 0, transform: 'translateY(8px) scale(.97)' }, { opacity: 1, transform: 'none' }], MOTION.fast);
	return () => {
		const ghost = el.cloneNode(true) as HTMLDivElement;
		ghost.removeAttribute('role');
		ghost.setAttribute('aria-hidden', 'true');
		ghost.setAttribute('inert', '');
		Object.assign(ghost.style, { pointerEvents: 'none', opacity: '0' });
		host.append(ghost);
		afterExit(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.99)' }], MOTION.quick, () => ghost.remove());
	};
}

interface Selected {
	start: number;
	end: number;
	rect: DOMRect;
	/** Where the bar goes: the dialog the box is in, whose focus trap would refuse anything outside it, else the page. */
	host: HTMLElement;
}

/** The address as it will be written, or null when it is not http, https or mailto. */
function linkTarget(raw: string): string | null {
	const url = raw.trim();
	if (!url) return null;
	return safeHref(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`);
}

function readSelection(input: FormatToolbarProps['inputRef']['current']): Selected | null {
	const active = document.activeElement;
	if (!input || !active || !input.contains(active)) return null;
	const { selectionStart: start, selectionEnd: end } = input;
	if (start >= end) return null;
	let rect = active.getBoundingClientRect();
	const sel = window.getSelection();
	if (!(active instanceof HTMLTextAreaElement) && sel?.rangeCount) rect = sel.getRangeAt(0).getBoundingClientRect?.() ?? rect;
	return { start, end, rect, host: active.closest<HTMLElement>('[role="dialog"]') ?? document.body };
}

/** The bar above selected text in a message box, with its keyboard shortcuts. */
export default function FormatToolbar({ inputRef, value, onChange }: FormatToolbarProps) {
	const { t } = useTranslation();
	const [selected, setSelected] = React.useState<Selected | null>(null);
	/** The address being typed for a link, or null when the field is closed. */
	const [address, setAddress] = React.useState<string | null>(null);
	const [invalid, setInvalid] = React.useState(false);
	const bar = React.useRef<HTMLDivElement>(null);

	const attach = React.useCallback((el: HTMLDivElement) => {
		bar.current = el;
		const leave = float(el);
		return () => {
			bar.current = null;
			leave();
		};
	}, []);

	const read = React.useCallback(() => {
		// Using the bar itself keeps what was selected.
		if (bar.current?.contains(document.activeElement)) return;
		setSelected(readSelection(inputRef.current));
		setAddress(null);
	}, [inputRef]);

	const select = (start: number, end: number) => {
		requestAnimationFrame(() => {
			inputRef.current?.focus();
			inputRef.current?.setSelectionRange(start, end);
			setAddress(null);
			setSelected(readSelection(inputRef.current));
		});
	};

	const apply = (mark: Mark, at: { start: number; end: number }, href?: string) => {
		const edit = toggleMark(value, at.start, at.end, mark, href);
		onChange(edit.value);
		select(edit.start, edit.end);
	};

	const press = (mark: Mark, at: Selected) => {
		if (mark === 'link' && !hasMark(value, at.start, at.end, 'link')) {
			setSelected(at);
			setInvalid(false);
			setAddress('');
		} else apply(mark, at);
	};

	const keys = React.useRef<(e: KeyboardEvent) => void>(() => {});
	React.useEffect(() => {
		keys.current = (e) => {
			const input = inputRef.current;
			if (!input?.contains(e.target as Node)) return;
			// In a dialog, Tab steps from a selection into the bar: leaving the box any other way would close it.
			if (e.key === 'Tab' && !e.shiftKey && bar.current && selected && selected.host !== document.body) {
				e.preventDefault();
				e.stopPropagation();
				bar.current.querySelector('button')?.focus();
				return;
			}
			if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
			const mark = SHORTCUTS[(e.shiftKey ? '+' : '') + e.code];
			if (!mark) return;
			const at = readSelection(input);
			// The browser's own bold, italic and underline would not survive sending.
			if (!at && !['bold', 'italic', 'underline'].includes(mark)) return;
			e.preventDefault();
			e.stopPropagation();
			if (at) press(mark, at);
		};
	});

	React.useEffect(() => {
		const later = () => setTimeout(read, 0);
		const onKey = (e: KeyboardEvent) => keys.current(e);
		document.addEventListener('selectionchange', read);
		document.addEventListener('select', read, true);
		document.addEventListener('keyup', read);
		document.addEventListener('mouseup', later);
		document.addEventListener('focusout', later);
		window.addEventListener('resize', read);
		window.addEventListener('keydown', onKey, true);
		return () => {
			document.removeEventListener('selectionchange', read);
			document.removeEventListener('select', read, true);
			document.removeEventListener('keyup', read);
			document.removeEventListener('mouseup', later);
			document.removeEventListener('focusout', later);
			window.removeEventListener('resize', read);
			window.removeEventListener('keydown', onKey, true);
		};
	}, [read]);

	// Above the selection, or below it when there is no room; never outside the window.
	React.useLayoutEffect(() => {
		const el = bar.current;
		if (!el || !selected) return;
		const { rect, host } = selected;
		const width = el.offsetWidth;
		const height = el.offsetHeight;
		const above = rect.top - height - GAP;
		// Inside a transformed dialog, "fixed" counts from the dialog's corner, not the window's.
		let x = 0;
		let y = 0;
		if (host !== document.body && getComputedStyle(host).transform !== 'none') {
			const box = host.getBoundingClientRect();
			x = box.left + host.clientLeft;
			y = box.top + host.clientTop;
		}
		// It keeps to the dialog it is in, as far as it fits there.
		const edges = host === document.body ? { left: 0, right: window.innerWidth } : host.getBoundingClientRect();
		const left = Math.max(edges.left + GAP, Math.min(rect.left + rect.width / 2 - width / 2, edges.right - width - GAP));
		el.style.left = `${Math.max(GAP, Math.min(left, window.innerWidth - width - GAP)) - x}px`;
		el.style.top = `${(above >= GAP ? above : rect.bottom + GAP) - y}px`;
	}, [selected, address]);

	// Nothing is selected any more (sent, or typed over).
	if (!selected || selected.end > value.length) return null;

	const submit = () => {
		const href = linkTarget(address ?? '');
		if (href) apply('link', selected, href);
		else setInvalid(true);
	};

	return createPortal(
		<div
			ref={attach}
			role="toolbar"
			aria-label={t('settings.formatting')}
			className="pointer-events-auto fixed z-[60] flex max-w-[calc(100vw-16px)] items-center gap-0.5 rounded-[10px] border border-border bg-popover p-1 text-foreground shadow-lg"
			// The text keeps its selection while a button is pressed.
			onMouseDown={(e) => {
				e.stopPropagation();
				if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
			}}
			onPointerDown={(e) => e.stopPropagation()}
			onClick={(e) => e.stopPropagation()}
			onKeyDown={(e) => {
				if (e.key !== 'Escape') return;
				e.preventDefault();
				select(selected.start, selected.end);
			}}
		>
			{address === null ? (
				BUTTONS.map(([mark, Icon, name, key]) => {
					const on = hasMark(value, selected.start, selected.end, mark);
					const label = t(`chat.format_help.${name}`);
					return (
						<button
							key={mark}
							type="button"
							aria-label={label}
							aria-pressed={on}
							title={key ? `${label} (Ctrl+${key})` : label}
							onClick={() => press(mark, selected)}
							className={cn(
								'flex h-8 w-8 cursor-pointer items-center justify-center rounded-md outline-none transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring',
								on && 'bg-selected-popover text-link',
								mark === 'spoiler' && 'ms-1',
							)}
						>
							<Icon size={16} />
						</button>
					);
				})
			) : (
				<>
					<input
						autoFocus
						dir="ltr"
						inputMode="url"
						value={address}
						aria-label={t('chat.format_help.address')}
						aria-invalid={invalid}
						placeholder={t('chat.format_help.address')}
						onChange={(e) => {
							setAddress(e.target.value);
							setInvalid(false);
						}}
						onKeyDown={(e) => {
							e.stopPropagation();
							if (e.key === 'Enter') {
								e.preventDefault();
								submit();
							} else if (e.key === 'Escape') {
								e.preventDefault();
								select(selected.start, selected.end);
							}
						}}
						className={cn('h-8 w-60 min-w-0 rounded-md bg-transparent px-2 text-sm outline-none', invalid && 'text-destructive')}
					/>
					<button
						type="button"
						aria-label={t('common.save')}
						title={t('common.save')}
						onClick={submit}
						className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
					>
						<IconCheck size={16} />
					</button>
				</>
			)}
		</div>,
		selected.host,
	);
}
