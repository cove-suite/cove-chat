import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconAtSign, IconBell, IconClock, IconMoreVertical } from '@cove-suite/icons';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
	FormField,
	IconButton,
	Input,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	Switch,
} from '@cove-suite/ui';

import { SettingsRow, SettingsSection } from '@/components/settings-group';
import { StepUpDialog } from '@/domains/admin/components/step-up-dialog';
import { CodeInput } from '@/domains/sign-in/components/code-input';
import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { animate } from '@/lib/motion/animate';
import {
	apiConfirmMyEmail,
	apiDeleteMyEmail,
	apiGetMyEmail,
	apiSetMyEmail,
	apiUpdateMyEmail,
	myEmailKey,
	type MyEmail,
} from '../api/email.api';
import '../strings/register';

const WAITS = [15, 60, 240, 1440];
const RESEND_SECONDS = 60;

/** Settings, Notifications: emails about missed messages. Nothing on servers that send none. */
export function EmailAlertsSection() {
	const { supports } = useServerCapabilities();
	return supports('email_alerts') ? <EmailAlerts /> : null;
}

function EmailAlerts() {
	const { t, i18n } = useTranslation();
	const client = useQueryClient();
	const { data, isError } = useQuery({ queryKey: myEmailKey, queryFn: apiGetMyEmail, refetchOnMount: 'always' });
	const [adding, setAdding] = useState(false);
	const [address, setAddress] = useState('');
	const [resendAt, setResendAt] = useState(0);

	const store = (next: MyEmail) => client.setQueryData(myEmailKey, next);
	const failed = (err: unknown) => toast.error(t((err as Error).message, { defaultValue: t('email.errors.internal') }));
	const change = (changes: Parameters<typeof apiUpdateMyEmail>[0]) => apiUpdateMyEmail(changes).then(store, failed);
	const ask = (current: string) => {
		setAddress(current);
		setAdding(true);
	};
	const remove = () =>
		apiDeleteMyEmail().then(() => {
			void client.invalidateQueries({ queryKey: myEmailKey });
			toast.success(t('email.removed'));
		}, failed);

	if (!data) {
		return isError ? (
			<p role="alert" className="text-sm text-destructive">
				{t('email.load_failed')}
			</p>
		) : null;
	}

	const { confirmed, problem } = data;

	return (
		<div className="space-y-3">
			<SettingsSection label={t('email.section')}>
				<SettingsRow className="py-3">
					<IconAtSign size={18} className="shrink-0 text-muted-foreground" />
					<div className="min-w-0 flex-1">
						<p className="text-sm font-medium text-foreground">{t('email.me')}</p>
						{data.address && (
							<p dir="ltr" className="truncate text-start text-xs text-muted-foreground rtl:text-end">
								{data.address}
							</p>
						)}
						{problem === 'refused' && (
							<p role="alert" className="text-xs text-destructive">
								{t('email.refused_note')}
							</p>
						)}
					</div>
					<Switch
						checked={confirmed && data.enabled}
						disabled={Boolean(data.address) && !confirmed}
						onCheckedChange={(on) => (data.address ? void change({ enabled: on }) : ask(''))}
						aria-label={t('email.me')}
					/>
					{data.address && (
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<IconButton label={t('email.options')}>
									<IconMoreVertical size={18} />
								</IconButton>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end">
								<DropdownMenuItem onSelect={() => ask(data.address)}>{t('email.change')}</DropdownMenuItem>
								<DropdownMenuItem className="text-destructive" onSelect={() => void remove()}>
									{t('email.remove')}
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					)}
				</SettingsRow>
				{confirmed && (
					<SettingsRow className="py-3">
						<IconClock size={18} className="shrink-0 text-muted-foreground" />
						<div className="min-w-0 flex-1">
							<p className="text-sm font-medium text-foreground">{t('email.wait')}</p>
							<p className="text-xs text-muted-foreground">{t('email.wait_hint')}</p>
						</div>
						<Select value={String(data.wait_minutes)} onValueChange={(v) => void change({ wait_minutes: Number(v) })}>
							<SelectTrigger className="w-32" aria-label={t('email.wait')}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{WAITS.map((minutes) => (
									<SelectItem key={minutes} value={String(minutes)}>
										{t(`email.wait_${minutes}`)}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</SettingsRow>
				)}
				{confirmed && (
					<SettingsRow className="py-3">
						<IconBell size={18} className="shrink-0 text-muted-foreground" />
						<p className="min-w-0 flex-1 text-sm font-medium text-foreground">{t('email.only_direct')}</p>
						<Switch
							checked={data.only_direct}
							onCheckedChange={(on) => void change({ only_direct: on })}
							aria-label={t('email.only_direct')}
						/>
					</SettingsRow>
				)}
			</SettingsSection>

			{data.address && !confirmed && problem !== 'refused' && (
				<CodeStep key={resendAt} address={data.address} resendAt={resendAt} onResend={() => ask(data.address)} onConfirmed={store} />
			)}

			<StepUpDialog
				open={adding}
				onOpenChange={setAdding}
				title={t('email.add_title')}
				description={t('email.add_description')}
				confirmLabel={t('email.send_code')}
				incomplete={!address.trim()}
				onSubmit={async ({ password }) => {
					store(await apiSetMyEmail(address.trim(), password, i18n.language));
					setResendAt(Date.now() + RESEND_SECONDS * 1000);
				}}
			>
				<FormField label={t('email.address')} required>
					{(control) => (
						<Input
							{...control}
							type="email"
							dir="ltr"
							value={address}
							onChange={(e) => setAddress(e.target.value)}
							autoComplete="email"
							autoCapitalize="off"
							spellCheck={false}
							autoFocus
						/>
					)}
				</FormField>
			</StepUpDialog>
		</div>
	);
}

interface CodeStepProps {
	address: string;
	/** When another code may be asked for. */
	resendAt: number;
	onResend: () => void;
	onConfirmed: (next: MyEmail) => void;
}

function CodeStep({ address, resendAt, onResend, onConfirmed }: CodeStepProps) {
	const { t } = useTranslation();
	const card = useRef<HTMLDivElement>(null);
	const [code, setCode] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [now, setNow] = useState(Date.now);
	const [expired, setExpired] = useState(false);
	const seconds = expired ? 0 : Math.max(0, Math.ceil((resendAt - now) / 1000));

	useLayoutEffect(() => {
		if (card.current) animate(card.current, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }]);
	}, []);

	// Counts the waiting time down. A new code remounts this step, so it starts over.
	useEffect(() => {
		if (resendAt <= Date.now()) return;
		const timer = setInterval(() => {
			setNow(Date.now());
			if (Date.now() >= resendAt) clearInterval(timer);
		}, 1000);
		return () => clearInterval(timer);
	}, [resendAt]);

	const confirm = async (value: string) => {
		setBusy(true);
		setError('');
		try {
			onConfirmed(await apiConfirmMyEmail(value));
		} catch (err) {
			const key = (err as Error).message;
			setError(t(key, { defaultValue: t('email.errors.internal') }));
			setExpired(key === 'email.errors.code_expired');
			setCode('');
		} finally {
			setBusy(false);
		}
	};

	return (
		<div ref={card} className="space-y-3 rounded-xl bg-card p-4">
			<h4 className="text-base font-semibold text-foreground">{t('email.check_title')}</h4>
			<p className="text-sm text-muted-foreground">{t('email.code_sent', { address })}</p>
			<div className="w-fit">
				<CodeInput
					value={code}
					onChange={setCode}
					onComplete={(value) => void confirm(value)}
					label={t('email.code_label')}
					invalid={Boolean(error)}
					busy={busy}
				/>
			</div>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
			<button
				type="button"
				onClick={onResend}
				disabled={seconds > 0}
				className="block text-sm font-medium text-link hover:underline disabled:text-muted-foreground disabled:no-underline"
			>
				{seconds > 0 ? t('email.resend_in', { seconds }) : t('email.resend')}
			</button>
		</div>
	);
}
