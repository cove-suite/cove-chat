import { apiClient, request } from '@/api/client';
import type { ContactDetails } from '../utils/contact';

export const contactDetailsKey = ['me', 'contact-details'] as const;

/** The caller's private phone and email (empty strings when none are saved). Only their owner can read them. */
export const apiGetContactDetails = () => request<ContactDetails>(apiClient.get('/api/me/contact-details'));

/** Replaces the private details; an empty field removes it. Rejects with a 400 `contact_details_invalid` for a bad value. */
export const apiPutContactDetails = (d: ContactDetails) => request<ContactDetails>(apiClient.put('/api/me/contact-details', d));
