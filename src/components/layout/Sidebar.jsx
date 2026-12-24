import { NavLink } from 'react-router-dom';
import { Home, Settings, ShieldCheck } from 'lucide-react';
import { PayMeLogo, DeveloperLogo } from '../brand/Logo.jsx';

const groups = [
  {
    label: 'Workspace',
    items: [{ to: '/', label: 'Home', icon: Home, end: true }],
  },
  {
    label: 'System',
    items: [{ to: '/settings', label: 'Settings', icon: Settings }],
  },
];

export function Sidebar() {
  return (
    <aside className="flex h-full w-sidebar shrink-0 flex-col border-r border-line bg-sidebar">
      <div className="flex h-topbar items-center border-b border-line px-4">
        <PayMeLogo size={32} />
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Main navigation">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
              {group.label}
            </p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) =>
                        `flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-body transition-colors ${
                          isActive
                            ? 'bg-primary/15 font-medium text-ink'
                            : 'text-subtle hover:bg-elevated hover:text-ink'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon size={17} className={isActive ? 'text-primary' : ''} aria-hidden="true" />
                          <span>{item.label}</span>
                          {isActive && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" />}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        <div className="rounded-lg border border-line bg-elevated/60 p-2.5">
          <div className="flex items-center gap-2 text-helper text-subtle">
            <ShieldCheck size={14} className="text-success" aria-hidden="true" />
            Offline-first · local data only
          </div>
        </div>
      </nav>
      <div className="border-t border-line px-4 py-3">
        <p className="mb-1.5 text-[11px] uppercase tracking-wider text-muted">Developed by</p>
        <DeveloperLogo height={22} />
      </div>
    </aside>
  );
}
