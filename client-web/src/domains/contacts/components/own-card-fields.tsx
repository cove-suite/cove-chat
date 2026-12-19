import { IconAtSign, IconLock, IconPhone } from '@cove-suite/icons';
import { Checkbox } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { IconContact } from '@/components/icons/cove-extra-icons';
import { offeredFields, type ContactDetails, type FieldChoice } from '../utils/contact';

interface OwnCardFieldsProps {
	user: { id: string; username: string; domain: string; avatar_id?: string };
	/** The saved phone and email; undefined while they load. */
	details: ContactDetails | undefined;
	choice: FieldChoice;
	onChoice: (next: FieldChoice) => void;
	/** The line above the card, for example "The card goes into this chat." */
	intro?: string;
	/** Called by the "Add your phone or email in Settings" link; the link is hidden without it. */
	onOpenSettings?: () => void;
	/** Shown under the boxes; defaults to the standard privacy line. */
	note?: string;
}

/**
 * The part of the "share my contact" sheet that is the same wherever it appears (the contact picker and a bot's
 * request): a preview of the card, one checkbox per saved field (off by default; a field that is not saved is not
 * listed) and a short privacy line. The account name is always on the card.
 */
export function OwnCardFields({ user, details, choice, onChoice, intro, onOpenSettings, note }: OwnCardFieldsProps) {
	const { t } = useTranslation();
	const fields = offeredFields(details);
	const missing = details !== undefined && fields.length < 2;
	const rows: { key: 'phone' | 'email'; icon: typeof IconPhone; label: string; value: string }[] = [];
	if (details?.phone) rows.push({ key: 'phone', icon: IconPhone, label: t('contacts.phone'), value: details.phone });
	if (details?.email) rows.push({ key: 'email', icon: IconAtSign, label: t('contacts.email'), value: details.email });

	return (
		<div className="space-y-4" data-testid="own-card-fields">
			{intro && <p className="text-sm text-muted-foreground">{intro}</p>}
			<div className="flex items-center gap-3 rounded-xl border border-border/60 px-4 py-3">
				<Avatar userId={user.id} avatarId={user.avatar_id} size={44} />
				<div className="min-w-0 flex-1">
					<p className="truncate text-[15px] font-semibold leading-5" dir="auto">
						{user.username}
					</p>
					<p className="truncate text-[13px] leading-5 text-muted-foreground" dir="ltr">
						{user.domain}
					</p>
				</div>
				<IconContact size={18} className="shrink-0 text-muted-foreground" />
			</div>
			{rows.length > 0 && (
				<div className="space-y-1">
					<p className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('contacts.also_include')}</p>
					{rows.map(({ key, icon: Icon, label, value }) => (
						<label key={key} className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-2 hover:bg-accent/40">
							<Checkbox checked={choice[key]} onCheckedChange={(v) => onChoice({ ...choice, [key]: v === true })} aria-label={label} />
							<Icon size={18} className="shrink-0 text-muted-foreground" />
							<span className="min-w-0 flex-1">
								<span className="block text-sm font-medium leading-5">{label}</span>
								<span className="block truncate text-[13px] leading-5 text-muted-foreground" dir="ltr">
									{value}
								</span>
							</span>
						</label>
					))}
				</div>
			)}
			<p className="flex items-start gap-2 text-[13px] leading-5 text-muted-foreground">
				<IconLock size={14} className="mt-[3px] shrink-0" />
				<span>{note ?? t('contacts.self_note')}</span>
			</p>
			{missing && onOpenSettings && (
				<button type="button" className="cursor-pointer text-[13px] font-medium text-link hover:underline" onClick={onOpenSettings}>
					{t('contacts.add_details')}
				</button>
			)}
		</div>
	);
}

