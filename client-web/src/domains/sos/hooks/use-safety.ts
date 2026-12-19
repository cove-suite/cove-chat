import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';
import {
	apiAcceptRequest,
	apiAddContact,
	apiDeclineRequest,
	apiGetContacts,
	apiGetRequests,
	apiGetSettings,
	apiPutSettings,
	apiRemoveContact,
	apiStopBeingContact,
	safetyKeys,
} from '../api/sos.api';
import type { SafetySettings } from '../utils/sos-core';

/** Whether this server has SOS switched on. Every entry point of the feature goes through this one flag. */
export function useSosSupported(): boolean {
	return useServerCapabilities().supports('sos');
}

export function useSafetyContacts(enabled = true) {
	return useQuery({ queryKey: safetyKeys.contacts, queryFn: apiGetContacts, enabled, staleTime: 30_000 });
}

export function useSafetyRequests(enabled = true) {
	return useQuery({ queryKey: safetyKeys.requests, queryFn: apiGetRequests, enabled, staleTime: 30_000 });
}

export function useSafetySettings(enabled = true) {
	return useQuery({ queryKey: safetyKeys.settings, queryFn: apiGetSettings, enabled, staleTime: 30_000 });
}

/** The four changes people make to their emergency contacts and requests; each refreshes both lists. */
export function useSafetyActions() {
	const qc = useQueryClient();
	const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: safetyKeys.contacts }), qc.invalidateQueries({ queryKey: safetyKeys.requests })]);
	return {
		add: useMutation({ mutationFn: apiAddContact, onSuccess: refresh }),
		remove: useMutation({ mutationFn: apiRemoveContact, onSuccess: refresh }),
		accept: useMutation({ mutationFn: apiAcceptRequest, onSuccess: refresh }),
		decline: useMutation({ mutationFn: apiDeclineRequest, onSuccess: refresh }),
		stop: useMutation({ mutationFn: apiStopBeingContact, onSuccess: refresh }),
		saveSettings: useMutation({
			mutationFn: (s: SafetySettings) => apiPutSettings(s),
			onSuccess: (saved) => qc.setQueryData(safetyKeys.settings, saved),
		}),
	};
}

/** How many people are waiting for my answer, for the badge on Settings > Safety. 0 while SOS is off. */
export function usePendingSafetyRequests(): number {
	const supported = useSosSupported();
	const q = useSafetyRequests(supported);
	return supported ? (q.data ?? []).filter((r) => r.status === 'waiting').length : 0;
}
