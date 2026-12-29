import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { IconClose, IconLoader } from '@cove-suite/icons';

import { ChannelAvatar } from '@/components/Avatar';
import { ModalShell } from '@/components/modal-shell';
import { Button, IconButton, ListRow } from '@cove-suite/ui';
import { useAuthStore, getChannelDisplayName } from '@/store/store';
import type { Channel } from '@/types/api';
import { apiInstallBot, botKeys } from '../api/bots.api';
import { errorText } from '../hooks/use-bot-interaction';
import { useAdministeredGroups } from '../hooks/use-administered-groups';
import { initialScopes, type BotApp, type BotScope } from '../types/bots.types';
import { ScopePicker } from './scope-picker';

interface Props {
	bot: { id: string; username: string; app?: BotApp };
	onClose: () => void;
}

/**
 * Picks one of the group chats the user administers and adds the bot to it. The permissions are the same as in the
 * chat settings (the server chooses them for server bots), so a bot is never added with more than that flow allows.
 * A connected app asks for more than sending, so its permissions are shown, pre-selected, before it is added.
 */
export function AddBotToChatDialog({ bot, onClose }: Props) {
	const { t } = useTranslation();
	const qc = useQueryClient();
	const userId = useAuthStore((s) => s.user?.id ?? '');
	const groups = useAdministeredGroups();
	const [busyId, setBusyId] = useState<string | null>(null);
	const [chosen, setChosen] = useState<Channel | null>(null);
	const [scopes, setScopes] = useState<BotScope[]>(() => initialScopes(bot.app));

	const add = async (ch: Channel) => {
		if (busyId) return;
		setBusyId(ch.id);
		try {
			await apiInstallBot(ch.id, bot.id, scopes);
			void qc.invalidateQueries({ queryKey: botKeys.channel(ch.id) });
			void qc.invalidateQueries({ queryKey: botKeys.commands(ch.id) });
			toast.success(t('bots.profile.added_toast', { bot: bot.username, chat: getChannelDisplayName(ch, userId) }));
			onClose();
		} catch (err) {
			toast.error(errorText(err, t('apiErrors.bot_install_failed')));
			setBusyId(null);
		}
	};

	return (
		<ModalShell
			open
			onOpenChange={(o) => !o && onClose()}
			title={t('bots.profile.add_to_chat_title', { bot: bot.username })}
			size="sm"
			footer={
				chosen && (
					<Button disabled={scopes.length === 0 || busyId !== null} onClick={() => void add(chosen)}>
						{busyId && <IconLoader size={14} className="me-2 animate-spin" />}
						{t('bots.channel.submit')}
					</Button>
				)
			}
		>
			{chosen ? (
				<div className="space-y-4">
					<ListRow
						leading={<ChannelAvatar id={chosen.id} name={chosen.name} avatarId={chosen.avatar_id} size={32} />}
						title={getChannelDisplayName(chosen, userId)}
						trailing={
							<IconButton label={t('common.close')} size="sm" onClick={() => setChosen(null)}>
								<IconClose size={14} />
							</IconButton>
						}
					/>
					<ScopePicker value={scopes} onChange={setScopes} />
					<p className="rounded-xl bg-background p-3 text-xs text-muted-foreground">{t('bots.channel.consent')}</p>
				</div>
			) : (
			<div className="max-h-72 space-y-0.5 overflow-y-auto p-2" data-testid="add-bot-groups">
				{groups.map((ch) => (
					<ListRow
						key={ch.id}
						onClick={() => (bot.app ? setChosen(ch) : void add(ch))}
						leading={<ChannelAvatar id={ch.id} name={ch.name} avatarId={ch.avatar_id} size={32} />}
						title={getChannelDisplayName(ch, userId)}
						trailing={busyId === ch.id ? <IconLoader size={14} className="animate-spin text-link" /> : undefined}
					/>
				))}
				{groups.length === 0 && <p className="p-3 text-sm italic text-muted-foreground">{t('bots.profile.no_groups')}</p>}
			</div>
			)}
		</ModalShell>
	);
}

