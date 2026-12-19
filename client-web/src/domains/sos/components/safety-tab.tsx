import '../strings/register';
import { useState } from 'react';
import { IconCheck, IconClock, IconLoader, IconPhone, IconTrash, IconUserPlus } from '@cove-suite/icons';
import { Button, Input, Switch, Textarea } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Avatar } from '@/components/Avatar';
import { SettingsRow, SettingsSection } from '@/components/settings-group';
import { IconLifeBuoy } from '@/components/icons/cove-extra-icons';
import { useContactDetails } from '@/domains/contacts/hooks/use-contact-details';
import { useActiveSos } from '../store/active-sos';
import { openSosDialog } from '../store/sos-ui';
import { useSafetyActions, useSafetyContacts, useSafetyRequests, useSafetySettings } from '../hooks/use-safety';
import { MAX_CONTACTS, MAX_NOTE, MAX_NUMBER, readSavedNote, saveNote, type SafetyContact } from '../utils/sos-core';
import { AddContactDialog } from './add-contact-dialog';

const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/**
 * Settings > Safety. It says first what SOS does and what it does not (it never calls emergency services), then lists
 * my emergency contacts with "Waiting" or "Agreed", the requests other people sent me, the note and local emergency
 * number, whether my saved phone goes along, and the Send SOS button.
 */
export function SafetyTab() {
	const { t } = useTranslation();
	const contacts = useSafetyContacts();
	const requests = useSafetyRequests();
	const settings = useSafetySettings();
	const details = useContactDetails();
	const active = useActiveSos((s) => !!s.sos);
	const { remove, accept, decline, stop, saveSettings } = useSafetyActions();
	const [adding, setAdding] = useState(false);
	const [note, setNote] = useState(() => readSavedNote());
	// The typed number; null until the person types, so the saved one shows (and follows a change from another device).
	const [numberDraft, setNumberDraft] = useState<string | null>(null);
	const loaded = settings.data;
	const number = numberDraft ?? loaded?.emergency_number ?? '';

	const list = contacts.data ?? [];
	const asked = requests.data ?? [];
	const full = list.length >= MAX_CONTACTS;
	const hasPhone = !!details.data?.phone?.trim();
	const numberDirty = !!loaded && numberDraft !== null && numberDraft.trim() !== loaded.emergency_number;

	const run = async (p: Promise<unknown>, done?: string) => {
		try {
			await p;
			if (done) toast.success(done);
		} catch (e) {
			toast.error(errText(e, t('sos.settings.failed')));
		}
	};

	const status = (c: SafetyContact) =>
		c.status === 'accepted' ? (
			<span className="inline-flex items-center gap-1 text-[13px] font-medium text-success">
				<IconCheck size={14} />
				{t('sos.settings.agreed')}
			</span>
		) : (
			<span className="inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground">
				<IconClock size={14} />
				{t('sos.settings.waiting_for', { name: c.username })}
			</span>
		);

	return (
		<div className="mx-auto max-w-2xl space-y-8" data-testid="safety-tab">
			<header className="space-y-2">
				<h2 className="text-2xl font-bold text-foreground">{t('sos.settings.title')}</h2>
				<p className="text-sm text-muted-foreground">{t('sos.settings.intro')}</p>
				<div className="grid gap-3 pt-1 sm:grid-cols-2">
					<div className="rounded-xl bg-card p-4">
						<h3 className="mb-1.5 text-sm font-bold text-foreground">{t('sos.settings.does_title')}</h3>
						<ul className="list-disc space-y-1 ps-4 text-[13px] text-muted-foreground">
							<li>{t('sos.settings.does_1')}</li>
							<li>{t('sos.settings.does_2')}</li>
							<li>{t('sos.settings.does_3')}</li>
						</ul>
					</div>
					<div className="rounded-xl bg-card p-4">
						<h3 className="mb-1.5 text-sm font-bold text-foreground">{t('sos.settings.doesnt_title')}</h3>
						<ul className="list-disc space-y-1 ps-4 text-[13px] text-muted-foreground">
							<li className="font-semibold text-foreground">{t('sos.settings.doesnt_1')}</li>
							<li>{t('sos.settings.doesnt_2')}</li>
						</ul>
					</div>
				</div>
			</header>

			<section className="space-y-2">
				<div className="flex items-end justify-between gap-3">
					<div className="min-w-0">
						<h3 className="text-base font-bold text-foreground">{t('sos.settings.contacts')}</h3>
						<p className="text-xs text-muted-foreground">{t('sos.settings.contacts_hint', { max: MAX_CONTACTS })}</p>
					</div>
					<Button variant="outline" size="sm" disabled={full} onClick={() => setAdding(true)}>
						<IconUserPlus size={15} />
						{t('sos.settings.add')}
					</Button>
				</div>
				<div className="divide-y divide-border/60 overflow-hidden rounded-xl bg-card" data-testid="sos-contacts">
					{contacts.isLoading && (
						<div className="flex justify-center p-4">
							<IconLoader className="animate-spin text-muted-foreground" />
						</div>
					)}
					{!contacts.isLoading && list.length === 0 && <p className="px-4 py-4 text-sm text-muted-foreground">{t('sos.settings.none')}</p>}
					{list.map((c) => (
						<div key={c.user_id} className="flex min-h-[56px] items-center gap-3 px-4 py-2" data-testid="sos-contact" data-status={c.status}>
							<Avatar userId={c.user_id} avatarId={c.avatar_id} size={32} />
							<span className="min-w-0 flex-1 truncate text-sm font-semibold" dir="auto">
								{c.username}
							</span>
							{status(c)}
							<Button variant="ghost" size="icon" aria-label={t('sos.settings.remove', { name: c.username })} onClick={() => void run(remove.mutateAsync(c.user_id))}>
								<IconTrash size={16} />
							</Button>
						</div>
					))}
				</div>
			</section>

			{asked.length > 0 && (
				<section className="space-y-2" data-testid="sos-requests">
					<div>
						<h3 className="text-base font-bold text-foreground">{t('sos.settings.requests')}</h3>
						<p className="text-xs text-muted-foreground">{t('sos.settings.requests_hint')}</p>
					</div>
					<div className="divide-y divide-border/60 overflow-hidden rounded-xl bg-card">
						{asked.map((r) => (
							<div key={r.user_id} className="flex min-h-[56px] flex-wrap items-center gap-3 px-4 py-2" data-testid="sos-request-row" data-status={r.status}>
								<Avatar userId={r.user_id} avatarId={r.avatar_id} size={32} />
								<span className="min-w-0 flex-1 truncate text-sm font-semibold" dir="auto">
									{r.username}
								</span>
								{r.status === 'waiting' ? (
									<div className="flex gap-2">
										<Button variant="outline" size="sm" onClick={() => void run(decline.mutateAsync(r.user_id))}>
											{t('sos.request.decline')}
										</Button>
										<Button size="sm" onClick={() => void run(accept.mutateAsync(r.user_id))}>
											{t('sos.request.accept')}
										</Button>
									</div>
								) : (
									<>
										<span className="inline-flex items-center gap-1 text-[13px] text-muted-foreground">
											<IconCheck size={14} />
											{t('sos.settings.you_agreed')}
										</span>
										<Button variant="ghost" size="sm" onClick={() => void run(stop.mutateAsync(r.user_id))}>
											{t('sos.settings.stop')}
										</Button>
									</>
								)}
							</div>
						))}
					</div>
				</section>
			)}

			<div className="grid gap-4 sm:grid-cols-2">
				<div className="space-y-1.5">
					<label htmlFor="sos-default-note" className="text-sm font-bold text-foreground">
						{t('sos.settings.note')}
					</label>
					<Textarea
						id="sos-default-note"
						rows={3}
						maxLength={MAX_NOTE}
						dir="auto"
						value={note}
						placeholder={t('sos.send.note_placeholder')}
						onChange={(e) => setNote(e.target.value)}
						onBlur={() => saveNote(note)}
					/>
					<p className="text-xs text-muted-foreground">{t('sos.settings.note_hint')}</p>
				</div>
				<div className="space-y-1.5">
					<label htmlFor="sos-number" className="text-sm font-bold text-foreground">
						{t('sos.settings.number')}
					</label>
					<div className="relative">
						<IconPhone size={16} className="pointer-events-none absolute inset-y-0 start-3 my-auto text-muted-foreground" />
						<Input
							id="sos-number"
							className="ps-9"
							dir="ltr"
							inputMode="tel"
							maxLength={MAX_NUMBER}
							value={number}
							placeholder="112"
							onChange={(e) => setNumberDraft(e.target.value)}
						/>
					</div>
					<p className="text-xs text-muted-foreground">{t('sos.settings.number_hint')}</p>
					{numberDirty && (
						<Button
							size="sm"
							disabled={saveSettings.isPending}
							onClick={() =>
								void run(
									saveSettings.mutateAsync({ emergency_number: number.trim(), share_phone: !!loaded?.share_phone }).then(() => setNumberDraft(null)),
									t('sos.settings.saved'),
								)
							}
						>
							{t('common.save')}
						</Button>
					)}
				</div>
			</div>

			<SettingsSection label={t('sos.settings.shares')}>
				<SettingsRow>
					<div className="min-w-0 flex-1">
						<p className="text-sm font-medium">{t('sos.settings.share_location')}</p>
						<p className="text-xs text-muted-foreground">{t('sos.settings.share_location_hint')}</p>
					</div>
				</SettingsRow>
				<SettingsRow>
					<div className="min-w-0 flex-1">
						<p className="text-sm font-medium">{t('sos.settings.share_phone')}</p>
						<p className="text-xs text-muted-foreground">{hasPhone ? t('sos.settings.share_phone_hint') : t('sos.settings.share_phone_none')}</p>
					</div>
					<Switch
						checked={!!loaded?.share_phone}
						disabled={!loaded || saveSettings.isPending}
						aria-label={t('sos.settings.share_phone')}
						onCheckedChange={(v) => void run(saveSettings.mutateAsync({ emergency_number: loaded?.emergency_number ?? '', share_phone: v }))}
					/>
				</SettingsRow>
			</SettingsSection>

			<div className="space-y-2">
				<Button variant="destructive" size="lg" className="gap-2 font-bold" disabled={active} onClick={openSosDialog} data-testid="sos-send-button">
					<IconLifeBuoy size={18} />
					{active ? t('sos.settings.is_on') : t('sos.settings.send')}
				</Button>
				<p className="text-xs text-muted-foreground">{t('sos.settings.send_hint')}</p>
			</div>

			<AddContactDialog open={adding} onOpenChange={setAdding} />
		</div>
	);
}

export default SafetyTab;
