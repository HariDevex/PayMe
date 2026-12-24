import { useEffect } from 'react';
import { HashRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuthStore } from './stores/authStore.js';
import { useThemeStore } from './stores/themeStore.js';
import { LoadingScreen } from './components/ui/Spinner.jsx';
import { Alert } from './components/ui/Alert.jsx';
import { Button } from './components/ui/Button.jsx';
import { AppLayout } from './components/layout/AppLayout.jsx';
import { LoginPage } from './pages/auth/LoginPage.jsx';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage.jsx';
import { ChangePasswordPage } from './pages/auth/ChangePasswordPage.jsx';
import { SetupPage } from './pages/SetupPage.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';

function RequireAuth() {
  const status = useAuthStore((state) => state.status);
  const location = useLocation();
  if (status === 'setup') return <Navigate to="/setup" replace />;
  if (status === 'unauthenticated') return <Navigate to="/login" replace state={{ from: location }} />;
  if (status === 'must-change-password') return <Navigate to="/change-password" replace />;
  return <Outlet />;
}

function PublicOnly({ allowMustChange = false, children }) {
  const status = useAuthStore((state) => state.status);
  if (status === 'setup') return <Navigate to="/setup" replace />;
  if (status === 'authenticated') return <Navigate to="/" replace />;
  if (status === 'must-change-password' && !allowMustChange) {
    return <Navigate to="/change-password" replace />;
  }
  return children;
}

function MustChangeOnly({ children }) {
  const status = useAuthStore((state) => state.status);
  if (status === 'setup') return <Navigate to="/setup" replace />;
  if (status === 'unauthenticated') return <Navigate to="/login" replace />;
  if (status === 'authenticated') return <Navigate to="/" replace />;
  return children;
}

function SetupRoute() {
  const status = useAuthStore((state) => state.status);
  if (status === 'setup') return <SetupPage />;
  if (status === 'authenticated' || status === 'must-change-password') return <Navigate to="/" replace />;
  if (status === 'unauthenticated') return <Navigate to="/login" replace />;
  return null;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/setup" element={<SetupRoute />} />
      <Route
        path="/login"
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <PublicOnly>
            <ForgotPasswordPage />
          </PublicOnly>
        }
      />
      <Route
        path="/change-password"
        element={
          <MustChangeOnly>
            <ChangePasswordPage />
          </MustChangeOnly>
        }
      />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  const status = useAuthStore((state) => state.status);
  const error = useAuthStore((state) => state.error);

  useEffect(() => {
    useAuthStore.getState().init();
    useThemeStore.getState().syncSystem();
    const onUnauthorized = () => useAuthStore.getState().handleUnauthorized();
    window.addEventListener('payme:unauthorized', onUnauthorized);
    return () => window.removeEventListener('payme:unauthorized', onUnauthorized);
  }, []);

  if (status === 'loading') return <LoadingScreen />;

  if (status === 'error') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-app px-6">
        <div className="surface w-full max-w-[460px] p-6">
          <h1 className="text-section-title text-ink">PayMe could not start</h1>
          <Alert type="error" className="mt-3">
            {error || 'The local service is not responding.'}
          </Alert>
          <Button className="mt-4" onClick={() => useAuthStore.getState().init()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  );
}
