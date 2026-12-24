import { useTranslation } from 'react-i18next';
import { IconLoader } from '@cove-suite/icons';
import { Button } from '@cove-suite/ui';

import { SettingsRow } from '@/components/settings-group';
import { usePasswordChange } from '../hooks/use-password-change';
import { INLINE_INPUT } from './inline-input';

/** The change-password rows, for a settings group. */
export function PasswordForm({ onChanged }: { onChanged?: () => void }) {
	const { t } = useTranslation();
	const password = usePasswordChange();
	const submit = async () => {
		if (await password.submit()) onChanged?.();
	};

	return (
		<>
			<SettingsRow>
				<label htmlFor="account-old-password" className="shrink-0 text-sm font-medium text-foreground">
					{t('account.current_password')}
				</label>
				<input
					id="account-old-password"
					type="password"
					value={password.oldPassword}
					onChange={(e) => password.setOldPassword(e.target.value)}
					placeholder={t('account.enter_current_password')}
					className={INLINE_INPUT}
					autoComplete="current-password"
				/>
			</SettingsRow>
			<SettingsRow>
				<label htmlFor="account-new-password" className="shrink-0 text-sm font-medium text-foreground">
					{t('settings.new_password')}
				</label>
				<input
					id="account-new-password"
					type="password"
					value={password.newPassword}
					onChange={(e) => password.setNewPassword(e.target.value)}
					placeholder={t('account.enter_new_password')}
					className={INLINE_INPUT}
					aria-invalid={Boolean(password.error)}
					aria-describedby={password.error ? 'account-password-error' : undefined}
					autoComplete="new-password"
				/>
			</SettingsRow>
			{password.error && (
				<p id="account-password-error" role="alert" className="px-4 py-2 text-xs text-destructive">
					{password.error}
				</p>
			)}
			<SettingsRow className="justify-end">
				<Button
					onClick={() => void submit()}
					disabled={password.isUpdating || !password.newPassword || !password.oldPassword}
					className="h-9 px-4 text-xs font-bold"
				>
					{password.isUpdating ? <IconLoader size={16} className="animate-spin" /> : t('settings.update_password')}
				</Button>
			</SettingsRow>
		</>
	);
}
