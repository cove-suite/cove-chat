import '../strings/register';
import { useMemo, useState } from 'react';
import { IconChevronLeft, IconChevronRight, IconGlobe } from '@cove-suite/icons';
import { Button, Checkbox, ListRow, SearchField } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';

import { Avatar } from '@/components/Avatar';
import { ModalShell } from '@/components/modal-shell';
import { useAuthStore } from '@/store/store';
import type { Channel } from '@/types/api';
import { useContactDetails } from '../hooks/use-contact-details';
import { filterCandidates, pickerCandidates, type Candidate } from '../utils/candidates';
import { NO_FIELDS, type CardTarget, type ContactDetails, type FieldChoice } from '../utils/contact';
import { OwnCardFields } from './own-card-fields';

interface ContactPickerDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	channel: Channel;
	/** Sends one card; resolves to false when it could not be sent (the dialog stays open). */
	onSend: (target: CardTarget, own: boolean, details?: ContactDetails, chosen?: FieldChoice) => Promise<boolean>;
	/** Opens Settings so the person can save a phone number or email; the link is hidden without it. */
	onOpenSettings?: () => void;
}

/**
 * The "Share a contact" dialog: "My contact" at the top (it opens the sheet where the person ticks what their own
 * card shows), then a search over friends and the other members of the chat. Ticked people go out as one card each.
 */
export function ContactPickerDialog({ open, onOpenChange, channel, onSend, onOpenSettings }: ContactPickerDialogProps) {
	const { t } = useTranslation();
	const me = useAuthStore((s) => s.user);
	const relationships = useAuthStore((s) => s.relationships);
	const [step, setStep] = useState<'list' | 'self'>('list');
	const [query, setQuery] = useState('');
	const [picked, setPicked] = useState<Record<string, boolean>>({});
	const [choice, setChoice] = useState<FieldChoice>(NO_FIELDS);
	const [busy, setBusy] = useState(false);
	const details = useContactDetails(open);

	const all = useMemo(() => (me ? pickerCandidates(relationships, channel, me) : []), [relationships, channel, me]);
	const shown = useMemo(() => filterCandidates(all, query), [all, query]);
	if (!me) return null;

	const friends = shown.filter((c) => c.group === 'friends');
	const inChat = shown.filter((c) => c.group === 'chat');
	const chosenList = all.filter((c) => picked[c.id]);
	const groupName = channel.name || '';

	const close = (o: boolean) => {
		if (!o) {
			setStep('list');
			setQuery('');
			setPicked({});
			setChoice(NO_FIELDS);
		}
		onOpenChange(o);
	};

	const sendCards = async () => {
		setBusy(true);
		try {
			for (const c of chosenList) {
				if (!(await onSend({ id: c.id, username: c.username, domain: c.domain }, false))) return;
			}
			close(false);
		} finally {
			setBusy(false);
		}
	};

	const sendOwn = async () => {
		setBusy(true);
		try {
			if (await onSend({ id: me.id, username: me.username, domain: me.domain }, true, details.data, choice)) close(false);
		} finally {
			setBusy(false);
		}
	};

	const row = (c: Candidate) => (
		<ListRow
			key={c.id}
			leading={<Avatar userId={c.id} avatarId={c.avatarId} size={36} />}
			title={<span dir="auto">{c.username}</span>}
			subtitle={
				c.remote ? (
					<span className="inline-flex items-center gap-1" dir="ltr">
						<IconGlobe size={13} />
						{c.domain}
					</span>
				) : c.friend ? (
					t('contacts.friend')
				) : groupName ? (
					t('contacts.member_of', { chat: groupName })
				) : (
					t('contacts.member')
				)
			}
			trailing={<Checkbox checked={!!picked[c.id]} aria-label={t('contacts.select', { name: c.username })} tabIndex={-1} />}
			selected={!!picked[c.id]}
			onClick={() => setPicked((p) => ({ ...p, [c.id]: !p[c.id] }))}
		/>
	);

	if (step === 'self') {
		return (
			<ModalShell
				open={open}
				onOpenChange={close}
				title={t('contacts.self_title')}
				size="sm"
				footer={
					<>
						<Button variant="ghost" onClick={() => close(false)} disabled={busy}>
							{t('common.cancel')}
						</Button>
						<Button onClick={() => void sendOwn()} disabled={busy || details.isLoading}>
							{t('contacts.share_my')}
						</Button>
					</>
				}
			>
				<button type="button" className="mb-3 inline-flex cursor-pointer items-center gap-1 text-sm text-muted-foreground hover:text-foreground" onClick={() => setStep('list')}>
					<IconChevronLeft size={16} className="rtl:rotate-180" />
					{t('contacts.back')}
				</button>
				<OwnCardFields user={me} details={details.data} choice={choice} onChoice={setChoice} intro={t('contacts.self_intro')} onOpenSettings={onOpenSettings} />
			</ModalShell>
		);
	}

	return (
		<ModalShell
			open={open}
			onOpenChange={close}
			title={t('contacts.picker_title')}
			size="sm"
			footer={
				<>
					<Button variant="ghost" onClick={() => close(false)} disabled={busy}>
						{t('common.cancel')}
					</Button>
					<Button onClick={() => void sendCards()} disabled={busy || chosenList.length === 0}>
						{t('contacts.send_card')}
					</Button>
				</>
			}
		>
			<div className="space-y-3">
				<SearchField value={query} onValueChange={setQuery} placeholder={t('contacts.search_placeholder')} aria-label={t('contacts.search_placeholder')} clearLabel={t('common.clear')} />
				{!query.trim() && (
					<ListRow
						leading={<Avatar userId={me.id} avatarId={me.avatar_id} size={36} />}
						title={t('contacts.my_contact')}
						subtitle={t('contacts.my_contact_hint', { name: me.username })}
						trailing={<IconChevronRight size={16} className="text-muted-foreground rtl:rotate-180" />}
						onClick={() => setStep('self')}
					/>
				)}
				{friends.length > 0 && (
					<section>
						<h3 className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('contacts.friends')}</h3>
						{friends.map(row)}
					</section>
				)}
				{inChat.length > 0 && (
					<section>
						<h3 className="px-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t('contacts.in_chat')}</h3>
						{inChat.map(row)}
					</section>
				)}
				{shown.length === 0 && query.trim() && <p className="py-4 text-center text-sm text-muted-foreground">{t('contacts.none')}</p>}
			</div>
		</ModalShell>
	);
}

export default ContactPickerDialog;
