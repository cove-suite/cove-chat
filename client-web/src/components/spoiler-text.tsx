import * as React from 'react';
import { useTranslation } from 'react-i18next';

import { useChannelStore } from '@/store/store';
import { useWhisperStore } from '@/store/whisperStore';
import type { RenderProps } from './markdown-text';

/** A tap on one hidden part uncovers all of the message's parts from the same point. */
interface Reveal {
	x: number;
	y: number;
	/** From the keyboard: the element keeps focus while it uncovers. */
	key: boolean;
	/** The dust has gone: plain text from here on. */
	done: boolean;
}

const REVEAL_MS = 1000;
const revealed = new Map<string, Reveal>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
	listeners.add(l);
	return () => void listeners.delete(l);
};

/** Covers everything again; runs when the chat is left. */
function coverAll(): void {
	revealed.clear();
	emit();
}

useChannelStore.subscribe((s, prev) => {
	if (s.activeChannel?.id !== prev.activeChannel?.id) coverAll();
});
useWhisperStore.subscribe((s, prev) => {
	if (s.activeSession?.peerId !== prev.activeSession?.peerId) coverAll();
});

function uncover(id: string, x: number, y: number, key: boolean): void {
	const hit = { x, y, key, done: false };
	revealed.set(id, hit);
	emit();
	setTimeout(() => {
		if (revealed.get(id) !== hit) return;
		revealed.set(id, { ...hit, done: true });
		emit();
	}, REVEAL_MS);
}

/** The words that the dust covers: each is its own element, never split inside, with the spaces left outside. */
function coveredProps(base: RenderProps): RenderProps {
	const word = (el: React.ReactNode, key: React.Key) => (
		<span key={key} data-w="">
			{el}
		</span>
	);
	return {
		id: base.id,
		renderPlain: (value, key) => (
			<React.Fragment key={key}>
				{value.split(/([ \t\n]+)/).map((part, i) => (i % 2 || !part ? part : word(base.renderPlain ? base.renderPlain(part, i) : part, i)))}
			</React.Fragment>
		),
		renderMention: (value, key) => word(base.renderMention ? base.renderMention(value, key) : <span className="font-medium text-link">{value}</span>, key),
		atom: (el) => word(el, el.key ?? 0),
	};
}

/** The cover itself: swap the effect here. */
const loadCover = () => import('@/lib/spoiler-dust');

interface SpoilerTextProps {
	base: RenderProps;
	render: (props: RenderProps) => React.ReactNode;
}

/**
 * Hidden text. While covered it is one button: the content cannot be selected, its links do not open and screen
 * readers do not hear it.
 */
export default function SpoilerText({ base, render }: SpoilerTextProps) {
	const { t } = useTranslation();
	const { id } = base;
	const hit = React.useSyncExternalStore(subscribe, () => revealed.get(id));
	const covered = !hit?.done;
	const locked = !hit;
	const root = React.useRef<HTMLSpanElement>(null);
	const cover = React.useRef<{ reveal(x: number, y: number): void; stop(): void } | null>(null);

	React.useLayoutEffect(() => {
		if (!covered) return;
		let gone = false;
		void loadCover().then(
			({ coverSpoiler }) => {
				if (gone || !root.current) return;
				cover.current = coverSpoiler(root.current);
				const now = revealed.get(id);
				if (now) cover.current.reveal(now.x, now.y);
			},
			() => {
				// The words stay invisible until tapped.
			},
		);
		return () => {
			gone = true;
			cover.current?.stop();
			cover.current = null;
		};
	}, [covered, id]);

	React.useEffect(() => {
		if (hit && !hit.done) cover.current?.reveal(hit.x, hit.y);
	}, [hit]);

	const tap = (e: React.SyntheticEvent<HTMLSpanElement>, x: number, y: number, key: boolean) => {
		// While messages are being selected a click belongs to the row.
		if (e.currentTarget.closest('[data-selecting]')) return;
		e.preventDefault();
		e.stopPropagation();
		uncover(id, x, y, key);
	};

	return (
		<span
			ref={root}
			data-spoiler={covered ? 'covered' : 'open'}
			className={
				covered
					? 'cursor-pointer rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-current [&_[data-w]]:opacity-0'
					: 'rounded-[3px] bg-[color-mix(in_srgb,currentColor_10%,transparent)] box-decoration-clone'
			}
			tabIndex={locked ? 0 : hit.key && !hit.done ? -1 : undefined}
			{...(locked
				? {
						role: 'button',
						'aria-label': t('chat.hidden_text'),
						onClick: (e: React.MouseEvent<HTMLSpanElement>) => tap(e, e.clientX, e.clientY, false),
						onKeyDown: (e: React.KeyboardEvent<HTMLSpanElement>) => {
							if (e.key !== 'Enter' && e.key !== ' ') return;
							const r = e.currentTarget.getBoundingClientRect();
							tap(e, r.left + r.width / 2, r.top + r.height / 2, true);
						},
					}
				: {})}
		>
			<span
				inert={locked}
				aria-hidden={locked || undefined}
				className={covered ? 'pointer-events-none select-none [&_*]:!select-none [&_a]:no-underline [&_del]:no-underline [&_u]:no-underline' : undefined}
			>
				{render(covered ? coveredProps(base) : base)}
			</span>
		</span>
	);
}
