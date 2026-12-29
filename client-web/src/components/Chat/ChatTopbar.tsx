import { lazy, Suspense, useState, Profiler } from 'react';
import { useServerFeature } from '@/domains/system/hooks/use-server-feature';
import { CountBadge } from '@cove-suite/ui';
import { EmojiText } from '@/domains/emoji/components/emoji';
import { statusDotClass } from '@/domains/users/utils/status';
import { logProfiler } from '@/utils/profiler';

import { Avatar, ChannelInitialsAvatar, SavedAvatar } from '../Avatar';
import { IconCheck, IconChevronLeft, IconClock, IconEndCall, IconLoader, IconPhone, IconPhoneCall, IconSearch, IconSliders, IconTheater, IconUserPlus, IconUsers } from '@cove-suite/icons';
import { type Channel } from '@/types/api';
import {
	getChannelDisplayName,
	useAppStore,
	useAuthStore,
	useChannelStore,
	useWhisperStore,
} from '@/store/store';
const BotChatMenu = lazy(() => import('@/domains/bots/components/bot-chat-menu').then((m) => ({ default: m.BotChatMenu })));
const GroupSettingsModal = lazy(() => import('./GroupSettingsModal').then((m) => ({ default: m.GroupSettingsModal })));
import { ChannelInfoModal } from './ChannelInfoModal';
import { SavedChatMenu } from './SavedChatMenu';
import { isDirectMessage, isSavedChannel, isSystemChannel } from '@/utils/channel';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { isAdmin } from '@/utils/role';
import { useVoiceChat } from '@/hooks/useVoiceChat';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { useVoiceStore } from '@/store/voiceStore';

import { UserProfileModal } from '../UserProfileModal';
import { getFileUrl } from '@/api/client';
import { VerifiedBadge } from '@/domains/bots/components/verified-badge';
import { RemoteBadge, SharedBadge } from '@/domains/federation/components/remote-badge';
import { otherServers } from '@/domains/federation/utils/federation';
import { normalizeStatus } from '@/domains/users/utils/status';

/** A header button: a solid hover fill and a colour-only transition, nothing moves or scales. */
const TOPBAR_BUTTON = 'w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg transition-colors duration-[120ms] active:!transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60';
const TOPBAR_QUIET = 'text-muted-foreground hover:bg-hover hover:text-foreground';

interface ChatTopbarProps {
	channel: Channel;
	currentUserId: string;
	/** The in-chat search is open: its bar takes over the whole header. */
	searchOpen: boolean;
	onSearchOpenChange: (open: boolean) => void;
	/** The open search bar (see ChatSearchBar). */
	searchBar?: React.ReactNode;
	/** Scrolls the chat to a message (from the channel info Links tab). */
	onJumpToMessage?: (messageId: string) => void;
}

export const ChatTopbar: React.FC<ChatTopbarProps> = ({
	channel,
	currentUserId: propUserId,
	searchOpen,
	onSearchOpenChange,
	searchBar,
	onJumpToMessage,
}) => {
	const [showSettings, setShowSettings] = useState(false);
	const [showUserProfile, setShowUserProfile] = useState(false);
	const [showChannelInfo, setShowChannelInfo] = useState(false);

	const authUserId = useAuthStore((state) => state.user?.id);
	const currentUserId = authUserId || propUserId;

	// Use reactive channel from store if available
	const liveChannel = useChannelStore(
		(state) => state.channels.find((c) => c.id === channel.id),
	) || channel;

	const isDM = isDirectMessage(liveChannel);
	const isSaved = isSavedChannel(liveChannel);
	const otherMemberId =
		liveChannel.members.find((m) => m !== currentUserId) ||
		liveChannel.members[0] ||
		liveChannel.id;

	const otherStatus = liveChannel.member_statuses?.[otherMemberId] || 'offline';

	// Only show settings icon for admins/owners of group channels
	const canManage = !isDM && !isSaved && isAdmin(liveChannel.user_role);
	// A DM with a bot gets its own menu: clear history, remove the conversation, block.
	const isBotDM = isDM && liveChannel.member_bots?.[otherMemberId] === true;

	const relationships = useAuthStore((state) => state.relationships);
	const incomingRequests = useAuthStore((state) => state.incomingRequests);
	const relationshipAction = useAuthStore((state) => state.relationshipAction);
	const [isSendingFriendReq, setIsSendingFriendReq] = useState(false);

	const outgoingRel = relationships.find((r) => r.to_user_id === otherMemberId);
	const incomingReq = incomingRequests.find((r) => r.from_user_id === otherMemberId);
	const isFriend = outgoingRel?.type === 'friend';
	const isRequested = outgoingRel?.type === 'requested';
	const isBlocked = outgoingRel?.type === 'blocked';
	// A conversation with another server has no calls, whisper or friendships.
	const remoteDomain = liveChannel.federated_domain;
	const sharedWith = otherServers(liveChannel);
	const canAddFriend = isDM && !remoteDomain && otherMemberId !== currentUserId && !isFriend && !isBlocked;

	const isMobile = useMediaQuery('(max-width: 768px)');
	const isRightSidebarOpen = useAppStore((state) => state.isRightSidebarOpen);
	const setRightSidebarOpen = useAppStore((state) => state.setRightSidebarOpen);
	const setActiveChannel = useChannelStore((state) => state.setActiveChannel);

	const { t } = useTranslation();
	const dmSubtitle = t(`status.${normalizeStatus(otherStatus)}`);
	const { startVoice, stopVoice, callsBlocked } = useVoiceChat();
	const isActive = useVoiceStore(
		(state) => state.isActive && state.activeChannelId === liveChannel.id,
	);
	const channelParticipants = useVoiceStore(
		(state) => state.participants[liveChannel.id],
	);
	const participantCount = channelParticipants?.length ?? 0;
	const hasOngoingCall = participantCount > 0;

	const whisperEnabled = useServerFeature('whisper');
	const isWhisperModeActive = useWhisperStore((state) => state.isWhisperModeActive);
	const whisperPeerId = useWhisperStore((state) => state.whisperPeerId);
	const whisperSession = useWhisperStore((state) => state.activeSession);
	const incomingInvite = useWhisperStore((state) => state.incomingInvite);
	const acceptInvite = useWhisperStore((state) => state.acceptInvite);
	const isWhisperActiveHere = isWhisperModeActive && whisperPeerId === otherMemberId;
	const hasSessionForPeer = Boolean(whisperSession && whisperSession.peerId === otherMemberId);
	const hasIncomingInviteForPeer = Boolean(incomingInvite && incomingInvite.initiatorId === otherMemberId);

	return (
		<Profiler id="ChatTopbar" onRender={logProfiler}>
			<div data-chat-header className={cn('desktop-drag flex items-center justify-between gap-1 h-12 border-b border-border shrink-0 relative z-10 bg-background', searchOpen ? 'ps-4 pe-2' : 'px-2 sm:px-4')}>
				{searchOpen && searchBar}
				{/* Hidden rather than unmounted while searching, so the header menus keep their state. */}
				<div className={searchOpen ? 'hidden' : 'contents'}>
					<div className="flex items-center gap-2 min-w-0 flex-1">
						{isMobile && (
							<button
								onClick={() => setActiveChannel(null)}
								className={cn('p-1 -ms-2 rounded-lg transition-colors duration-[120ms] active:!transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60', TOPBAR_QUIET)}
							>
								<IconChevronLeft size={26} className="rtl:rotate-180" />
							</button>
						)}
						<div className="flex items-center gap-3 min-w-0">
							{isDM ? (
								<button
									type="button"
									onClick={() => setShowUserProfile(true)}
									className="flex items-center gap-3 text-start hover:opacity-85 transition min-w-0 cursor-pointer group"
									title={t('topbar.view_profile')}
								>
									<div className="relative shrink-0 pointer-events-none">
										<Avatar
											userId={otherMemberId}
											avatarId={liveChannel.member_avatars?.[otherMemberId]}
											size={30}
										/>
										<div
											className={`absolute -bottom-0.5 -end-0.5 w-3 h-3 rounded-full border-[2px] border-background z-10 ${statusDotClass(otherStatus)}`}
										/>
									</div>
									<div className="flex flex-col min-w-0 pointer-events-none">
										<div className="flex min-w-0 items-center gap-1.5">
											<div className="min-w-0 truncate text-[15px] font-bold text-foreground leading-tight">
												<EmojiText text={getChannelDisplayName(liveChannel, currentUserId)} em={1.25} />
											</div>
											{liveChannel.member_verified?.[otherMemberId] && <VerifiedBadge className="text-[15px]" />}
										</div>
										<div className="text-[12px] text-muted-foreground leading-tight mt-0.5 truncate">
											{remoteDomain ? <RemoteBadge domain={remoteDomain} /> : dmSubtitle}
										</div>
									</div>
								</button>
							) : isSaved ? (
								<div className="pointer-events-none flex min-w-0 items-center gap-3">
									<SavedAvatar size={30} />
									<div className="truncate text-[15px] font-bold leading-tight text-foreground">
										{t('savedMessages.title')}
									</div>
								</div>
							) : (
								<button
									type="button"
									onClick={() => setShowChannelInfo(true)}
									className="flex items-center gap-3 text-start hover:opacity-85 transition min-w-0 cursor-pointer group"
									title={t('topbar.view_channel_info')}
								>
									{liveChannel.avatar_id ? (
										<div className="w-[30px] h-[30px] rounded-full overflow-hidden bg-secondary border border-border/40 shrink-0 pointer-events-none">
											<img
												src={getFileUrl(liveChannel.avatar_id)}
												alt={liveChannel.name}
												className="w-full h-full object-cover"
												draggable={false}
											/>
										</div>
									) : (
										<ChannelInitialsAvatar id={liveChannel.id} name={liveChannel.name} size={30} />
									)}
									<div className="flex flex-col min-w-0 pointer-events-none">
										<div
											className="text-[15px] font-bold text-foreground leading-tight truncate"
											title={liveChannel.name}
										>
											<EmojiText text={getChannelDisplayName(liveChannel, currentUserId)} em={1.25} />
										</div>
										<div
											className="text-[12px] text-muted-foreground leading-tight truncate max-w-[200px] sm:max-w-xs md:max-w-md mt-0.5"
											// The description is user text: its own direction decides which end truncates and where punctuation sits.
											dir={liveChannel.description ? 'auto' : undefined}
											title={liveChannel.description || undefined}
										>
											{remoteDomain ? (
												<RemoteBadge domain={remoteDomain} className="me-1.5" />
											) : (
												sharedWith.length > 0 && <SharedBadge domains={sharedWith} className="me-1.5" />
											)}
											{liveChannel.description
												? liveChannel.description
												: t('chat.members', { count: liveChannel.members?.length ?? 0 })}
										</div>
									</div>
								</button>
							)}
						</div>
					</div>
					<div className="flex items-center gap-0.5 sm:gap-1.5 text-muted-foreground shrink-0">
						{/* Add Friend button if DM and not friends */}
						{canAddFriend && (
							isRequested ? (
								<div
									className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center text-muted-foreground select-none"
									title={t('topbar.friend_pending')}
								>
									<IconClock size={20} className="text-warning" />
								</div>
							) : incomingReq ? (
								<button
									type="button"
									disabled={isSendingFriendReq}
									onClick={async () => {
										setIsSendingFriendReq(true);
										try {
											await relationshipAction(otherMemberId, 'accept');
										} catch (err) {
											console.error('Failed to accept friend request', err);
										} finally {
											setIsSendingFriendReq(false);
										}
									}}
									className={cn(TOPBAR_BUTTON, 'text-success hover:bg-hover cursor-pointer')}
									title={t('topbar.accept_friend')}
								>
									{isSendingFriendReq ? (
										<IconLoader size={20} className="animate-spin" />
									) : (
										<IconCheck size={20} />
									)}
								</button>
							) : (
								<button
									type="button"
									disabled={isSendingFriendReq}
									onClick={async () => {
										setIsSendingFriendReq(true);
										try {
											await relationshipAction(otherMemberId, 'request');
										} catch (err) {
											console.error('Failed to send friend request', err);
										} finally {
											setIsSendingFriendReq(false);
										}
									}}
									className={cn(TOPBAR_BUTTON, TOPBAR_QUIET, 'cursor-pointer')}
									title={t('topbar.add_friend')}
								>
									{isSendingFriendReq ? (
										<IconLoader size={20} className="animate-spin" />
									) : (
										<IconUserPlus size={20} />
									)}
								</button>
							)
						)}

						<button
							type="button"
							onClick={() => onSearchOpenChange(true)}
							className={cn(TOPBAR_BUTTON, TOPBAR_QUIET, 'cursor-pointer')}
							title={t('topbar.search')}
							aria-label={t('topbar.search')}
							data-testid="chat-search-open"
						>
							<IconSearch size={20} />
						</button>

						{whisperEnabled && isDM && !remoteDomain && otherMemberId !== currentUserId && (
							<button
								type="button"
								data-testid="whisper-topbar-button"
								onClick={async () => {
									if (!isFriend) return;
									if (hasIncomingInviteForPeer && incomingInvite) {
										await acceptInvite(incomingInvite);
										return;
									}
									if (isWhisperActiveHere) {
										useWhisperStore.getState().exitWhisperMode();
										return;
									}
									if (hasSessionForPeer) {
										useWhisperStore.getState().enterWhisperMode(otherMemberId);
										return;
									}
									const peerName = getChannelDisplayName(liveChannel, currentUserId);
									const loaded = await useWhisperStore.getState().loadSessionForPeer(otherMemberId, peerName);
									if (!loaded) {
										useWhisperStore.getState().openStartModal(otherMemberId, peerName);
									}
								}}
								disabled={!isFriend}
								className={`relative ${TOPBAR_BUTTON} cursor-pointer ${
									!isFriend
										? 'opacity-40 cursor-not-allowed text-muted-foreground'
										: hasIncomingInviteForPeer
										? 'bg-primary/20 text-link border border-primary/50 hover:bg-primary/30 shadow-sm'
										: isWhisperActiveHere
										? 'bg-foreground/15 text-foreground border border-foreground/30 hover:bg-foreground/20 shadow-sm'
										: hasSessionForPeer
										? 'text-foreground/90 hover:bg-hover'
										: TOPBAR_QUIET
								}`}
								title={
									!isFriend
										? t('topbar.whisper_need_friend')
										: hasIncomingInviteForPeer
										? t('topbar.whisper_incoming', { name: incomingInvite?.initiatorUsername })
										: isWhisperActiveHere
										? t('topbar.whisper_exit')
										: hasSessionForPeer
										? t('topbar.whisper_enter')
										: t('topbar.whisper_start')
								}
							>
								<IconTheater size={19} />
								{hasIncomingInviteForPeer && (
									<span className="absolute top-1 end-1 w-2 h-2 rounded-full bg-primary ring-2 ring-background" />
								)}
							</button>
						)}

						{isMobile && !isDM && !isSaved && (
							<button
								type="button"
								onClick={() => setRightSidebarOpen(!isRightSidebarOpen)}
								className={cn(TOPBAR_BUTTON, 'cursor-pointer', isRightSidebarOpen ? 'text-link bg-primary/10 hover:bg-hover' : TOPBAR_QUIET)}
								title={t('topbar.show_members')}
							>
								<IconUsers size={20} />
							</button>
						)}

						{isBotDM && (
							// Its place is kept, so the other buttons do not move.
							<Suspense fallback={<span className="h-9 w-9 shrink-0" />}>
								<BotChatMenu channel={liveChannel} botId={otherMemberId} botName={liveChannel.member_names?.[otherMemberId] ?? ''} />
							</Suspense>
						)}

						{isSaved && <SavedChatMenu channel={liveChannel} />}

						{canManage && (
							<button
								type="button"
								onClick={() => setShowSettings(true)}
								className={cn(TOPBAR_BUTTON, TOPBAR_QUIET, 'cursor-pointer')}
								title={t('topbar.channel_settings')}
							>
								<IconSliders size={20} />
							</button>
						)}

						{/* Call Status / Action Button (Clean unboxed icon with color) */}
						{isSaved || isSystemChannel(liveChannel) || sharedWith.length > 0 ? null : isActive ? (
							<button
								type="button"
								onClick={() => stopVoice()}
								className={cn(TOPBAR_BUTTON, 'text-success hover:text-destructive hover:bg-hover cursor-pointer group')}
								title={t('topbar.voice_disconnect')}
							>
								<IconPhoneCall size={18} className="animate-pulse group-hover:hidden" />
								<IconEndCall size={18} className="hidden group-hover:block" />
							</button>
						) : hasOngoingCall ? (
							<button
								type="button"
								onClick={() => startVoice(liveChannel.id)}
								aria-disabled={callsBlocked}
								className={cn(TOPBAR_BUTTON, 'relative text-success hover:bg-hover', callsBlocked ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer')}
								title={callsBlocked ? t('calls.nativeRequiredTitle') : t('topbar.voice_join', { count: participantCount })}
								aria-label={callsBlocked ? t('calls.nativeRequiredTitle') : t('topbar.voice_join', { count: participantCount })}
							>
								<IconPhoneCall size={18} className="animate-pulse" />
	<CountBadge count={participantCount} tone="success" className="absolute -top-1.5 -end-1.5 h-4 min-w-4 border-2 border-background text-[10px]" />
							</button>
						) : (
							<button
								type="button"
								onClick={() => startVoice(liveChannel.id)}
								aria-disabled={callsBlocked}
								className={cn(TOPBAR_BUTTON, TOPBAR_QUIET, callsBlocked ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer')}
								title={callsBlocked ? t('calls.nativeRequiredTitle') : t('topbar.voice_start')}
							>
								<IconPhone size={18} />
							</button>
						)}
					</div>
				</div>

				{showSettings && (
					<Suspense fallback={null}>
						<GroupSettingsModal
							channel={liveChannel}
							onClose={() => setShowSettings(false)}
						/>
					</Suspense>
				)}

				{showUserProfile && (
					<UserProfileModal
						userId={otherMemberId}
						dmChannel={liveChannel}
						open={showUserProfile}
						onOpenChange={setShowUserProfile}
						onSearchInChat={() => onSearchOpenChange(true)}
						onJumpToMessage={onJumpToMessage}
					/>
				)}

				{showChannelInfo && (
					<ChannelInfoModal
						channel={liveChannel}
						open={showChannelInfo}
						onOpenChange={setShowChannelInfo}
						onOpenSettings={() => setShowSettings(true)}
						onJumpToMessage={onJumpToMessage}
					/>
				)}
			</div>
		</Profiler>
	);
};

(ChatTopbar as any).whyDidYouRender = true;
