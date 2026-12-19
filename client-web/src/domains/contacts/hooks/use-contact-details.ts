import { useQuery, useQueryClient } from '@tanstack/react-query';

import { apiGetContactDetails, apiPutContactDetails, contactDetailsKey } from '../api/contact-details.api';
import type { ContactDetails } from '../utils/contact';

/** The signed-in person's saved phone and email; `enabled` waits until a dialog actually needs them. */
export function useContactDetails(enabled = true) {
	return useQuery({ queryKey: contactDetailsKey, queryFn: apiGetContactDetails, enabled, staleTime: 30_000 });
}

/** Saves the details and keeps the cached copy in step. */
export function useSaveContactDetails() {
	const qc = useQueryClient();
	return async (d: ContactDetails): Promise<ContactDetails> => {
		const saved = await apiPutContactDetails(d);
		qc.setQueryData(contactDetailsKey, saved);
		return saved;
	};
}
