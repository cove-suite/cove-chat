import { create } from 'zustand';

/** Whether the send-SOS dialog is open. The profile menu and Settings > Safety both open it; one place draws it. */
export const useSosDialog = create<{ open: boolean }>(() => ({ open: false }));

export const openSosDialog = () => useSosDialog.setState({ open: true });
export const closeSosDialog = () => useSosDialog.setState({ open: false });
