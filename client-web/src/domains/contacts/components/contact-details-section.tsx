import '../strings/register';
import { useState } from 'react';
import { IconLoader } from '@cove-suite/icons';
import { Button } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { SettingsRow, SettingsSection } from '@/components/settings-group';
import { useContactDetails, useSaveContactDetails } from '../hooks/use-contact-details';
import { validEmail, validPhone } from '../utils/contact';

/** Borderless input that sits inside a settings row: the row is the only box. */
const INLINE_INPUT =
	'min-w-0 flex-1 bg-transparent py-2 text-end text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none';

/**
 * Settings > Account > "Contact details": the private phone number and email that can go on the person's own contact
 * card. They are shown to nobody else; they travel only when the person ticks them while sharing their own card.
 */
export function ContactDetailsSection() {
	const { t } = useTranslation();
	const q = useContactDetails();
	const save = useSaveContactDetails();
	// What the person typed; a field they have not touched shows what is saved.
	const [edit, setEdit] = useState<{ phone?: string; email?: string }>({});
	const [saving, setSaving] = useState(false);
	const saved = q.data;
	const phone = edit.phone ?? saved?.phone ?? '';
	const email = edit.email ?? saved?.email ?? '';
	const setPhone = (v: string) => setEdit((e) => ({ ...e, phone: v }));
	const setEmail = (v: string) => setEdit((e) => ({ ...e, email: v }));

	const phoneOk = validPhone(phone);
	const emailOk = validEmail(email);
	const dirty = !!saved && (phone.trim() !== saved.phone || email.trim() !== saved.email);

	const submit = async () => {
		if (!phoneOk || !emailOk || !dirty) return;
		setSaving(true);
		try {
			await save({ phone: phone.trim(), email: email.trim() });
			setEdit({});
			toast.success(t('contacts.saved'));
		} catch {
			toast.error(t('contacts.errors.save_failed'));
		} finally {
			setSaving(false);
		}
	};

	return (
		<SettingsSection label={t('contacts.settings_title')}>
			<SettingsRow>
				<label htmlFor="account-phone" className="shrink-0 text-sm font-medium text-foreground">
					{t('contacts.phone')}
				</label>
				<input
					id="account-phone"
					type="tel"
					dir="ltr"
					value={phone}
					onChange={(e) => setPhone(e.target.value)}
					onKeyDown={(e) => e.key === 'Enter' && void submit()}
					placeholder={t('contacts.phone_placeholder')}
					className={INLINE_INPUT}
					autoComplete="tel"
					disabled={!saved}
					aria-invalid={!phoneOk}
					aria-describedby={phoneOk ? undefined : 'account-phone-error'}
				/>
			</SettingsRow>
			{!phoneOk && (
				<p id="account-phone-error" role="alert" className="px-4 py-2 text-xs text-destructive">
					{t('contacts.errors.phone')}
				</p>
			)}
			<SettingsRow>
				<label htmlFor="account-email" className="shrink-0 text-sm font-medium text-foreground">
					{t('contacts.email')}
				</label>
				<input
					id="account-email"
					type="email"
					dir="ltr"
					value={email}
					onChange={(e) => setEmail(e.target.value)}
					onKeyDown={(e) => e.key === 'Enter' && void submit()}
					placeholder={t('contacts.email_placeholder')}
					className={INLINE_INPUT}
					autoComplete="email"
					disabled={!saved}
					aria-invalid={!emailOk}
					aria-describedby={emailOk ? undefined : 'account-email-error'}
				/>
			</SettingsRow>
			{!emailOk && (
				<p id="account-email-error" role="alert" className="px-4 py-2 text-xs text-destructive">
					{t('contacts.errors.email')}
				</p>
			)}
			<SettingsRow className="justify-between">
				<p className="min-w-0 flex-1 text-xs leading-relaxed text-muted-foreground">{q.isError ? t('contacts.load_failed') : t('contacts.settings_hint')}</p>
				<Button onClick={() => void submit()} disabled={!dirty || !phoneOk || !emailOk || saving} className="h-9 shrink-0 px-4 text-xs font-bold">
					{saving ? <IconLoader size={16} className="animate-spin" /> : t('contacts.save')}
				</Button>
			</SettingsRow>
		</SettingsSection>
	);
}

export default ContactDetailsSection;
