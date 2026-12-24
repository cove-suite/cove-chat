import { useServerCapabilities } from '@/domains/system/api/use-server-capabilities';

export function useTwoFactorSupported(): boolean {
	return useServerCapabilities().supports('two_factor');
}
