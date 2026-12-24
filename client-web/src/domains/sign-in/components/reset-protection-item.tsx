import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconKey } from '@cove-suite/icons';

import { ActionLine } from '@/components/profile-lines';
import { useAdminAccounts } from '@/domains/admin/api/use-admin';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { canResetProtection } from '@/domains/admin/lib/roles';
import { useAuthStore } from '@/store/store';
import { apiResetProtection } from '../api/sign-in.api';
import { useTwoFactorSupported } from '../hooks/use-two-factor-supported';

/** Profile action for admins: removes another person's two-step sign-in, for someone who lost their phone. */
export default function ResetProtectionItem({ userId, username }: { userId: string; username: string }) {
	const { t } = useTranslation();
	const viewer = useAuthStore((s) => s.user?.server_role);
	const supported = useTwoFactorSupported();
	const accounts = useAdminAccounts();
	const [open, setOpen] = useState(false);

	// Other people's roles are only in the team list; wait for it rather than guess.
	const role = accounts.data?.admins.find((a) => a.id === userId)?.role;
	if (!supported || !accounts.data || !canResetProtection(viewer, role)) return null;

	return (
		<>
			<ActionLine icon={<IconKey size={18} />} onClick={() => setOpen(true)} testId="reset-protection">
				{t('signin.reset_item')}
			</ActionLine>
			<StepUpDialog
				open={open}
				onOpenChange={setOpen}
				title={t('signin.reset_title', { username })}
				description={t('signin.reset_description')}
				confirmLabel={t('signin.reset_confirm')}
				destructive
				onSubmit={async ({ password }) => {
					await apiResetProtection(userId, password);
					toast.success(t('signin.reset_done', { username }));
				}}
			/>
		</>
	);
}
