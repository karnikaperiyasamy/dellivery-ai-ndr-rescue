import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bot,
  Building2,
  ClipboardCheck,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Package,
  PlugZap,
  Settings,
  ShieldAlert,
  Truck,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

interface HealthStatus {
  database: { backend: string; configured: boolean; ok: boolean };
  ai: { provider: string; configured: boolean; model: string };
  tms: { liveConfigured: boolean; integrationStatus: string };
}

const NAV_ITEMS = [
  { to: '/', label: 'Overview Dashboard', icon: LayoutDashboard, end: true },
  { to: '/shipments', label: 'Shipment Management', icon: Package },
  { to: '/conversations', label: 'AI Conversations', icon: MessageSquare },
  { to: '/agent-monitor', label: 'AI Agent Monitor', icon: Bot },
  { to: '/analytics', label: 'Analytics & Reports', icon: BarChart3 },
  { to: '/tms-monitor', label: 'TMS Integration', icon: PlugZap },
  { to: '/brands', label: 'Brand Configuration', icon: Building2 },
  { to: '/escalations', label: 'Human Queue', icon: ShieldAlert },
  { to: '/evaluation', label: 'Evaluation Center', icon: ClipboardCheck },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Layout({ children }: { children: ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const location = useLocation();

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let active = true;
    apiFetch<HealthStatus>('/api/health', { timeoutMs: 8000, cacheTtlMs: 60_000 })
      .then((res) => {
        if (active) setHealth(res);
      })
      .catch(() => {
        // Non-blocking: sidebar health probe must never freeze initial page render.
      });
    return () => {
      active = false;
    };
  }, []);

  const currentNav = NAV_ITEMS.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));

  const sidebarContent = (
    <div className="flex flex-col h-full bg-navy-900 text-slate-100">
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center">
            <Truck className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          </div>
          <div>
            <p className="font-bold text-sm tracking-tight text-white leading-tight">Dellivery AI</p>
            <p className="text-[11px] text-slate-300 leading-tight">NDR Rescue Platform</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-300 hover:bg-white/10"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Primary" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                  isActive
                    ? 'bg-white/15 text-white border-l-2 border-emerald-400'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white border-l-2 border-transparent'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-2 text-[11px]">
        <div className="flex items-center justify-between text-slate-300">
          <span className="flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            Database
          </span>
          <span className={health?.database.ok ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
            {health?.database.configured ? (health.database.ok ? 'Connected' : 'Unavailable') : 'Preview'}
          </span>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span>AI Engine</span>
          <span className={health?.ai.configured ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
            {health?.ai.configured ? 'Configured' : 'Fallback'}
          </span>
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span>TMS Status</span>
          <span className={health?.tms.liveConfigured ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
            {health?.tms.liveConfigured ? 'Configured' : 'Pending'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-surface-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 left-0 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-navy-950/60" onClick={() => setDrawerOpen(false)} />
          <div className="relative w-72 max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
                {currentNav?.label ?? (location.pathname.startsWith('/shipments/') ? 'Shipment Details' : 'Dellivery AI')}
              </h1>
              <p className="hidden sm:block text-xs text-slate-500">Recover More Deliveries. Reduce Unnecessary Returns.</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {health && (!health.database.configured || !health.tms.liveConfigured) && (
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium">
                Sandbox Preview · External creds pending
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-navy-900 text-white text-xs font-medium">
              Ops Console
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
