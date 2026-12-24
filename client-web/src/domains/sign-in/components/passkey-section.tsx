import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconKey, IconPlus, IconTrash } from '@cove-suite/icons';
import { Button } from '@cove-suite/ui';

import { SettingsRow, SettingsSection } from '@/components/settings-group';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { apiRemovePasskey, type Passkey } from '../api/sign-in.api';
import { usePasskeys } from '../hooks/use-passkeys';
import AddPasskey from './add-passkey';
import { formatDay, formatUsed } from '../utils/days';

/** Hidden without the capability, and when there is nothing to show and nothing can be added here. */
export default function PasskeySection({ passkeys, onChanged }: { passkeys: Passkey[]; onChanged: () => void }) {
	const { t, i18n } = useTranslation();
	const { supported, available, appSignInUrl } = usePasskeys();
	const [adding, setAdding] = useState(false);
	const [removing, setRemoving] = useState<Passkey | null>(null);

	if (!supported || (!available && passkeys.length === 0)) return null;

	const detail = (p: Passkey) => {
		const added = formatDay(p.created_at, i18n.language) ?? '';
		const used = formatUsed(p.last_used_at, i18n.language);
		return used ? t('signin.passkey_meta', { added, used }) : t('signin.passkey_created', { added });
	};

	return (
		<>
			<SettingsSection label={t('signin.passkeys')}>
				{passkeys.map((p) => (
					<SettingsRow key={p.id} className="py-3">
						<IconKey size={18} className="shrink-0 text-muted-foreground" />
						<div className="min-w-0 flex-1">
							<p dir="auto" className="truncate text-start text-sm font-medium text-foreground">
								{p.name}
							</p>
							<p className="text-xs text-muted-foreground">{detail(p)}</p>
						</div>
						<Button variant="ghost" size="icon" aria-label={t('signin.remove_passkey_label', { name: p.name })} onClick={() => setRemoving(p)}>
							<IconTrash />
						</Button>
					</SettingsRow>
				))}
				{available && (
					<button
						type="button"
						onClick={() => setAdding(true)}
						className="flex min-h-[44px] w-full items-center gap-3 px-4 py-2 text-start text-sm font-medium text-link hover:bg-accent/30"
					>
						<IconPlus size={18} className="shrink-0" />
						{t('signin.add_passkey')}
					</button>
				)}
			</SettingsSection>

			<AddPasskey open={adding} onClose={() => setAdding(false)} onAdded={onChanged} appSignInUrl={appSignInUrl} />
			<StepUpDialog
				open={removing !== null}
				onOpenChange={(open) => !open && setRemoving(null)}
				title={t('signin.confirm_remove_title', { name: removing?.name })}
				description={t('signin.confirm_remove_description')}
				confirmLabel={t('signin.remove')}
				destructive
				onSubmit={async ({ password }) => {
					await apiRemovePasskey(removing!.id, password);
					toast.success(t('signin.passkey_removed_toast'));
					onChanged();
				}}
			/>
		</>
	);
}
