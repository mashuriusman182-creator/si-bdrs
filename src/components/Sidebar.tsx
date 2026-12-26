import {
  ArrowRightFromLine,
  ClipboardList,
  Database,
  Droplets,
  FileBarChart2,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  RotateCcw,
  ShieldCheck,
  TestTube2,
  Thermometer,
  X,
} from 'lucide-react';
import { staffRoleLabel, type ActiveTab, type StaffProfile } from '../types/bloodBank';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  isAdmin: boolean;
  profile: StaffProfile | null;
  pendingRequestsCount: number;
  lowStockAlertCount: number;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: {
  id: ActiveTab;
  label: string;
  icon: typeof LayoutDashboard;
  superAdminOnly?: boolean;
}[] = [
  { id: 'ringkasan', label: 'Ringkasan', icon: LayoutDashboard },
  { id: 'stok', label: 'Manajemen Stok', icon: Droplets },
  { id: 'input_data', label: 'Input Data', icon: Database },
  { id: 'permintaan', label: 'Permintaan Ruangan', icon: ClipboardList },
  { id: 'crossmatch', label: 'Crossmatch', icon: FlaskConical },
  { id: 'pengeluaran', label: 'Pengeluaran Darah', icon: ArrowRightFromLine },
  { id: 'pembatalan', label: 'Pembatalan Darah', icon: RotateCcw },
  { id: 'reagensia', label: 'Reagensia', icon: TestTube2 },
  { id: 'laporan', label: 'Laporan', icon: FileBarChart2 },
  { id: 'suhu', label: 'Log Suhu Alat', icon: Thermometer },
  { id: 'admin', label: 'Admin', icon: ShieldCheck, superAdminOnly: true },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  isAdmin,
  profile,
  pendingRequestsCount,
  lowStockAlertCount,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const visibleItems = NAV_ITEMS.filter((item) => !item.superAdminOnly || isAdmin);

  const navContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64">
      {/* Brand Header */}
      <div className="h-16 px-5 bg-yellow-300 border-b border-yellow-400 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
            <Droplets className="w-4 h-4" />
          </div>
          <span className="text-sm font-bold text-red-600 truncate whitespace-nowrap">
            Bank Darah RS Tiara Bekasi
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 text-red-700 hover:text-red-900 rounded-md"
          aria-label="Tutup menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Menu utama">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const badgeCount =
            item.id === 'permintaan'
              ? pendingRequestsCount
              : item.id === 'stok'
                ? lowStockAlertCount
                : 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-red-50 text-red-800 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-red-700' : 'text-slate-400'}`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {badgeCount > 0 && (
                <span
                  className={`font-mono tabular-nums text-xs ${
                    item.id === 'permintaan' ? 'text-red-700 font-semibold' : 'text-amber-700'
                  }`}
                >
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-4 border-t border-slate-200 shrink-0">
        <div className="mb-3 min-w-0">
          <p className="text-sm font-medium text-slate-900 truncate">
            {profile?.displayName || 'Petugas UTDRS'}
          </p>
          <p className="text-xs text-slate-500 truncate">
            {staffRoleLabel(profile?.role).toUpperCase()} · {profile?.unit || 'UTDRS'}
          </p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Keluar
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:flex shrink-0 h-screen sticky top-0">{navContent}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{navContent}</div>
        </div>
      )}
    </>
  );
}
