import { Fragment, useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconLink, IconLoader, IconMessageSquare, IconSend, IconUsers, IconWarning } from '@cove-suite/icons';
import { Badge, Button, Card } from '@cove-suite/ui';

import { APIError } from '@/api/client';
import LoadingScreen from '@/components/ui/LoadingScreen';
import { canInstallBots } from '@/domains/admin/lib/roles';
import { isValidBotName } from '@/domains/bots/utils/bot-name';
import type { BotScope } from '@/domains/bots/types/bots.types';
import { ProtectionGate } from '@/domains/sign-in/components/protection-gate';
import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { setPendingLink } from '@/lib/link-path';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/store';
import { apiApproveAppConnect, apiCheckAppConnect, type ConnectCheck } from '../api/app-connect.api';
import { cancelTarget, isExpectedRedirect, parseConnectQuery, type ConnectRequest } from '../utils/connect-request';
import { AppTile } from './app-tile';

type Go = (url: string) => void;
type Problem = 'broken' | 'ask' | 'bots_off' | 'app_off' | 'old' | 'offline';

/** A translated line with one value set apart from the words around it. */
function around(line: (mark: string) => string, value: ReactNode): ReactNode {
	const [before, after] = line('\u0000').split('\u0000');
	// A translation may do without the value.
	if (after === undefined) return before;
	return (
		<Fragment>
			{before}
			{value}
			{after}
		</Fragment>
	);
}

const named = (line: (mark: string) => string, name: string) => around(line, <bdi>{name}</bdi>);

/** Why a call was refused. */
function problemOf(err: unknown): Problem {
	if (!(err instanceof APIError)) return 'offline';
	const key = (err.data as { error?: string } | undefined)?.error;
	if (key === 'apiErrors.connect_bot_disabled') return 'app_off';
	if (err.code === 'bots_disabled' || key === 'apiErrors.bot_creation_not_allowed') return 'bots_off';
	if (err.status === 403) return 'ask';
	if (err.status === 404 || err.status === 405) return 'old';
	return err.status === 400 ? 'broken' : 'offline';
}

function Page({ children, footer, fill }: { children: ReactNode; footer?: ReactNode; fill?: boolean }) {
	return (
		<div className="h-screen w-full overflow-y-auto bg-background text-foreground">
			<div className="flex min-h-full flex-col items-center gap-5 p-5 sm:justify-center sm:p-8">
				<main className={cn('flex w-full max-w-[480px] flex-col', fill ? 'flex-1 sm:flex-none' : 'my-auto sm:my-0')}>
					<Card className="flex w-full min-w-0 flex-1 flex-col gap-5 break-words border-0 bg-transparent text-foreground shadow-none [overflow-wrap:anywhere] sm:border sm:border-border sm:bg-secondary/50 sm:p-7 sm:shadow-lg">
						{children}
					</Card>
				</main>
				{footer}
			</div>
		</div>
	);
}

function Notice({ title, body, children }: { title: ReactNode; body: ReactNode; children?: ReactNode }) {
	return (
		<Page>
			<h1 className="text-balance text-xl font-bold leading-snug">{title}</h1>
			<p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
			{children && <div className="flex gap-3">{children}</div>}
		</Page>
	);
}

/** The states that end here, without a way back to the app. */
function Stopped({ problem, name, onRetry }: { problem: Problem; name: string; onRetry?: () => void }) {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const [copied, setCopied] = useState<'copied' | 'copy_failed' | null>(null);
	const open = (
		<Button type="button" variant="outline" className="h-11 flex-1" onClick={() => navigate('/')}>
			{t('appconnect.open_cove')}
		</Button>
	);
	const title = (key: string) => named((n) => t(key, { name: n }), name);

	if (problem === 'ask') {
		const copy = async () => {
			try {
				await navigator.clipboard.writeText(window.location.href);
				setCopied('copied');
			} catch {
				setCopied('copy_failed');
			}
		};
		return (
			<Notice title={title('appconnect.ask_title')} body={t('appconnect.ask_body')}>
				<div className="flex flex-1 flex-col gap-2">
					<Button type="button" className="h-11 w-full" onClick={() => void copy()}>
						{t('appconnect.copy')}
					</Button>
					<p role="status" className="text-center text-xs text-muted-foreground empty:hidden">
						{copied && t(`appconnect.${copied}`)}
					</p>
				</div>
			</Notice>
		);
	}
	if (problem === 'offline') {
		return (
			<Notice title={t('appconnect.offline_title')} body={t('appconnect.offline_body')}>
				<Button type="button" className="h-11 flex-1" onClick={onRetry}>
					{t('appconnect.retry')}
				</Button>
			</Notice>
		);
	}
	return (
		<Notice title={title(`appconnect.${problem}_title`)} body={t(`appconnect.${problem}_body`)}>
			{open}
		</Notice>
	);
}

const PERMISSIONS: { scope: BotScope; key: string; Icon: typeof IconSend }[] = [
	{ scope: 'messages.send', key: 'send', Icon: IconSend },
	{ scope: 'messages.read', key: 'read', Icon: IconMessageSquare },
	{ scope: 'members.read', key: 'members', Icon: IconUsers },
];

function RunsAt({ host }: { host: string }) {
	const { t } = useTranslation();
	return (
		<p className="text-sm leading-relaxed text-muted-foreground">
			{around(
				(value) => t('appconnect.runs_at', { host: value }),
				<strong dir="ltr" className="inline-block max-w-full font-semibold text-foreground">
					{host}
				</strong>,
			)}
		</p>
	);
}

/** What the app asks for. Connecting again, what it did not have before is marked. */
function Permissions({ check }: { check: ConnectCheck }) {
	const { t } = useTranslation();
	const id = useId();
	const before = check.previous_scopes;
	return (
		<section aria-labelledby={id} className="space-y-4 border-t border-border pt-5">
			<h2 id={id} className="text-[13px] font-semibold text-muted-foreground">
				{named((n) => t('appconnect.can', { name: n }), check.name)}
			</h2>
			<ul className="space-y-4">
				{PERMISSIONS.filter((p) => check.scopes.includes(p.scope)).map(({ scope, key, Icon }) => (
					<li key={scope} className="flex items-start gap-3">
						<Icon size={20} className="mt-0.5 shrink-0 text-primary" aria-hidden />
						<span className="min-w-0">
							<span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
								{t(`appconnect.${key}_label`)}
								{before && !before.includes(scope) && <Badge variant="secondary">{t('appconnect.new')}</Badge>}
							</span>
							<span className="block text-[13px] leading-normal text-muted-foreground">{t(`appconnect.${key}_hint`)}</span>
						</span>
					</li>
				))}
			</ul>
		</section>
	);
}

function Consent({ request, check, go }: { request: ConnectRequest; check: ConnectCheck; go: Go }) {
	const { t } = useTranslation();
	const user = useAuthStore((s) => s.user);
	const id = useId();
	const [username, setUsername] = useState(check.username);
	const [taken, setTaken] = useState(check.username_taken ? check.username : '');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [problem, setProblem] = useState<Problem | null>(null);
	// A second press must do nothing, also before the screen has caught up.
	const running = useRef(false);

	if (problem) return <Stopped problem={problem} name={check.name} onRetry={() => setProblem(null)} />;

	const again = check.reconnect;
	const invalid = !again && !isValidBotName(username);
	const nameError = invalid ? t('appconnect.name_invalid') : !again && username === taken ? t('appconnect.name_taken') : '';

	const connect = async (event: FormEvent) => {
		event.preventDefault();
		if (running.current || nameError) return;
		running.current = true;
		setBusy(true);
		setError('');
		try {
			const { redirect_to } = await apiApproveAppConnect({ ...request, username: again ? request.username : username });
			if (!isExpectedRedirect(redirect_to, request)) return setProblem('broken');
			go(redirect_to);
			return; // the page is leaving: stay busy
		} catch (err) {
			if (err instanceof APIError && err.status === 409) setTaken(username);
			else if (err instanceof APIError && [400, 403, 404].includes(err.status)) setProblem(problemOf(err));
			else setError(err instanceof APIError ? err.message : t('appconnect.offline_body'));
		}
		running.current = false;
		setBusy(false);
	};

	const cancel = () => {
		if (running.current) return;
		running.current = true;
		setBusy(true);
		go(cancelTarget(request));
	};

	const actions = (
		<div className="flex gap-3">
			<Button type="button" variant="outline" className="h-11 flex-1" disabled={busy} onClick={cancel}>
				{t('appconnect.cancel')}
			</Button>
			<Button type="submit" className={cn('h-11', again ? 'flex-[1.4]' : 'flex-1')} disabled={busy || !!nameError}>
				{busy && <IconLoader className="animate-spin motion-reduce:animate-none" />}
				{t(again ? 'appconnect.connect_again' : 'appconnect.connect')}
			</Button>
		</div>
	);
	const failed = error && (
		<p role="alert" className="text-sm text-destructive">
			{error}
		</p>
	);
	const signedIn = user && (
		<p className="hidden text-center text-xs text-muted-foreground sm:block">
			{named((n) => t(user.server_role === 'owner' ? 'appconnect.signed_in_owner' : 'appconnect.signed_in_admin', { name: n }), user.username)}
		</p>
	);

	if (again) {
		return (
			<Page footer={signedIn}>
				<form onSubmit={connect} className="flex flex-col gap-4">
					<h1 className="text-balance text-xl font-bold leading-snug">{named((n) => t('appconnect.again_title', { name: n }), check.name)}</h1>
					<div className="flex items-start gap-3 rounded-lg bg-warning/15 px-4 py-3 text-sm leading-relaxed text-warning">
						<IconWarning size={18} className="mt-0.5 shrink-0" aria-hidden />
						<span className="min-w-0">
							{around((bot) => t('appconnect.again_warning', { bot }), <bdi dir="ltr">@{check.bot?.username}</bdi>)}
						</span>
					</div>
					<RunsAt host={check.host} />
					<Permissions check={check} />
					<p className="text-sm text-muted-foreground">{t('appconnect.again_note')}</p>
					{failed}
					{actions}
				</form>
			</Page>
		);
	}

	return (
		<Page footer={signedIn} fill>
			<div className="flex items-center justify-center gap-3 pt-4 sm:pt-0" aria-hidden>
				<AppTile name={check.name} />
				<IconLink size={22} className="text-muted-foreground" />
				<div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary">
					<svg viewBox="0 0 64 64" width="36" height="36">
						<path className="fill-primary" d="M22 6H42C54 6 60 12 60 22V32C60 43 54 49 42 49H30L16 59V48.5C9 46 4 40 4 32V22C4 12 10 6 22 6z" />
						<g fill="none" className="stroke-primary-foreground" strokeWidth="4" strokeLinecap="round">
							<path d="M16 23q4-5 8 0t8 0t8 0t8 0" />
							<path d="M21 33q2.75-4 5.5 0t5.5 0t5.5 0t5.5 0" />
						</g>
					</svg>
				</div>
			</div>
			<div className="space-y-2 text-center">
				<h1 className="text-balance text-xl font-bold leading-snug sm:text-2xl">{named((n) => t('appconnect.title', { name: n }), check.name)}</h1>
				<RunsAt host={check.host} />
			</div>
			<Permissions check={check} />
			<form onSubmit={connect} className="flex flex-1 flex-col gap-5">
				<div className="space-y-1.5">
					<label htmlFor={`${id}-name`} className="block text-[13px] font-semibold">
						{t('appconnect.name_label')}
					</label>
					<div
						dir="ltr"
						className={cn(
							'flex h-11 items-center gap-0.5 rounded-md border bg-background px-3 text-[15px] focus-within:ring-2 focus-within:ring-ring',
							nameError ? 'border-destructive' : 'border-field',
						)}
					>
						<span aria-hidden className="text-muted-foreground">
							@
						</span>
						<input
							id={`${id}-name`}
							value={username}
							onChange={(e) => setUsername(e.target.value)}
							aria-invalid={!!nameError}
							aria-describedby={nameError ? `${id}-error` : undefined}
							maxLength={32}
							autoComplete="off"
							autoCapitalize="none"
							autoCorrect="off"
							spellCheck={false}
							className="min-w-0 flex-1 bg-transparent outline-none"
						/>
					</div>
					{nameError && (
						<p id={`${id}-error`} role="alert" className="text-[13px] text-destructive">
							{nameError}
						</p>
					)}
				</div>
				<div className="mt-auto space-y-3 sm:mt-0">
					{failed}
					{actions}
					<p className="text-center text-[13px] leading-relaxed text-muted-foreground">{t('appconnect.note')}</p>
				</div>
			</form>
		</Page>
	);
}

/** Asks the server about the request, then shows the page. Only for a signed-in person. */
function Checked({ request, go }: { request: ConnectRequest; go: Go }) {
	const [result, setResult] = useState<{ check: ConnectCheck } | { problem: Problem } | null>(null);
	const load = useCallback(() => {
		apiCheckAppConnect(request).then(
			(check) => setResult({ check }),
			(err: unknown) => setResult({ problem: problemOf(err) }),
		);
	}, [request]);
	useEffect(load, [load]);

	if (!result) return <LoadingScreen />;
	if ('problem' in result) return <Stopped problem={result.problem} name={request.name.trim()} onRetry={() => { setResult(null); load(); }} />;
	return <Consent request={request} check={result.check} go={go} />;
}

const assign: Go = (url) => window.location.assign(url);

/** /connect/app: an app on its own server asks an admin of this one for a bot. */
export default function ConnectAppPage({ go = assign }: { go?: Go }) {
	const location = useLocation();
	const user = useAuthStore((s) => s.user);
	const isAuthLoading = useAuthStore((s) => s.isAuthLoading);
	const { isLoaded, supports } = useServerCapabilities();
	// Read once: the page is about one request.
	const [request] = useState(() => parseConnectQuery(location.search));

	// The address of this page says nothing to the pages it leads to.
	useEffect(() => {
		const meta = document.createElement('meta');
		meta.name = 'referrer';
		meta.content = 'no-referrer';
		document.head.appendChild(meta);
		return () => meta.remove();
	}, []);

	// Signing in brought the person back: the remembered address has done its job.
	useEffect(() => {
		if (user) setPendingLink(null);
	}, [user]);

	if (!request) return <Stopped problem="broken" name="" />;
	if (isAuthLoading) return <LoadingScreen />;
	if (!user) {
		setPendingLink(`${location.pathname}${location.search}`);
		return <Navigate to="/login" state={{ from: location }} replace />;
	}
	const name = request.name.trim();
	if (!canInstallBots(user.server_role)) return <Stopped problem="ask" name={name} />;
	if (isLoaded && !supports('app_connect')) return <Stopped problem="old" name={name} />;
	return (
		<ProtectionGate>
			<Checked request={request} go={go} />
		</ProtectionGate>
	);
}
