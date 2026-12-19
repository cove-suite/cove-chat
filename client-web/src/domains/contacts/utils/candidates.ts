import type { Channel, RelationshipResponse } from '@/types/api';
import type { CardTarget } from './contact';

/** One person in the contact picker. */
export interface Candidate extends CardTarget {
	avatarId?: string;
	/** True for someone on another server (shown with the server name and a globe). */
	remote: boolean;
	group: 'friends' | 'chat';
	/** Whether the person is a friend (the second line says so). */
	friend: boolean;
}

/**
 * The people a card can be made for: friends first, then the other members of the chat. The sender is never listed
 * (their own card is the "My contact" row), nor the server's built-in Cove account, and nobody appears twice.
 *
 * @param relationships - The sender's relationships; only friends with a loaded profile count.
 * @param channel - The chat the card goes into.
 * @param me - The sender.
 */
export function pickerCandidates(relationships: RelationshipResponse[], channel: Channel, me: { id: string; domain: string }): Candidate[] {
	const out: Candidate[] = [];
	const seen = new Set<string>([me.id]);
	for (const r of relationships) {
		const u = r.user;
		if (r.type !== 'friend' || !u || seen.has(u.id)) continue;
		seen.add(u.id);
		out.push({ id: u.id, username: u.username, domain: u.domain, avatarId: u.avatar_id, remote: !!u.is_remote, group: 'friends', friend: true });
	}
	for (const id of channel.members ?? []) {
		if (seen.has(id) || channel.member_system?.[id]) continue;
		const username = channel.member_names?.[id];
		if (!username) continue;
		seen.add(id);
		const remote = !!channel.member_remote?.[id];
		out.push({
			id,
			username,
			domain: remote ? (channel.member_domains?.[id] ?? '') : me.domain,
			avatarId: channel.member_avatars?.[id],
			remote,
			group: 'chat',
			friend: false,
		});
	}
	return out;
}

/** Filters candidates by a typed name (case-insensitive, any part of `name` or `name@server`). */
export function filterCandidates(list: Candidate[], query: string): Candidate[] {
	const q = query.trim().toLowerCase();
	if (!q) return list;
	return list.filter((c) => `${c.username}@${c.domain}`.toLowerCase().includes(q));
}
