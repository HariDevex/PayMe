import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Monitor, Moon, Sun } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader.jsx';
import { Card, CardTitle } from '../components/ui/Card.jsx';
import { FormField, Input } from '../components/ui/Field.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Alert } from '../components/ui/Alert.jsx';
import { apiRequest } from '../lib/api.js';
import { useAuthStore } from '../stores/authStore.js';
import { useThemeStore } from '../stores/themeStore.js';
import { toast } from '../stores/toastStore.js';
import { DeveloperLogo } from '../components/brand/Logo.jsx';

export function SettingsPage() {
  const user = useAuthStore((state) => state.user);
  const runtime = useAuthStore((state) => state.runtime);
  const themeMode = useThemeStore((state) => state.mode);
  const setMode = useThemeStore((state) => state.setMode);
  const navigate = useNavigate();

  return (
    <div className="max-w-[960px]">
      <PageHeader title="Settings" description="Manage your local account, appearance and application info." />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Account</CardTitle>
          <dl className="space-y-2.5 text-body">
            <InfoRow label="Username" value={user?.username} />
            <InfoRow label="Full name" value={user?.fullName || '—'} />
            <InfoRow label="Email" value={user?.email || '—'} />
            <InfoRow label="Role" value={user?.role === 'admin' ? 'Administrator' : 'Standard user'} />
            <InfoRow label="Company" value={user?.companyName || '—'} />
          </dl>
        </Card>

        <AccountPasswordCard onDone={() => navigate('/login', { replace: true })} />

        <Card>
          <CardTitle>Appearance</CardTitle>
          <p className="mb-3 text-body text-subtle">Choose how PayMe looks on this computer.</p>
          <div className="grid grid-cols-3 gap-2">
            {[
              { value: 'dark', label: 'Dark', Icon: Moon },
              { value: 'light', label: 'Light', Icon: Sun },
              { value: 'system', label: 'System', Icon: Monitor },
            ].map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setMode(value)}
                aria-pressed={themeMode === value}
                className={`flex h-[74px] flex-col items-center justify-center gap-1.5 rounded-lg border text-body transition-colors ${
                  themeMode === value
                    ? 'border-primary bg-primary/10 text-ink'
                    : 'border-line bg-elevated text-subtle hover:border-muted hover:text-ink'
                }`}
              >
                <Icon size={18} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </Card>

        <Card>
          <CardTitle>About</CardTitle>
          <dl className="space-y-2.5 text-body">
            <InfoRow label="Application" value={`PayMe v${runtime?.appVersion ?? '0.1.0'}`} />
            <InfoRow label="License" value="MIT — free forever" />
            <InfoRow label="Mode" value="100% offline, local data" />
            <InfoRow label="Platform" value={runtime?.platform ?? 'desktop'} />
          </dl>
          <div className="mt-4 rounded-lg border border-line bg-elevated p-3">
            <p className="text-label uppercase tracking-wide text-muted">Developer</p>
            <div className="mt-2">
              <DeveloperLogo height={28} />
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line pb-2 last:border-0 last:pb-0">
      <dt className="text-subtle">{label}</dt>
      <dd className="truncate font-medium text-ink">{value}</dd>
    </div>
  );
}

function AccountPasswordCard({ onDone }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 8) return setError('New password must be at least 8 characters.');
    if (newPassword !== confirmPassword) return setError('New passwords do not match.');
    setLoading(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      useAuthStore.setState({ user: null, status: 'unauthenticated' });
      toast({ type: 'success', title: 'Password changed', message: 'Sign in again with your new password.' });
      onDone();
    } catch (err) {
      setError(err.message || 'Unable to change password');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardTitle
        action={<KeyRound size={16} className="text-muted" aria-hidden="true" />}
      >
        Change password
      </CardTitle>
      <form onSubmit={onSubmit} className="space-y-3" noValidate>
        {error && <Alert type="error">{error}</Alert>}
        <FormField label="Current password" htmlFor="settings-current">
          <Input
            id="settings-current"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
          />
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="New password" htmlFor="settings-new">
            <Input
              id="settings-new"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </FormField>
          <FormField label="Confirm password" htmlFor="settings-confirm">
            <Input
              id="settings-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </FormField>
        </div>
        <Button type="submit" loading={loading}>
          Update password
        </Button>
      </form>
    </Card>
  );
}
