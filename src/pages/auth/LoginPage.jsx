import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore.js';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { FormField, Input } from '../../components/ui/Field.jsx';
import { PayMeLogo, DeveloperLogo } from '../../components/brand/Logo.jsx';

export function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="flex min-h-screen bg-app">
      <div className="flex w-full flex-col items-center justify-center px-6 py-10 lg:w-[52%]">
        <div className="w-full max-w-[420px]">
          <div className="mb-7 flex items-center justify-between">
            <PayMeLogo size={36} />
            <div className="flex items-center gap-2 text-helper text-muted">
              <span>by</span>
              <DeveloperLogo height={20} />
            </div>
          </div>
          <h1 className="text-page-title text-ink">{title}</h1>
          {subtitle && <p className="mt-1 text-body text-subtle">{subtitle}</p>}
          <div className="mt-6">{children}</div>
          {footer && <div className="mt-5 text-body text-subtle">{footer}</div>}
        </div>
        <p className="mt-10 text-helper text-muted">
          Works fully offline · Your data stays on this computer
        </p>
      </div>

      <div className="relative hidden flex-1 overflow-hidden border-l border-line bg-sidebar lg:flex">
        <div
          className="absolute inset-0 opacity-70"
          style={{
            background:
              'radial-gradient(600px circle at 30% 20%, rgba(59,130,246,0.18), transparent 55%), radial-gradient(500px circle at 80% 85%, rgba(37,99,235,0.12), transparent 50%)',
          }}
          aria-hidden="true"
        />
        <div className="relative z-10 flex flex-col justify-between p-10">
          <div className="flex items-center gap-2 text-label text-subtle">
            <LockKeyhole size={14} className="text-primary" aria-hidden="true" />
            Secure local authentication
          </div>
          <div className="max-w-[360px]">
            <p className="text-section-title text-ink">Invoices, payments and inventory — all on your machine.</p>
            <p className="mt-3 text-body text-subtle">
              No account, no cloud sync, no internet required. PayMe keeps your business data in a local
              PostgreSQL database that you control.
            </p>
          </div>
          <div className="flex items-center gap-2 text-helper text-muted">
            <span>PayMe</span>
            <span aria-hidden="true">·</span>
            <span>MIT licensed</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const login = useAuthStore((state) => state.login);
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await login(username.trim(), password);
      navigate(user.mustChangePassword ? '/change-password' : '/', { replace: true });
    } catch (err) {
      setError(err.message || 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to your local PayMe workspace."
      footer={
        <Link to="/forgot-password" className="font-medium text-primary hover:underline">
          Forgot password?
        </Link>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert type="error">{error}</Alert>}
        <FormField label="Username" htmlFor="username">
          <div className="relative">
            <UserRound
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <Input
              id="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              autoFocus
              placeholder="your.username"
              className="pl-9"
            />
          </div>
        </FormField>
        <FormField label="Password" htmlFor="password">
          <div className="relative">
            <LockKeyhole
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
              className="px-9"
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </FormField>
        <Button type="submit" loading={submitting} className="w-full">
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}
