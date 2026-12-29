import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuthStore, useAppStore } from './store/store';
import LoginPage    from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import AppPage      from './pages/AppPage';
import ServerSelectionPage from './pages/ServerSelectionPage';
import { setApiBaseUrl } from './api/client';
import { isWails } from './utils/wails';
import LoadingScreen from './components/ui/LoadingScreen';
import { DesktopTitleBar } from './components/desktop/desktop-titlebar';
import { UpdateSync } from './domains/desktop/components/update-sync';
import { LockScreen } from './domains/security/components/lock-screen';
import { useAutoLock } from './domains/security/hooks/use-auto-lock';
import { useLockStore } from './domains/security/store/lock.store';
import { ThemePreviewBar } from './domains/themes/components/theme-preview-bar';
import { getThemeEngine } from './domains/themes/utils/theme-engine';
import { definitionFor } from './domains/themes/utils/theme-settings';
import { ProtectionGate } from './domains/sign-in/components/protection-gate';
import { lazySignIn } from './domains/sign-in/lazy';
import { lazyApps } from './domains/apps/lazy';

/** Redirect to /login when unauthenticated */
function RequireAuth({ children }: { children: React.ReactNode }) {
  const isAuthLoading = useAuthStore(state => state.isAuthLoading)
  const user = useAuthStore(state => state.user);
  const location = useLocation();

  if (isAuthLoading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  return <>{children}</>;
}

/** Redirect to app when already authenticated */
function RequireGuest({ children }: { children: React.ReactNode }) {
  const isAuthLoading = useAuthStore(state => state.isAuthLoading);
  const user = useAuthStore((state) => state.user);
  const location = useLocation();

  if (isAuthLoading) return <LoadingScreen />;
  // An invite link opened while signed out comes back after sign-in or sign-up.
  if (user) {
    // Connecting a provider that failed comes back here while signed in.
    const ssoError = new URLSearchParams(location.search).get('sso_error');
    if (ssoError) void import('./domains/sign-in/utils/toast-sso-error').then((m) => m.toastSsoError(ssoError));
    return <Navigate to={postAuthTarget(location.state)} replace />;
  }
  return <>{children}</>;
}

import NotFoundPage from './pages/NotFoundPage';
import { postAuthTarget } from './lib/post-auth-target';

/** A link to a chat (/c/...): everything about it loads only for someone who opened one. */
const LinkRoute = React.lazy(() => import('./domains/links/components/link-route'));

const ConnectAppPage = lazyApps(() => import('./domains/apps/components/connect-app-page'));

function AppContent() {
  const lock = useLockStore(state => state.status);
  useAutoLock();
  // Unread messages put a red dot on the browser tab's icon until everything is read (Slack/Discord style).
  // Loaded on demand: it is not needed for the first paint, and the entry chunk has a size budget.
  React.useEffect(() => {
    let stop: (() => void) | undefined;
    let unmounted = false;
    void import('./utils/tab-notify').then((m) => {
      if (!unmounted) stop = m.initTabNotifications();
    });
    return () => {
      unmounted = true;
      stop?.();
    };
  }, []);
  const mode = useAppStore(state => state.mode);
  const themeId = useAppStore(state => state.themeId);
  const customTheme = useAppStore(state => state.customTheme);
  const [isWailsReady, setIsWailsReady] = React.useState(false);
  const [shouldConnect, setShouldConnect] = React.useState(false);

  // The single place a theme reaches the DOM: tokens as inline custom properties plus the dark/light class.
  useEffect(() => {
    getThemeEngine().apply(definitionFor(themeId, customTheme), mode);
  }, [mode, themeId, customTheme]);

  useEffect(() => {
    let unmounted = false;

    const init = async () => {
      try {
        const timeoutPromise = new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error('Auth initialization timeout')), 6000)
        );

        const initPromise = (async () => {
          if (isWails()) {
            // A passcode-locked shell cannot hand out the session yet: show the lock screen instead of signing in.
            const lockStatus = await useLockStore.getState().refresh();
            if (lockStatus.enabled && lockStatus.locked) {
              useAuthStore.setState({ isAuthLoading: false });
              return;
            }
            try {
              const wails = (window as any).go?.main?.App;
              const savedUrl = await wails?.GetServerURL?.();
              if (savedUrl) {
                setApiBaseUrl(savedUrl);
                void useAuthStore.getState().initAuth().catch((e) => console.warn("initAuth failed", e));
              } else {
                setShouldConnect(true);
                useAuthStore.setState({ isAuthLoading: false });
              }
            } catch (err) {
              console.error('Wails server URL check failed:', err);
              setShouldConnect(true);
              useAuthStore.setState({ isAuthLoading: false });
            }
          } else {
            // Not awaited: initAuth shows a returning user the app from what this device already has and verifies the
            // session in the background (it clears isAuthLoading itself). Waiting for the server's answer here put a
            // slow /api/me behind the "Connecting" screen and its Retry button.
            void useAuthStore.getState().initAuth().catch((e) => console.warn("initAuth failed", e));
          }
        })();

        await Promise.race([initPromise, timeoutPromise]);
      } catch (err) {
        console.warn('App init timed out or encountered an error, unblocking:', err);
        useAuthStore.setState({ isAuthLoading: false });
      } finally {
        if (!unmounted) {
          setIsWailsReady(true);
        }
      }
    };

    init();
    
    const handleUrlChanged = () => {
      setShouldConnect(false);
    };

    const handleUnauthorized = () => {
      useAuthStore.getState().logout();
    };

    window.addEventListener('api:url_changed', handleUrlChanged);
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => {
      unmounted = true;
      window.removeEventListener('api:url_changed', handleUrlChanged);
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, []);

  if (!isWailsReady) return <LoadingScreen />;
  if (lock.enabled && lock.locked) return <LockScreen />;

  return (
    <BrowserRouter>
      {shouldConnect && <Navigate to="/connect" replace />}
      <ThemePreviewBar />
      <Routes>
        {/* Public routes */}
        <Route path="/connect"  element={<ServerSelectionPage />} />
        <Route path="/login"    element={<RequireGuest><LoginPage /></RequireGuest>} />
        <Route path="/register" element={<RequireGuest><RegisterPage /></RequireGuest>} />

        {/* Support legacy /join/ paths which AppPage handles internally */}
        <Route path="/join/*" element={
          <RequireAuth>
            <ProtectionGate><AppPage /></ProtectionGate>
          </RequireAuth>
        } />

        {/* An app asks an admin to connect it. Web only: apps on other servers open it in a browser. */}
        {!isWails() && <Route path="/connect/app" element={<React.Suspense fallback={<LoadingScreen />}><ConnectAppPage /></React.Suspense>} />}
        <Route path="/c/*" element={<React.Suspense fallback={<LoadingScreen />}><LinkRoute /></React.Suspense>} />

        {/* Main app shell */}
        <Route path="/" element={
          <RequireAuth>
            <ProtectionGate><AppPage /></ProtectionGate>
          </RequireAuth>
        } />

        {/* Catch-all 404 */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}

const AppSignInPage = lazySignIn(() => import('./domains/sign-in/components/app-sign-in-page'));

/** Root component; the desktop shell adds its own title bar above the routed app. */
export default function App() {
  // Outside the app on purpose: this page must not start, use or change the browser's own session.
  if (!isWails() && /^\/app-sign-in\/?$/.test(window.location.pathname)) {
    return (
      <React.Suspense fallback={<LoadingScreen />}>
        <AppSignInPage />
      </React.Suspense>
    );
  }
  return (
    <>
      {isWails() && <DesktopTitleBar />}
      <AppContent />
      {isWails() && <UpdateSync />}
    </>
  );
}
