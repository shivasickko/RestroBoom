import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { api } from './lib/api';
import type { AuthState } from './types';

// Route-level code splitting so QR diners never download Recharts, POS, or Admin bundles!
const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const BrochurePage = lazy(() => import('./pages/BrochurePage').then((m) => ({ default: m.BrochurePage })));
const DinerPage = lazy(() => import('./pages/DinerPage').then((m) => ({ default: m.DinerPage })));
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const PortalLayout = lazy(() => import('./pages/portal/PortalLayout').then((m) => ({ default: m.PortalLayout })));
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));

export function App() {
  const [path, setPath] = useState(() => window.location.pathname);
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const navigate = useCallback((to: string) => {
    window.history.pushState({}, '', to);
    const nextPath = to.split('?')[0];
    setPath(nextPath);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    // Skip blocking diner QR views on auth check
    api<AuthState>('/api/auth/me')
      .then((res) => setAuth(res))
      .catch(() => setAuth(null))
      .finally(() => setAuthChecked(true));
  }, []);

  const handleLogout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuth(null);
    navigate('/');
  }, [navigate]);

  const renderRoute = () => {
    // Public diner QR route: /r/:slug (loads tiny standalone chunk instantly!)
    if (path.startsWith('/r/')) {
      const slug = path.slice(3).split('/')[0];
      return <DinerPage slug={slug} onNavigate={navigate} />;
    }

    if (path === '/brochure') {
      return <BrochurePage onNavigate={navigate} />;
    }

    if (path === '/login' || path === '/signup') {
      return (
        <LoginPage
          mode={path === '/signup' ? 'signup' : 'login'}
          onNavigate={navigate}
          onSuccess={(state) => {
            setAuth(state);
            if (state.user.role === 'super_admin' && !state.impersonatedBy) {
              navigate('/admin');
            } else {
              navigate('/portal');
            }
          }}
        />
      );
    }

    if (path.startsWith('/admin')) {
      if (!authChecked) return <LoadingScreen />;
      if (!auth || (auth.user.role !== 'super_admin' || auth.impersonatedBy)) {
        return (
          <LoginPage
            mode="login"
            onNavigate={navigate}
            onSuccess={(state) => {
              setAuth(state);
              navigate(state.user.role === 'super_admin' ? '/admin' : '/portal');
            }}
          />
        );
      }
      return <AdminPage auth={auth} onAuthChange={setAuth} onLogout={handleLogout} onNavigate={navigate} />;
    }

    if (path.startsWith('/portal')) {
      if (!authChecked) return <LoadingScreen />;
      if (!auth || !auth.restaurant) {
        return (
          <LoginPage
            mode="login"
            onNavigate={navigate}
            onSuccess={(state) => {
              setAuth(state);
              navigate(state.user.role === 'super_admin' && !state.impersonatedBy ? '/admin' : '/portal');
            }}
          />
        );
      }
      return <PortalLayout auth={auth} onAuthChange={setAuth} onLogout={handleLogout} onNavigate={navigate} />;
    }

    return (
      <LandingPage
        onNavigate={navigate}
        isLoggedIn={Boolean(auth)}
        userRole={auth?.user.role}
      />
    );
  };

  return <Suspense fallback={<LoadingScreen />}>{renderRoute()}</Suspense>;
}

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#fafaf9] p-6">
      <div className="flex flex-col items-center gap-3">
        <div className="w-9 h-9 border-[3px] border-orange-600 border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-semibold text-stone-400 tracking-wide">Loading RestroBoom…</span>
      </div>
    </div>
  );
}

export default App;
