import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@cove-suite/ui';

import { Avatar } from '@/components/Avatar';
import { ModalShell } from '@/components/modal-shell';
import { otherServers } from '@/domains/federation/utils/federation';
import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import { useVoiceChat } from '@/hooks/useVoiceChat';
import { callsNeedNativeClient } from '@/lib/call-support';
import { useAppStore, useAuthStore, useChannelStore } from '@/store/store';
import { useVoiceStore } from '@/store/voiceStore';
import { getChannelDisplayName, isDirectMessage, isSavedChannel, isSystemChannel } from '@/utils/channel';
import { useLinkOverlay } from '../overlay';

/** Who is in a call is only known a moment after the realtime connection is up. */
export const SETTLE_MS = 600;
const SHOWN = 3;

/**
 * The question behind a call link: join the running call, or start one. Nothing joins, rings or asks for the microphone
 * before the button is pressed. A chat without calls, or a call the person is already in, asks nothing.
 */
export default function CallPrompt({ channelId }: { channelId: string }) {
	const { t, i18n } = useTranslation();
	const channel = useChannelStore((s) => s.channels.find((c) => c.id === channelId));
	const onScreen = useChannelStore((s) => s.activeChannel?.id === channelId);
	const userId = useAuthStore((s) => s.user?.id ?? '');
	const { capabilities, isLoaded } = useServerCapabilities();
	const connected = useAppStore((s) => s.wsState === 'connected');
	const inThisCall = useVoiceStore((s) => s.isActive && s.activeChannelId === channelId);
	const participants = useVoiceStore((s) => s.participants[channelId]);
	const { startCall } = useVoiceChat();
	const [settled, setSettled] = useState(false);
	const [opened, setOpened] = useState(false);
	const [done, setDone] = useState(false);

	useEffect(() => {
		if (!connected) return;
		const timer = setTimeout(() => setSettled(true), SETTLE_MS);
		return () => clearTimeout(timer);
	}, [connected]);

	// The same test as the chat header's call button.
	const noCalls =
		!!channel && (isSavedChannel(channel) || isSystemChannel(channel) || otherServers(channel).length > 0 || callsNeedNativeClient(capabilities));
	const ready = !!channel && onScreen && isLoaded && settled;
	// The chat was left, there is nothing to ask, or the person is in the call now.
	if (!done && ((opened && !onScreen) || (ready && (noCalls || inThisCall)))) setDone(true);
	const open = ready && !done && !noCalls && !inThisCall;
	if (open && !opened) setOpened(true);

	useEffect(() => {
		if (!done) return;
		// After the dialog's closing motion.
		const timer = setTimeout(() => useLinkOverlay.setState({ node: null }), 300);
		return () => clearTimeout(timer);
	}, [done]);

	if (!channel || !opened) return null;

	const ids = participants ?? [];
	const running = ids.length > 0;
	const dm = isDirectMessage(channel);
	// Isolated, so a name in the other direction does not reorder the sentence.
	const isolate = (s: string) => `\u2068${s}\u2069`;
	const name = isolate(getChannelDisplayName(channel, userId));
	const people = ids.slice(0, ids.length > SHOWN ? SHOWN - 1 : SHOWN).map((id) => isolate(channel.member_names?.[id] ?? id));
	if (ids.length > SHOWN) people.push(t('links.others', { count: ids.length - people.length }));
	const names = new Intl.ListFormat(i18n.language).format(people);

	return (
		<ModalShell
			size="sm"
			open={open}
			onOpenChange={(next) => !next && setDone(true)}
			title={t(`links.${running ? 'join' : 'start'}_title${dm ? '_dm' : ''}`, { name })}
			footer={
				<>
					<Button type="button" variant="outline" className="flex-1" onClick={() => setDone(true)}>
						{t('links.not_now')}
					</Button>
					<Button
						type="button"
						className="flex-1"
						onClick={() => {
							setDone(true);
							void startCall(channelId);
						}}
					>
						{t(running ? 'links.join' : 'links.start')}
					</Button>
				</>
			}
		>
			<div className="flex flex-col gap-4">
				{running && (
					<div className="flex items-center gap-3">
						<div className="flex shrink-0" aria-hidden="true">
							{ids.slice(0, SHOWN).map((id, i) => (
								<Avatar key={id} userId={id} avatarId={channel.member_avatars?.[id]} size={36} className={i ? '-ms-2' : undefined} />
							))}
						</div>
						<span className="min-w-0 text-sm text-muted-foreground">
							{t(ids.length === 1 ? 'links.in_call_single' : 'links.in_call_many', { names })}
						</span>
					</div>
				)}
				<p className="text-sm leading-relaxed text-muted-foreground">
					{running ? t('links.join_body') : t(dm ? 'links.start_body_dm' : 'links.start_body', { name })}
				</p>
			</div>
		</ModalShell>
	);
}
