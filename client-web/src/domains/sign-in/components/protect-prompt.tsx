import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@cove-suite/ui';

import { ModalShell } from '@/components/modal-shell';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { useAuthStore } from '@/store/store';
import { useChannelStore } from '@/store/channels.slice';
import { connectWS, disconnectWS } from '@/store/ws.manager';
import { apiGetSecurity, apiTwoFactorSetup, securityKey } from '../api/sign-in.api';
import { usePasskeys } from '../hooks/use-passkeys';
import { useTwoFactorSupported } from '../hooks/use-two-factor-supported';
import { useProtectionStore } from '../store/protection.store';
import { formatDay } from '../utils/days';
import AddPasskey from './add-passkey';

const SetupDialog = lazy(() => import('./setup-dialog'));
const RecoveryCodesDialog = lazy(() => import('./recovery-codes-dialog'));

const DAY = 86_400_000;
/** While the person is in their browser adding a passkey, look this often. */
const BROWSER_POLL_MS = 5_000;

/** The time, refreshed when it passes one of the moments that change what is shown. */
function useNowPast(moments: number[]): number {
	const [now, setNow] = useState(() => Date.now());
	const next = moments.filter((m) => m > now).sort((a, b) => a - b)[0];
	useEffect(() => {
		if (next === undefined) return;
		// setTimeout holds at most about 24 days.
		const timer = setTimeout(() => setNow(Date.now()), Math.min(next - Date.now(), 2_000_000_000));
		return () => clearTimeout(timer);
	}, [next, now]);
	return now;
}

/** "Protect your account", while the server's sign-in rules ask for it. Works over HTTP alone. */
export default function ProtectPrompt() {
	const { t, i18n } = useTranslation();
	const qc = useQueryClient();
	const supported = useTwoFactorSupported();
	const passkeys = usePasskeys();
	const { refusedAt, blocked, later } = useProtectionStore();
	const logout = useAuthStore((s) => s.logout);
	const [browser, setBrowser] = useState(false);
	const [sub, setSub] = useState<'passkey' | 'password' | null>(null);
	const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
	const [codes, setCodes] = useState<string[] | null>(null);

	const security = useQuery({
		queryKey: securityKey,
		queryFn: apiGetSecurity,
		enabled: supported || refusedAt !== null,
		refetchInterval: (query) => (browser && query.state.data?.protection?.required !== false ? BROWSER_POLL_MS : false),
		refetchOnWindowFocus: (query) => (refusedAt !== null || query.state.data?.protection?.required ? 'always' : false),
	});
	const protection = security.data?.protection;
	const due = protection?.due_at ? Date.parse(protection.due_at) : NaN;
	const now = useNowPast(Number.isNaN(due) ? [] : [due - DAY, due]);
	const required = protection?.required === true;
	const overdue = required && due <= now;
	const mustBlock = refusedAt !== null || overdue;
	const canLater = !mustBlock && !(due - now < DAY);
	const { refetch, dataUpdatedAt } = security;

	useEffect(() => {
		if (refusedAt !== null) void refetch();
	}, [refusedAt, refetch]);

	// An answer newer than the refusal that asks for nothing means the account is protected now.
	useEffect(() => {
		if (protection && !protection.required && refusedAt !== null && dataUpdatedAt >= refusedAt) {
			useProtectionStore.setState({ refusedAt: null });
		}
	}, [protection, refusedAt, dataUpdatedAt]);

	const wasBlocked = useRef(false);
	useEffect(() => {
		useProtectionStore.setState({ blocked: mustBlock });
		if (mustBlock) {
			// The server refuses the socket too; stop it retrying.
			disconnectWS();
		} else if (wasBlocked.current) {
			const auth = useAuthStore.getState();
			if (auth.user) {
				connectWS(auth.user.token);
				void useChannelStore.getState().refreshChannels();
				void auth.fetchRelationships();
				void auth.fetchIncomingRequests();
				void qc.invalidateQueries();
			}
		}
		wasBlocked.current = mustBlock;
	}, [mustBlock, qc]);

	const refresh = () => void qc.invalidateQueries({ queryKey: securityKey });
	const busy = sub !== null || setup !== null || codes !== null;
	const open = (blocked || mustBlock || (required && !later)) && !busy;
	const date = formatDay(protection?.due_at, i18n.language);
	const variant = `${mustBlock || !date ? 'protect_now' : 'protect_by'}${passkeys.supported ? '' : '_two_step'}`;
	const dismiss = () => {
		if (canLater) useProtectionStore.setState({ later: true });
	};

	return (
		<>
			<ModalShell
				open={open}
				onOpenChange={(next) => !next && dismiss()}
				title={t('signin.protect_title')}
				description={t(`signin.${variant}`, { date })}
				size="md"
				hideClose={!canLater}
				footer={
					<>
						<div className="flex flex-col gap-2 sm:me-auto sm:flex-row">
							{passkeys.available && <Button onClick={() => setSub('passkey')}>{t('signin.add_passkey')}</Button>}
							<Button variant={passkeys.available ? 'outline' : 'default'} onClick={() => setSub('password')}>
								{t('signin.use_app_button')}
							</Button>
						</div>
						{canLater ? (
							<Button variant="ghost" className="order-first sm:order-none" onClick={dismiss}>
								{t('signin.later')}
							</Button>
						) : (
							mustBlock && (
								<Button variant="ghost" className="order-first sm:order-none" onClick={() => void logout()}>
									{t('signin.sign_out')}
								</Button>
							)
						)}
					</>
				}
			>
				{security.isError && (
					<div className="flex flex-col items-start gap-2">
						<p role="alert" className="text-sm text-destructive">
							{t('signin.load_failed')}
						</p>
						<Button variant="outline" size="sm" onClick={() => void refetch()}>
							{t('signin.retry')}
						</Button>
					</div>
				)}
			</ModalShell>

			<AddPasskey
				open={sub === 'passkey'}
				onClose={() => setSub(null)}
				onAdded={refresh}
				appSignInUrl={passkeys.appSignInUrl}
				onOpenedBrowser={() => setBrowser(true)}
			/>
			<StepUpDialog
				open={sub === 'password'}
				onOpenChange={(next) => !next && setSub(null)}
				title={t('signin.confirm_setup_title')}
				description={t('signin.confirm_setup_description')}
				confirmLabel={t('common.confirm')}
				onSubmit={async ({ password }) => setSetup(await apiTwoFactorSetup(password))}
			/>
			<Suspense fallback={null}>
				{setup && (
					<SetupDialog
						secret={setup.secret}
						uri={setup.uri}
						onClose={() => setSetup(null)}
						onEnabled={(recovery) => {
							setSetup(null);
							setCodes(recovery);
						}}
					/>
				)}
				{codes && (
					<RecoveryCodesDialog
						codes={codes}
						onDone={() => {
							setCodes(null);
							refresh();
						}}
					/>
				)}
			</Suspense>
		</>
	);
}
