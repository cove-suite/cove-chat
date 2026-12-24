import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cove-suite/ui';
import { useAuthStore } from '@/store/store';
import { isOwnerRole, isStaff } from '../lib/roles';
import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { BotPackagesPanel } from './bot-packages-panel';
import { ConfigPanel } from './config-panel';
import { DataPanel } from './data-panel';
import { EmojiStickersPanel } from './emoji-stickers-panel';
import { FederationPanel } from './federation-panel';
import { MarketplacePanel } from './marketplace-panel';
import { NoticePanel } from './notice-panel';
import { OverviewPanel } from './overview-panel';
import { RegistrationPanel } from './registration-panel';
import { TeamPanel } from './team-panel';
import { AdminReportsPanel } from '@/domains/reports/components/admin-reports-panel';
import { lazySignIn } from '@/domains/sign-in/lazy';
import { useAdminConfig } from '../api/use-admin';

const AdminSignInPanel = lazySignIn(() => import('@/domains/sign-in/components/admin-sign-in-panel'));

/**
 * The admin panel shown in Settings. Rendering is gated by the staff roles (owner, admin, moderator), but
 * that only hides UI: the server re-checks the role from its database on every
 * request, so a tampered client still gets 403.
 */
export function AdminTab() {
	const role = useAuthStore((s) => s.user?.server_role);
	return isStaff(role) ? <AdminPanels role={role} /> : null;
}

function AdminPanels({ role }: { role: string | undefined }) {
	const { t } = useTranslation();
	const { supports } = useServerCapabilities();
	// Older servers have no sign-in rules, so no tab for them.
	const signInRules = useAdminConfig().data?.settings.some((s) => s.key === 'security.require_protection');
	const owner = isOwnerRole(role);

	return (
		<div className="space-y-6">
			<h2 className="text-2xl font-semibold tracking-tight text-foreground">{t('admin.title')}</h2>
			<Tabs defaultValue="overview">
				<TabsList className="flex h-auto flex-wrap justify-start">
					<TabsTrigger value="overview">{t('admin.tabs.overview')}</TabsTrigger>
					<TabsTrigger value="registration">{t('admin.tabs.registration')}</TabsTrigger>
					{signInRules && <TabsTrigger value="signin">{t('settings.signin')}</TabsTrigger>}
					<TabsTrigger value="config">{t('admin.tabs.config')}</TabsTrigger>
					<TabsTrigger value="emoji">{t('admin.tabs.emoji')}</TabsTrigger>
					<TabsTrigger value="federation">{t('admin.tabs.federation')}</TabsTrigger>
					<TabsTrigger value="marketplace">{t('admin.tabs.marketplace')}</TabsTrigger>
					{supports('bot_uploads') && <TabsTrigger value="bot-packages">{t('admin.tabs.bot_packages')}</TabsTrigger>}
					<TabsTrigger value="reports">{t('admin.tabs.reports')}</TabsTrigger>
					<TabsTrigger value="team">{t('admin.tabs.team')}</TabsTrigger>
					{owner && <TabsTrigger value="notices">{t('admin.tabs.notices')}</TabsTrigger>}
					{owner && <TabsTrigger value="data">{t('admin.tabs.data')}</TabsTrigger>}
				</TabsList>
				<TabsContent value="overview" className="mt-6">
					<OverviewPanel />
				</TabsContent>
				<TabsContent value="registration" className="mt-6">
					<RegistrationPanel />
				</TabsContent>
				{signInRules && (
					<TabsContent value="signin" className="mt-6">
						<Suspense fallback={null}>
							<AdminSignInPanel />
						</Suspense>
					</TabsContent>
				)}
				<TabsContent value="config" className="mt-6">
					<ConfigPanel />
				</TabsContent>
				<TabsContent value="emoji" className="mt-6">
					<EmojiStickersPanel />
				</TabsContent>
				<TabsContent value="federation" className="mt-6">
					<FederationPanel />
				</TabsContent>
				<TabsContent value="marketplace" className="mt-6">
					<MarketplacePanel />
				</TabsContent>
				{supports('bot_uploads') && (
					<TabsContent value="bot-packages" className="mt-6">
						<BotPackagesPanel />
					</TabsContent>
				)}
				<TabsContent value="reports" className="mt-6">
					<AdminReportsPanel />
				</TabsContent>
				<TabsContent value="team" className="mt-6">
					<TeamPanel />
				</TabsContent>
				{owner && (
					<TabsContent value="notices" className="mt-6">
						<NoticePanel />
					</TabsContent>
				)}
				{owner && (
					<TabsContent value="data" className="mt-6">
						<DataPanel />
					</TabsContent>
				)}
			</Tabs>
		</div>
	);
}
