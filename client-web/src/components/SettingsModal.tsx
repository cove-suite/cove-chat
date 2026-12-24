import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogDescription,
} from '@/components/ui/dialog';
import { IconChevronLeft, IconClose } from '@cove-suite/icons';
import { useAuthStore } from '@/store/store';
import { Sidebar } from './SettingsModal/Sidebar';
import { AccountTab } from '@/domains/users/components/account-tab';
import { AdminTab } from '@/domains/admin/components/admin-tab';
import { FriendsTab } from '@/domains/relationships/components/friends-tab';
import { AppearanceTab } from './SettingsModal/AppearanceTab';
import { PrivacyTab } from './SettingsModal/PrivacyTab';
import { NotificationsTab } from './SettingsModal/NotificationsTab';
import { VoiceTab } from './SettingsModal/VoiceTab';
import { StorageTab } from './SettingsModal/StorageTab';
import { EmojiStickersTab } from './SettingsModal/EmojiStickersTab';
import { BotsTab } from '@/domains/bots/components/bots-tab';
import { lazySos } from '@/domains/sos/lazy';
import { lazySignIn } from '@/domains/sign-in/lazy';
import type { SettingsTab } from './SettingsModal/types';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { enterFromSide } from '@/lib/motion/side';
import { closePlugins, usePluginsNav } from '@/domains/plugins/nav';

/** The tabs in the order the sidebar lists them: the direction the content comes from. */
const TAB_ORDER: SettingsTab[] = ['account', 'friends', 'privacy', 'signin', 'safety', 'appearance', 'emoji', 'formatting', 'bots', 'notifications', 'voice', 'storage', 'admin'];

// Settings > Safety has its own chunk and words.
const SafetyTab = lazySos(() => import('@/domains/sos/components/safety-tab'));

const SignInTab = lazySignIn(() => import('@/domains/sign-in/components/sign-in-tab'));

// Settings > Formatting draws maths, so it loads when opened.
const FormattingTab = lazy(() => import('./SettingsModal/FormattingTab').then((m) => ({ default: m.FormattingTab })));

interface SettingsModalProps {
	onClose: () => void;
	/** Tab to open first (default: account). */
	initialTab?: SettingsTab;
}

export default function SettingsModal({ onClose, initialTab = 'account' }: SettingsModalProps) {
	const { t } = useTranslation();
	const user = useAuthStore((state) => state.user);
	const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
	const [isViewingContent, setIsViewingContent] = useState(false);
	const isMobile = useMediaQuery('(max-width: 768px)');
	const contentRef = useRef<HTMLDivElement>(null);
	const pageRef = useRef<HTMLDivElement>(null);
	const shown = useRef({ tab: activeTab, viewing: isViewingContent });
	// Opening the settings keeps still (the dialog itself moves); picking a tab brings its content in.
	useLayoutEffect(() => {
		const before = shown.current;
		shown.current = { tab: activeTab, viewing: isViewingContent };
		if (isViewingContent && !before.viewing) {
			if (contentRef.current) enterFromSide(contentRef.current, 1);
		} else if (activeTab !== before.tab && pageRef.current) {
			enterFromSide(pageRef.current, TAB_ORDER.indexOf(activeTab) - TAB_ORDER.indexOf(before.tab));
		}
	}, [activeTab, isViewingContent]);
	// "Open Plugins" on a refused change; the admin tab then shows that page.
	useEffect(() => {
		const stop = usePluginsNav.subscribe(({ target }) => {
			if (!target) return;
			setActiveTab('admin');
			setIsViewingContent(true);
		});
		return () => {
			stop();
			closePlugins();
		};
	}, []);
	// The moderation queue asks for the settings to get out of the way when it jumps to a reported message.
	useEffect(() => {
		window.addEventListener('cove:close-overlays', onClose);
		return () => window.removeEventListener('cove:close-overlays', onClose);
	}, [onClose]);

	if (!user) return null;

	const handleTabChange = (tab: SettingsTab) => {
		setActiveTab(tab);
		if (isMobile) setIsViewingContent(true);
	};

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent
				className={`bg-background border-none text-foreground flex flex-col p-0 overflow-hidden shadow-2xl [&>button]:hidden ${
					isMobile
						? 'w-full h-full max-w-none rounded-none'
						: 'max-w-[960px] md:max-w-[1000px] h-[640px] md:h-[680px] rounded-xl'
				}`}
			>
				<DialogTitle className="sr-only">{t('settings.title')}</DialogTitle>
				<DialogDescription className="sr-only">
					{t('settings.delete_description')}
				</DialogDescription>

				<div className="flex h-full relative">
					{(!isMobile || !isViewingContent) && (
						<div className={`relative ${isMobile ? 'w-full' : 'w-[260px] shrink-0'}`}>
							<Sidebar
								activeTab={activeTab}
								setActiveTab={handleTabChange}
								isMobile={isMobile}
							/>
							{/* Mobile Top Close Button (Menu mode) */}
							{isMobile && !isViewingContent && (
								<button
									onClick={onClose}
									className="absolute top-4 end-4 p-2 bg-background/50 rounded-full text-foreground pt-safe"
								>
									<IconClose size={20} />
								</button>
							)}
						</div>
					)}

					{(!isMobile || isViewingContent) && (
						<div ref={contentRef} className="flex min-w-0 flex-1 flex-col bg-background relative">
							{isMobile && (
								<div className="flex items-center gap-2 p-2 border-b border-border bg-secondary/30 pt-safe">
									<button
										onClick={() => setIsViewingContent(false)}
										className="p-1 hover:bg-accent rounded-full transition-colors"
									>
										<IconChevronLeft size={24} />
									</button>
									<span className="font-bold uppercase text-xs tracking-wider text-muted-foreground">
										{activeTab === 'account' && t('settings.my_account')}
										{activeTab === 'friends' && t('settings_nav.friends')}
										{activeTab === 'privacy' && t('settings.privacy')}
										{activeTab === 'signin' && t('settings.signin')}
										{activeTab === 'safety' && t('settings.safety')}
										{activeTab === 'emoji' && t('emoji.settings.tab')}
										{activeTab === 'bots' && t('settings.bots')}
										{activeTab === 'formatting' && t('settings.formatting')}
										{activeTab === 'appearance' && t('settings.appearance')}
										{activeTab === 'notifications' &&
											t('settings.notifications')}
										{activeTab === 'voice' && t('settings.voice_video')}
										{activeTab === 'storage' && t('settings.storage')}
										{activeTab === 'admin' && t('admin.title')}
									</span>
								</div>
							)}

							<div
								ref={pageRef}
								className={`flex-1 overflow-y-auto custom-scrollbar pb-20 ${
									isMobile ? 'p-6' : 'p-10 pt-12'
								} ${
									// The floating close button sits in the top corner; keep admin content clear of it.
									!isMobile && activeTab === 'admin' ? 'pe-24' : ''
								}`}
							>
								{activeTab === 'account' && <AccountTab />}
								{activeTab === 'friends' && <FriendsTab onCloseModal={onClose} />}
								{activeTab === 'appearance' && <AppearanceTab />}
								{activeTab === 'privacy' && <PrivacyTab />}
								{activeTab === 'signin' && (
									<Suspense fallback={null}>
										<SignInTab />
									</Suspense>
								)}
								{activeTab === 'safety' && (
									<Suspense fallback={null}>
										<SafetyTab />
									</Suspense>
								)}
								{activeTab === 'emoji' && <EmojiStickersTab />}
								{activeTab === 'bots' && <BotsTab />}
								{activeTab === 'formatting' && (
									<Suspense fallback={null}>
										<FormattingTab />
									</Suspense>
								)}
								{activeTab === 'notifications' && <NotificationsTab />}
								{activeTab === 'voice' && <VoiceTab />}
								{activeTab === 'storage' && <StorageTab />}
								{activeTab === 'admin' && <AdminTab />}
							</div>

							{/* Floating Close Button - Desktop Only */}
							{!isMobile && (
								<div className="absolute top-6 end-6">
									<button
										onClick={onClose}
										className="group flex flex-col items-center gap-1"
									>
										<div className="w-9 h-9 rounded-full border-2 border-muted-foreground group-hover:border-foreground flex items-center justify-center transition-all">
											<IconClose
												className="text-muted-foreground group-hover:text-foreground"
												size={20}
											/>
										</div>
										<span className="text-xs font-bold text-muted-foreground group-hover:text-foreground uppercase tracking-tighter">
											Esc
										</span>
									</button>
								</div>
							)}
						</div>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
