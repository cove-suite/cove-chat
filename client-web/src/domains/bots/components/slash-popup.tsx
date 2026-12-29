import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { cn } from '@/lib/utils';
import type { ChannelCommand } from '../types/bots.types';
import { commandLang, labelDescription, labelName } from '../utils/command-labels';
import { usageLine } from '../utils/slash-command';

interface SlashPopupProps {
	items: ChannelCommand[];
	selectedIndex: number;
	/** Bot pictures by user id. */
	avatars?: Record<string, string>;
	onHover: (index: number) => void;
	onPick: (command: ChannelCommand) => void;
	/** A press, focus or Escape anywhere but the list, the Menu button and the text. */
	onDismiss: () => void;
}

const INSIDE = '[data-slash-popup], [data-testid="command-menu"], [data-chat-input]';

/** The command list attached to the top of the message box: opened by a bot's Menu button or by typing `/name`. */
export function SlashPopup({ items, selectedIndex, avatars, onHover, onPick, onDismiss }: SlashPopupProps) {
	const { t, i18n } = useTranslation();
	const lang = commandLang(i18n?.language);
	const selected = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		// Not returned: newer browsers answer with a promise, which React would take for a cleanup.
		void selected.current?.scrollIntoView?.({ block: 'nearest' });
	}, [selectedIndex]);
	const dismiss = useRef(onDismiss);
	useEffect(() => {
		dismiss.current = onDismiss;
	});
	useEffect(() => {
		// Otherwise the list would stay on top of whatever opens next (settings, search, a menu).
		const away = (e: Event) => {
			if (!(e.target instanceof Element && e.target.closest(INSIDE))) dismiss.current();
		};
		const escape = (e: KeyboardEvent) => {
			if (e.key === 'Escape') dismiss.current();
		};
		document.addEventListener('pointerdown', away, true);
		document.addEventListener('focusin', away, true);
		document.addEventListener('keydown', escape);
		return () => {
			document.removeEventListener('pointerdown', away, true);
			document.removeEventListener('focusin', away, true);
			document.removeEventListener('keydown', escape);
		};
	}, []);
	// The bot is only named when the commands of more than one are listed.
	const manyBots = items.some((c) => c.bot_id !== items[0].bot_id);

	return (
		<div
			data-slash-popup
			// Keep focus (and the caret) in the textarea while pressing a suggestion.
			onMouseDown={(e) => e.preventDefault()}
			role="listbox"
			aria-label={t('bots.composer.commands')}
			className="absolute inset-x-0 bottom-[calc(100%+1px)] z-[100] max-h-[248px] overflow-y-auto overscroll-contain border-t border-bar-edge bg-bar-raised p-1.5 animate-in fade-in slide-in-from-bottom-2 duration-150 motion-reduce:animate-none"
		>
			{items.map((c, i) => {
				const usage = usageLine(c, lang);
				const description = labelDescription(c, lang);
				return (
					<button
						key={`${c.bot_id}:${c.name}`}
						ref={i === selectedIndex ? selected : undefined}
						type="button"
						role="option"
						aria-selected={i === selectedIndex}
						onClick={() => onPick(c)}
						onMouseEnter={() => onHover(i)}
						// The full text for a description that does not fit.
						title={`${usage}\n${c.bot_username} · ${description}`}
						className={cn('flex h-10 w-full min-w-0 items-center gap-3 rounded-md px-2.5 text-start text-sm text-foreground', i === selectedIndex && 'bg-bar-raised-hover')}
					>
						<Avatar userId={c.bot_id} avatarId={avatars?.[c.bot_id]} size={24} className="shrink-0" />
						<span dir={labelName(c, lang) === c.name ? 'ltr' : 'auto'} className="max-w-[60%] shrink-0 truncate font-semibold">
							{usage}
						</span>
						<span dir="auto" data-testid="slash-description" className="min-w-0 truncate text-muted-foreground">
							{manyBots ? `${c.bot_username} · ${description}` : description}
						</span>
					</button>
				);
			})}
		</div>
	);
}
