import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@cove-suite/ui';
import { IconLock } from '@cove-suite/icons';

import { APIError, apiListChannels } from '@/api/client';
import LoadingScreen from '@/components/ui/LoadingScreen';
import { isInstalled } from '@/domains/pwa/lib/pwa';
import { APP_NAME } from '@/lib/brand';
import { pendingLink, setPendingLink } from '@/lib/link-path';
import NotFoundPage from '@/pages/NotFoundPage';
import { useAuthStore, useChannelStore } from '@/store/store';
import { isWails } from '@/utils/wails';
import { isPhone, offersApp, rememberedChoice } from '../choice';
import { openLinkedChat } from '../open';
import { parseLinkPath, type ChatLink } from '../parse';
import { linkStringsReady } from '../strings/register';
import ChoicePage from './choice-page';

/** The page behind /c/...: offer the app, get the person signed in, then open the chat or say it is not available. */
export default function LinkRoute() {
	const { pathname } = useLocation();
	const [ready, setReady] = useState(false);
	useEffect(() => void linkStringsReady().then(() => setReady(true)), []);
	const link = parseLinkPath(pathname);
	if (!link) return <NotFoundPage />;
	if (!ready) return <LoadingScreen />;
	return <LinkGate key={pathname} path={pathname} link={link} />;
}

function LinkGate({ path, link }: { path: string; link: ChatLink }) {
	const location = useLocation();
	const user = useAuthStore((s) => s.user);
	const isAuthLoading = useAuthStore((s) => s.isAuthLoading);
	// Coming back from signing in, the choice was made already.
	const [passed, setPassed] = useState(() => pendingLink() === path);

	if (!passed) {
		const at = { wails: isWails(), installed: isInstalled(), phone: isPhone(), choice: rememberedChoice() };
		if (offersApp({ ...at, signedIn: false })) {
			// On a computer it depends on who is signed in, so that has to be known first.
			if (!at.phone && isAuthLoading) return <LoadingScreen />;
			if (offersApp({ ...at, signedIn: Boolean(user) })) return <ChoicePage path={path} onContinue={() => setPassed(true)} />;
		}
	}
	if (isAuthLoading) return <LoadingScreen />;
	if (!user) {
		setPendingLink(path);
		return <Navigate to="/login" state={{ from: location }} replace />;
	}
	return <Arrive link={link} />;
}

function Arrive({ link }: { link: ChatLink }) {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const [state, setState] = useState<'loading' | 'unavailable' | 'offline'>('loading');
	const [attempt, setAttempt] = useState(0);

	useEffect(() => {
		let live = true;
		setPendingLink(null);
		const open = () => {
			void useChannelStore.getState().refreshChannels();
			void openLinkedChat(link);
			// The address has done its job: a reload or Back must not run the link again.
			navigate('/', { replace: true });
		};
		apiListChannels().then(
			(list) => {
				if (!live) return;
				if (list.some((c) => c.id === link.channelId)) open();
				else setState('unavailable');
			},
			(err: unknown) => {
				if (!live) return;
				// The server wants the account protected first; the app page asks for that and then has the chat.
				if (err instanceof APIError && err.status === 403) open();
				else setState('offline');
			},
		);
		return () => {
			live = false;
		};
		// `link` is new on every render; the route remounts this for another path.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [attempt]);

	if (state === 'loading') return <LoadingScreen />;
	const offline = state === 'offline';
	return (
		<div className="flex h-screen w-full flex-col items-center justify-center overflow-y-auto bg-background p-8 text-foreground">
			<main className="flex w-full max-w-[400px] flex-col items-center gap-4 text-center">
				{!offline && <IconLock size={40} className="shrink-0 text-muted-foreground" aria-hidden />}
				<h1 className="text-balance text-xl font-bold">{t(offline ? 'links.offline_title' : 'links.unavailable_title')}</h1>
				<p className="text-[15px] leading-relaxed text-muted-foreground">{t(offline ? 'links.offline_body' : 'links.unavailable_body')}</p>
				{offline ? (
					<Button type="button" autoFocus className="h-11 px-5" onClick={() => { setState('loading'); setAttempt((n) => n + 1); }}>
						{t('links.retry')}
					</Button>
				) : (
					<Button type="button" autoFocus className="h-11 px-5" onClick={() => navigate('/', { replace: true })}>
						{t('links.open_home', { app: APP_NAME })}
					</Button>
				)}
			</main>
		</div>
	);
}
