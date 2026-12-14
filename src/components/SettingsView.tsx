import React, { useEffect, useState } from 'react';
import { Copy, Database, Download, Save, Sliders } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { SystemSettings, UserProfile } from '../shared/types.ts';
import { ROLE_CAPABILITIES } from '../shared/rbac.ts';

interface SettingsViewProps {
  user: UserProfile;
}

export function SettingsView({ user }: SettingsViewProps) {
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [supabaseSql, setSupabaseSql] = useState<string>('');
  const [showSql, setShowSql] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canManage = ROLE_CAPABILITIES[user.role].canManageSettings;

  useEffect(() => {
    apiFetch<{ settings: SystemSettings }>('/api/settings')
      .then((res) => setSettings(res.settings))
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat pengaturan.'));
  }, []);

  const handleLoadSql = async () => {
    if (supabaseSql) {
      setShowSql(!showSql);
      return;
    }
    try {
      const res = await apiFetch<{ sql: string }>('/api/settings/supabase-schema');
      setSupabaseSql(res.sql);
      setShowSql(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat skema SQL Supabase.');
    }
  };

  const handleDownloadSql = () => {
    if (!supabaseSql) return;
    const blob = new Blob([supabaseSql], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'alhasra-supabase-schema.sql';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopySql = async () => {
    if (!supabaseSql) return;
    await navigator.clipboard.writeText(supabaseSql);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || !canManage) return;
    setSaving(true);
    setSavedNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{ settings: SystemSettings }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          similarityThreshold: settings.similarityThreshold,
          maxChunksPerQuery: settings.maxChunksPerQuery,
          strictOfficialOnly: settings.strictOfficialOnly,
          enableConflictDetection: settings.enableConflictDetection,
          prioritizeLatestRatified: settings.prioritizeLatestRatified,
          fallbackMessage: settings.fallbackMessage,
        }),
      });
      setSettings(res.settings);
      setSavedNotice('Konfigurasi RAG dan tata kelola AI berhasil disimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return <div className="py-12 text-center text-sm text-slate-500">Memuat pengaturan...</div>;
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {error && (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
      {savedNotice && (
        <div role="status" className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {savedNotice}
        </div>
      )}

      {/* Pengaturan Mesin RAG & Aturan AI */}
      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#C69214]" />
          <h2 className="font-display text-lg font-bold text-[#0F2342]">
            Parameter Mesin RAG & Aturan Tata Kelola AI
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-threshold" className="block text-xs font-semibold text-slate-700 mb-1">
              Ambang Skor Relevansi Hybrid (0.05 – 0.90)
            </label>
            <input
              id="set-threshold"
              type="number"
              step="0.01"
              min="0.05"
              max="0.90"
              disabled={!canManage}
              value={settings.similarityThreshold}
              onChange={(e) =>
                setSettings({ ...settings, similarityThreshold: Number.parseFloat(e.target.value) || 0.22 })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="set-chunks" className="block text-xs font-semibold text-slate-700 mb-1">
              Maksimum Potongan Konteks per Kueri (2 – 12)
            </label>
            <input
              id="set-chunks"
              type="number"
              min="2"
              max="12"
              disabled={!canManage}
              value={settings.maxChunksPerQuery}
              onChange={(e) =>
                setSettings({ ...settings, maxChunksPerQuery: Number.parseInt(e.target.value, 10) || 6 })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2">
          <label className="flex items-center gap-3 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={settings.strictOfficialOnly}
              onChange={(e) => setSettings({ ...settings, strictOfficialOnly: e.target.checked })}
              className="w-4 h-4 accent-[#0F2342]"
            />
            <span>Hanya gunakan dokumen resmi berstatus Disahkan dalam jawaban Chatbot AI</span>
          </label>

          <label className="flex items-center gap-3 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={settings.prioritizeLatestRatified}
              onChange={(e) =>
                setSettings({ ...settings, prioritizeLatestRatified: e.target.checked })
              }
              className="w-4 h-4 accent-[#0F2342]"
            />
            <span>Prioritaskan versi dokumen terbaru saat mengurutkan hasil pencarian semantik</span>
          </label>

          <label className="flex items-center gap-3 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={settings.enableConflictDetection}
              onChange={(e) =>
                setSettings({ ...settings, enableConflictDetection: e.target.checked })
              }
              className="w-4 h-4 accent-[#0F2342]"
            />
            <span>Aktifkan deteksi konflik antarperaturan Yayasan dan unit lembaga</span>
          </label>
        </div>

        <div>
          <label htmlFor="set-fallback" className="block text-xs font-semibold text-slate-700 mb-1">
            Respons Standar Jika Sumber Resmi Tidak Ditemukan
          </label>
          <textarea
            id="set-fallback"
            rows={2}
            disabled={!canManage}
            value={settings.fallbackMessage}
            onChange={(e) => setSettings({ ...settings, fallbackMessage: e.target.value })}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>

        {canManage && (
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-[#5E4014] hover:bg-[#78521A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
            </button>
          </div>
        )}
      </form>

      {/* Skema Supabase PostgreSQL + pgvector + RLS */}
      {canManage && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <Database className="w-5 h-5 text-[#0F2342]" />
              <div>
                <h3 className="font-display text-base font-bold text-[#0F2342]">
                  Skema Supabase PostgreSQL, pgvector, Storage & RLS
                </h3>
                <p className="text-xs text-slate-600">
                  Mode penyimpanan saat ini:{' '}
                  <span className="font-mono font-semibold text-[#0F2342]">
                    {settings.databaseMode === 'supabase'
                      ? 'Supabase PostgreSQL + pgvector Terhubung'
                      : 'Penyimpanan Lokal SQLite (Atur SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY di Secrets untuk sinkronisasi Supabase)'}
                  </span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLoadSql}
              className="px-4 py-2 text-xs font-semibold text-[#0F2342] border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              {showSql ? 'Sembunyikan Skema SQL' : 'Lihat Skema SQL Supabase'}
            </button>
          </div>

          {showSql && supabaseSql && (
            <div className="space-y-3">
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? 'Tersalin' : 'Salin SQL'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSql}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#5E4014] hover:bg-[#78521A] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh schema.sql</span>
                </button>
              </div>
              <pre className="p-4 bg-[#2A1B07] text-amber-50 rounded-xl text-xs font-mono overflow-x-auto max-h-96">
                {supabaseSql}
              </pre>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
