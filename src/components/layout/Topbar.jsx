import { LogOut, Monitor, Moon, Sun } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore.js';
import { useThemeStore } from '../../stores/themeStore.js';
import { DeveloperLogo } from '../brand/Logo.jsx';

const themeOptions = [
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'system', label: 'System', Icon: Monitor },
];

export function Topbar() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const mode = useThemeStore((state) => state.mode);
  const setMode = useThemeStore((state) => state.setMode);

  return (
    <header className="flex h-topbar shrink-0 items-center justify-between gap-4 border-b border-line bg-app px-6">
      <div className="min-w-0">
        <p className="truncate text-card-title text-ink">{user?.companyName || 'PayMe'}</p>
        <p className="truncate text-helper text-muted">
          {user?.fullName || user?.username} · {user?.role === 'admin' ? 'Administrator' : 'Standard user'}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <div
          className="flex items-center rounded-lg border border-line bg-card p-0.5"
          role="group"
          aria-label="Theme"
        >
          {themeOptions.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              title={`${label} theme`}
              aria-label={`${label} theme`}
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
              className={`flex h-7 w-8 items-center justify-center rounded-md transition-colors ${
                mode === value ? 'bg-elevated text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              <Icon size={14} aria-hidden="true" />
            </button>
          ))}
        </div>

        <div className="hidden items-center gap-2 border-l border-line pl-3 md:flex">
          <span className="text-helper text-muted">Dev</span>
          <DeveloperLogo height={20} />
        </div>

        <button
          type="button"
          onClick={logout}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-elevated px-3 text-btn text-subtle transition-colors hover:border-danger/60 hover:text-ink"
        >
          <LogOut size={14} aria-hidden="true" />
          Sign out
        </button>
      </div>
    </header>
  );
}
