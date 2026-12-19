import { useTranslation } from 'react-i18next';
import { IconCalendarClock, IconFileText, IconImage, IconMusic, IconPlus, IconPoll } from '@cove-suite/icons';

import { IconContact } from '@/components/icons/cove-extra-icons';


import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@cove-suite/ui';
import { cn } from '@/lib/utils';
import type { UploadMode } from '@/hooks/use-file-picker';



interface AttachMenuProps {
	compact: boolean;
	disabled?: boolean;
	onPick: (mode: UploadMode) => void;
	/** Opens the "Share a location" dialog; the entry is hidden when missing (a server or chat that cannot take locations). */
	onLocation?: () => void;
	/** Opens the "Share a contact" dialog; the entry is hidden when missing (a server or chat that cannot take contacts). */
	onContact?: () => void;
	/** Opens the "Create poll" dialog; the entry is hidden when missing (a chat that cannot take polls). */
	onPoll?: () => void;
	/** Opens "Schedule message" for the typed text; the entry is hidden when missing (a chat that cannot schedule). */
	onSchedule?: () => void;
	/** Nothing typed yet (or attachments are waiting): the entry shows but cannot be picked. */
	scheduleDisabled?: boolean;
}

/** "+" button with the photo/video, audio and document choices. */
export const AttachMenu = ({ compact, disabled, onPick, onLocation, onContact, onPoll, onSchedule, scheduleDisabled }: AttachMenuProps) => {
	const { t } = useTranslation();
	const itemClass = 'flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium';

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<button
					type="button"
					disabled={disabled}
					className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition hover:bg-hover hover:text-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
					title={t('composer.add_attachment')}
					aria-label={t('composer.add_attachment')}
				>
					<IconPlus
						className={cn(
							'rounded-full bg-muted-foreground/10 p-1 hover:bg-muted-foreground/20',
							compact ? 'h-5 w-5' : 'h-6 w-6',
						)}
					/>
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="start"
				side="top"
				sideOffset={8}
				className="w-44 rounded-xl border-border bg-popover p-1"
			>
				<DropdownMenuItem onClick={() => onPick('media')} className={itemClass}>
					<IconImage size={16} className="text-primary" />
					<span>{t('composer.photo_video')}</span>
				</DropdownMenuItem>
				<DropdownMenuItem onClick={() => onPick('audio')} className={itemClass}>
					<IconMusic size={16} className="text-primary" />
					<span>{t('composer.audio')}</span>
				</DropdownMenuItem>
				<DropdownMenuItem onClick={() => onPick('file')} className={itemClass}>
					<IconFileText size={16} className="text-primary" />
					<span>{t('composer.document')}</span>
				</DropdownMenuItem>
				{onLocation && (
					<DropdownMenuItem onClick={onLocation} className={itemClass}>
						<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-primary" aria-hidden>
							<path d="M12 21.2c-.4 0-6.6-6.4-6.6-11.3A6.6 6.6 0 0 1 12 3.3a6.6 6.6 0 0 1 6.7 6.6c0 4.9-6.3 11.3-6.7 11.3z" />
							<circle cx="12" cy="9.9" r="2.4" />
						</svg>
						<span>{t('location.attach')}</span>
					</DropdownMenuItem>
				)}
				{onContact && (
					<DropdownMenuItem onClick={onContact} className={itemClass}>
						<IconContact size={16} className="text-primary" />
						<span>{t('contacts.attach')}</span>
					</DropdownMenuItem>
				)}
				{onPoll && (
					<DropdownMenuItem onClick={onPoll} className={itemClass}>
						<IconPoll size={16} className="text-primary" />
						<span>{t('poll.create')}</span>
					</DropdownMenuItem>
				)}
				{onSchedule && (
					<DropdownMenuItem onClick={onSchedule} disabled={scheduleDisabled} className={itemClass}>
						<IconCalendarClock size={16} className="text-primary" />
						<span>{t('scheduled.schedule')}</span>
					</DropdownMenuItem>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
};
