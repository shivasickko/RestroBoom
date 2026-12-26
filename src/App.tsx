import { useEffect, useState } from 'react';
import { api } from './lib/api';
import type { AuthState } from './types';
import { LandingPage } from './pages/LandingPage';
import { BrochurePage } from './pages/BrochurePage';
import { DinerPage } from './pages/DinerPage';
import { LoginPage } from './pages/LoginPage';
import { PortalLayout } from './pages/portal/PortalLayout';
import { AdminPage } from './pages/AdminPage';

export function App() {
  const [path, setPath] = useState(() => window.location.pathname);
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const navigate = (to: string) => {
    window.history.pushState({}, '', to);
    const nextPath = to.split('?')[0];
    setPath(nextPath);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    api<AuthState>('/api/auth/me')
      .then((res) => setAuth(res))
      .catch(() => setAuth(null))
      .finally(() => setAuthChecked(true));
  }, []);

  const handleLogout = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuth(null);
    navigate('/');
  };

  // Public diner QR route: /r/:slug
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
}

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-50">
      <div className="w-9 h-9 border-4 border-orange-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

export default App;
