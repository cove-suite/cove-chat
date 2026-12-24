import { useReportJump } from '@/domains/reports/store/report-jump.store';
import { useChannelStore } from '@/store/store';
import type { Channel } from '@/types/api';

/** Opens the chat and scrolls to the message. */
export function goToMessage(channel: Channel, messageId: string) {
	useChannelStore.getState().setActiveChannel(channel);
	useReportJump.getState().jump(channel.id, messageId);
}
