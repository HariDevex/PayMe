import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Database, HardDrive, ShieldCheck, UserRound } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader.jsx';
import { Card, CardTitle } from '../components/ui/Card.jsx';
import { Alert } from '../components/ui/Alert.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Spinner } from '../components/ui/Spinner.jsx';
import { apiRequest } from '../lib/api.js';
import { useAuthStore } from '../stores/authStore.js';
import { useThemeStore } from '../stores/themeStore.js';
import { DeveloperLogo } from '../components/brand/Logo.jsx';

export function HomePage() {
  const user = useAuthStore((state) => state.user);
  const runtime = useAuthStore((state) => state.runtime);
  const themeMode = useThemeStore((state) => state.mode);
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(null);

  useEffect(() => {
    let active = true;
    apiRequest('/api/health', { auth: false })
      .then((data) => active && setHealth(data))
      .catch((error) => active && setHealthError(error.message));
    return () => {
      active = false;
    };
  }, []);

  return (
    <div>
      <PageHeader
        title={`Welcome, ${user?.fullName || user?.username}`}
        description="Your offline PayMe workspace is set up and ready."
        actions={
          <Link to="/settings">
            <Button variant="secondary">Account settings</Button>
          </Link>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-label text-muted">Company</p>
              <p className="mt-1 truncate text-section-title text-ink">{user?.companyName}</p>
            </div>
            <Building2 size={18} className="text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 text-helper text-subtle">Active company workspace</p>
        </Card>
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-label text-muted">Signed in as</p>
              <p className="mt-1 truncate text-section-title text-ink">{user?.username}</p>
            </div>
            <UserRound size={18} className="text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 text-helper text-subtle">
            {user?.role === 'admin' ? 'Administrator' : 'Standard user'} ·{' '}
            {user?.permissions?.length ?? 0} permissions
          </p>
        </Card>
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-label text-muted">Local database</p>
              <p className="mt-1 text-section-title text-ink">
                {healthError ? 'Unavailable' : health ? 'Connected' : 'Checking…'}
              </p>
            </div>
            {health ? (
              <Database size={18} className="text-success" aria-hidden="true" />
            ) : healthError ? (
              <Database size={18} className="text-danger" aria-hidden="true" />
            ) : (
              <Spinner size={18} />
            )}
          </div>
          <p className="mt-2 text-helper text-subtle">
            {health ? `PostgreSQL ${health.database.version}` : healthError ?? 'Pinging local database'}
          </p>
        </Card>
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-label text-muted">Appearance</p>
              <p className="mt-1 text-section-title capitalize text-ink">{themeMode} theme</p>
            </div>
            <HardDrive size={18} className="text-primary" aria-hidden="true" />
          </div>
          <p className="mt-2 text-helper text-subtle">Change theme from the top bar or Settings</p>
        </Card>
      </div>

      <div className="mt-5 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardTitle>Foundation status</CardTitle>
          <div className="space-y-3">
            <Alert type="success" title="Local services are running">
              Express API, PostgreSQL database, migrations and local authentication are active. No internet
              connection is used.
            </Alert>
            <div className="overflow-hidden rounded-lg border border-line">
              <table className="w-full text-table">
                <thead className="bg-elevated text-left text-label text-subtle">
                  <tr>
                    <th className="h-10 px-3 font-medium">Component</th>
                    <th className="h-10 px-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  <StatusRow label="Application shell" value={`v${runtime?.appVersion ?? '0.1.0'}`} />
                  <StatusRow label="Local API" value="Running on 127.0.0.1" />
                  <StatusRow
                    label="Database schema"
                    value={health ? `PostgreSQL ${health.database.version}` : 'Pending health check'}
                  />
                  <StatusRow label="Authentication" value="Local session · scrypt password hashing" />
                  <StatusRow label="Theme" value={themeMode} />
                </tbody>
              </table>
            </div>
          </div>
        </Card>

        <Card>
          <CardTitle>About PayMe</CardTitle>
          <div className="space-y-3 text-body text-subtle">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-success" aria-hidden="true" />
              <span>100% offline · local PostgreSQL · no registration</span>
            </div>
            <p>
              Business modules (invoices, quotations, customers, suppliers, products, purchases, payments,
              reports and settings) are delivered in the next phases listed in{' '}
              <code className="rounded bg-elevated px-1 py-0.5 text-helper">MASTER_TODO.md</code>.
            </p>
            <div className="rounded-lg border border-line bg-elevated p-3">
              <p className="text-label uppercase tracking-wide text-muted">Developed by</p>
              <div className="mt-2">
                <DeveloperLogo height={28} />
              </div>
            </div>
            <p className="text-helper text-muted">MIT licensed · Free forever</p>
          </div>
        </Card>
      </div>
    </div>
  );
}

function StatusRow({ label, value }) {
  return (
    <tr>
      <td className="h-11 px-3 text-subtle">{label}</td>
      <td className="h-11 px-3 font-medium capitalize text-ink">{value}</td>
    </tr>
  );
}
