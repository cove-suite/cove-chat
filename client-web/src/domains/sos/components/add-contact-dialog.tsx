import '../strings/register';
import { useMemo, useState } from 'react';
import { ListRow, SearchField } from '@cove-suite/ui';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Avatar } from '@/components/Avatar';
import { ModalShell } from '@/components/modal-shell';
import { useAuthStore } from '@/store/store';
import { foldForSearch } from '@/utils/search';
import { useSafetyActions, useSafetyContacts } from '../hooks/use-safety';

interface AddContactDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/**
 * Pick one of my friends to ask. Only people of this server can be emergency contacts, so people from another server
 * are not listed; people already asked (waiting or agreed) are not either.
 */
export function AddContactDialog({ open, onOpenChange }: AddContactDialogProps) {
	const { t } = useTranslation();
	const relationships = useAuthStore((s) => s.relationships);
	const contacts = useSafetyContacts(open);
	const { add } = useSafetyActions();
	const [query, setQuery] = useState('');
	const [busyId, setBusyId] = useState<string | null>(null);

	const taken = useMemo(() => new Set((contacts.data ?? []).map((c) => c.user_id)), [contacts.data]);
	const candidates = useMemo(
		() =>
			relationships
				.filter((r) => r.type === 'friend' && r.user && !r.user.is_remote && !taken.has(r.user.id))
				.map((r) => r.user!)
				.filter((u) => foldForSearch(u.username).includes(foldForSearch(query))),
		[relationships, taken, query],
	);

	const ask = async (id: string, name: string) => {
		setBusyId(id);
		try {
			await add.mutateAsync(id);
			toast.success(t('sos.settings.asked', { name }));
			onOpenChange(false);
		} catch (e) {
			toast.error(e instanceof Error && e.message ? e.message : t('sos.settings.failed'));
		} finally {
			setBusyId(null);
		}
	};

	return (
		<ModalShell open={open} onOpenChange={onOpenChange} title={t('sos.settings.add_title')} description={t('sos.settings.add_intro')} size="sm">
			<div className="space-y-3" data-testid="sos-add-dialog">
				<SearchField value={query} onValueChange={setQuery} placeholder={t('sos.settings.search')} aria-label={t('sos.settings.search')} clearLabel={t('common.clear')} />
				{candidates.map((u) => (
					<ListRow
						key={u.id}
						leading={<Avatar userId={u.id} avatarId={u.avatar_id} size={36} />}
						title={<span dir="auto">{u.username}</span>}
						subtitle={busyId === u.id ? t('sos.settings.asking') : t('sos.settings.ask')}
						onClick={() => busyId === null && void ask(u.id, u.username)}
					/>
				))}
				{candidates.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">{t('sos.settings.no_friends')}</p>}
			</div>
		</ModalShell>
	);
}

export default AddContactDialog;
