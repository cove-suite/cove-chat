import { create } from 'zustand';

/** Set while somebody was sent to the Plugins page from another settings screen. */
export const usePluginsNav = create<{ target: { id?: string } | null }>(() => ({ target: null }));

export const openPlugins = (id?: string) => usePluginsNav.setState({ target: { id } });
export const closePlugins = () => usePluginsNav.setState({ target: null });
