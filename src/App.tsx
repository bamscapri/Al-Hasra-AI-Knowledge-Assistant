import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  ClipboardList,
  Database,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Settings,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import {
  apiFetch,
  getPreviewPerspective,
  setAuthToken,
  setPreviewPerspective,
} from './lib/api.ts';
import {
  USER_ROLES,
  type AppNavPage,
  type UserProfile,
  type UserRole,
} from './shared/types.ts';
import { ROLE_CAPABILITIES } from './shared/rbac.ts';
import { AlHasraLogo } from './components/AlHasraLogo.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ChatbotView } from './components/ChatbotView.tsx';
import { KnowledgeBaseView } from './components/KnowledgeBaseView.tsx';
import { DocumentsView } from './components/DocumentsView.tsx';
import { InstitutionsView } from './components/InstitutionsView.tsx';
import { UsersView } from './components/UsersView.tsx';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { AuditLogView } from './components/AuditLogView.tsx';
import { SupabaseSyncView } from './components/SupabaseSyncView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { DocumentViewerDrawer } from './components/DocumentViewerDrawer.tsx';
import { AccountModal } from './components/AccountModal.tsx';

interface NavItem {
  id: AppNavPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  isVisible: (role: UserRole) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, isVisible: () => true },
  { id: 'chatbot', label: 'AI Chatbot', icon: MessageSquareText, isVisible: () => true },
  { id: 'knowledge-base', label: 'Knowledge Base', icon: BookOpen, isVisible: () => true },
  { id: 'documents', label: 'Manajemen Dokumen', icon: FileText, isVisible: () => true },
  { id: 'institutions', label: 'Manajemen Lembaga', icon: Building2, isVisible: () => true },
  {
    id: 'users',
    label: 'Manajemen Pengguna',
    icon: Users,
    isVisible: (r) => ROLE_CAPABILITIES[r].canManageUsers || r === 'Pengurus Yayasan',
  },
  {
    id: 'analytics',
    label: 'Analytics',
    icon: BarChart3,
    isVisible: (r) => ROLE_CAPABILITIES[r].canViewAnalytics,
  },
  {
    id: 'audit-log',
    label: 'Audit Log',
    icon: ClipboardList,
    isVisible: (r) => ROLE_CAPABILITIES[r].canViewAuditLogs,
  },
  {
    id: 'supabase-sync',
    label: 'Sinkronisasi Supabase',
    icon: Database,
    isVisible: (r) => ROLE_CAPABILITIES[r].canManageSettings,
  },
  { id: 'settings', label: 'Pengaturan', icon: Settings, isVisible: () => true },
];

export default function App() {
  const [bootstrapped, setBootstrapped] = useState<boolean | null>(null);
  const [apiWarning, setApiWarning] = useState<string | null>(null);
  const [realUser, setRealUser] = useState<UserProfile | null>(null);
  const [effectiveUser, setEffectiveUser] = useState<UserProfile | null>(null);
  const [activePage, setActivePage] = useState<AppNavPage>('dashboard');
  const [quickPrompt, setQuickPrompt] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);

  // State pratinjau dokumen drawer
  const [viewerDocId, setViewerDocId] = useState<string | null>(null);
  const [viewerExcerpt, setViewerExcerpt] = useState<string | undefined>(undefined);

  const checkServerStatus = async () => {
    setApiWarning(null);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const res = await apiFetch<{ bootstrapped: boolean }>('/api/auth/status');
        setBootstrapped(res.bootstrapped);
        setApiWarning(null);
        return;
      } catch (err) {
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 900));
          continue;
        }
        setBootstrapped((prev) => (prev === null ? true : prev));
        setApiWarning(
          err instanceof Error
            ? err.message
            : 'Server API belum merespons. Silakan muat ulang halaman.',
        );
      }
    }
  };

  useEffect(() => {
    void checkServerStatus();
  }, []);

  const handleAuthenticated = (user: UserProfile, token: string) => {
    setAuthToken(token);
    setRealUser(user);
    setEffectiveUser(user);
    setBootstrapped(true);
    setActivePage('dashboard');
  };

  const handleLogout = () => {
    setAuthToken(null);
    setRealUser(null);
    setEffectiveUser(null);
    setActivePage('dashboard');
  };

  const handlePreviewChange = async (nextRole: string) => {
    if (!realUser || !ROLE_CAPABILITIES[realUser.role].canPreviewRoles) return;
    if (nextRole === 'self') {
      setPreviewPerspective(null, null);
      setEffectiveUser(realUser);
    } else {
      const targetInst =
        nextRole === 'Kepala Sekolah'
          ? 'smp'
          : nextRole === 'Pengelola Islamic Center'
            ? 'islamic-center'
            : nextRole === 'Guru'
              ? 'sma'
              : 'yayasan';
      setPreviewPerspective(nextRole as UserRole, targetInst);
      setEffectiveUser({
        ...realUser,
        role: nextRole as UserRole,
        institutionId: targetInst,
      });
    }
    // Pastikan halaman aktif tetap dapat diakses peran yang dipilih
    const currentNav = NAV_ITEMS.find((n) => n.id === activePage);
    const activeRole = nextRole === 'self' ? realUser.role : (nextRole as UserRole);
    if (currentNav && !currentNav.isVisible(activeRole)) {
      setActivePage('dashboard');
    }
  };

  const handleOpenDocument = (documentId: string, excerpt?: string) => {
    setViewerDocId(documentId);
    setViewerExcerpt(excerpt);
  };

  const handleQuickAsk = (question: string) => {
    setQuickPrompt(question);
    setActivePage('chatbot');
  };

  if (bootstrapped === null) {
    return (
      <div className="min-h-screen bg-[#EFE1C0] flex items-center justify-center">
        <div className="text-sm font-medium text-[#4A3210]">
          Memuat Portal Yayasan Al Hasra...
        </div>
      </div>
    );
  }

  if (!realUser || !effectiveUser) {
    return (
      <AuthScreen
        bootstrapped={bootstrapped}
        serverWarning={apiWarning}
        onRetryConnection={() => void checkServerStatus()}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => item.isVisible(effectiveUser.role));
  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activePage);
  const canPreview = ROLE_CAPABILITIES[realUser.role].canPreviewRoles;
  const currentPreview = getPreviewPerspective().role;

  return (
    <div className="min-h-screen bg-[#EFE1C0] flex">
      {/* Backdrop Mobile Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#2A1B07]/55 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Navigasi Coklat Keemasan */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-[#4A3210] text-white flex flex-col shrink-0 transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <AlHasraLogo className="w-10 h-10 shrink-0" />
            <div className="min-w-0">
              <p className="font-display font-bold text-sm tracking-tight text-white truncate">
                AL HASRA AI
              </p>
              <p className="text-[11px] text-[#DDA92B] truncate">Knowledge Assistant</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Tutup menu navigasi"
            className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 lg:hidden cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu Utama">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActivePage(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#C69214] text-[#241706] font-semibold'
                    : 'text-amber-100/90 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Simulasi Perspektif Peran (Khusus Administrator / Ketua Yayasan) */}
        {canPreview && (
          <div className="px-4 py-3 border-t border-white/10 bg-[#35230A]/70">
            <label
              htmlFor="role-preview-select"
              className="block text-[11px] font-medium text-[#F3CF67] mb-1.5"
            >
              Simulasi Hak Akses Peran
            </label>
            <select
              id="role-preview-select"
              value={currentPreview ?? 'self'}
              onChange={(e) => handlePreviewChange(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs bg-[#634417] text-white border border-amber-200/20 rounded-md focus:outline-none"
            >
              <option value="self">Asli: {realUser.role}</option>
              {USER_ROLES.map((r) => (
                <option key={r} value={r}>
                  Uji sebagai: {r}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Profil Pengguna & Keluar */}
        <div className="p-3 border-t border-white/10 flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => {
              setShowAccountModal(true);
              setMobileMenuOpen(false);
            }}
            aria-label="Kelola akun saya"
            className="flex-1 min-w-0 px-2 py-1.5 rounded-lg text-left hover:bg-white/10 transition-colors flex items-center gap-2 cursor-pointer"
          >
            <UserCog className="w-4 h-4 text-[#DDA92B] shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{realUser.fullName}</p>
              <p className="text-[11px] text-slate-300 truncate">{effectiveUser.role} · Akun Saya</p>
            </div>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Keluar dari aplikasi"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Area Konten Utama */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar 3-Zona Ringkas */}
        <header className="sticky top-0 z-30 bg-[#FBF5E6] border-b border-[#DFCA9A] px-4 sm:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="p-2 -ml-2 rounded-lg text-[#4A3210] hover:bg-[#EFE1C0] lg:hidden cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-bold text-[#4A3210] truncate">
              {activeNavMeta?.label || 'Dashboard'}
            </h1>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="hidden sm:inline text-xs text-[#6E5329] whitespace-nowrap">
              {effectiveUser.role} · Yayasan Al Hasra
            </span>
            {activePage !== 'chatbot' && (
              <button
                type="button"
                onClick={() => setActivePage('chatbot')}
                className="px-3.5 py-1.5 bg-[#5E4014] hover:bg-[#78521A] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Tanya AI
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {activePage === 'dashboard' && (
            <DashboardView
              user={effectiveUser}
              onNavigate={setActivePage}
              onQuickAsk={handleQuickAsk}
              onOpenDocument={handleOpenDocument}
            />
          )}
          {activePage === 'chatbot' && (
            <ChatbotView
              user={effectiveUser}
              initialPrompt={quickPrompt}
              onClearInitialPrompt={() => setQuickPrompt(null)}
              onOpenDocument={handleOpenDocument}
            />
          )}
          {activePage === 'knowledge-base' && (
            <KnowledgeBaseView user={effectiveUser} onOpenDocument={handleOpenDocument} />
          )}
          {activePage === 'documents' && (
            <DocumentsView user={effectiveUser} onOpenDocument={handleOpenDocument} />
          )}
          {activePage === 'institutions' && <InstitutionsView user={effectiveUser} />}
          {activePage === 'users' && <UsersView user={effectiveUser} />}
          {activePage === 'analytics' && <AnalyticsView />}
          {activePage === 'audit-log' && <AuditLogView />}
          {activePage === 'supabase-sync' && <SupabaseSyncView />}
          {activePage === 'settings' && <SettingsView user={effectiveUser} />}
        </main>
      </div>

      {/* Drawer Pratinjau Sumber Dokumen */}
      <DocumentViewerDrawer
        documentId={viewerDocId}
        highlightExcerpt={viewerExcerpt}
        onClose={() => {
          setViewerDocId(null);
          setViewerExcerpt(undefined);
        }}
      />

      {/* Modal Akun & Keamanan Saya */}
      {showAccountModal && (
        <AccountModal
          user={realUser}
          onClose={() => setShowAccountModal(false)}
          onUpdated={(updated) => {
            setRealUser(updated);
            if (!getPreviewPerspective().role) {
              setEffectiveUser(updated);
            }
          }}
        />
      )}
    </div>
  );
}
