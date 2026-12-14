import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileCode2,
  HardDrive,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  SupabaseSyncResult,
  SupabaseSyncStatusResponse,
  SupabaseTableSyncStatus,
} from '../shared/types.ts';

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Belum pernah dijalankan';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getTableStatusMeta(status: SupabaseTableSyncStatus['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'synced':
      return { label: 'Selaras', className: 'text-emerald-700 font-semibold' };
    case 'ahead-local':
      return { label: 'Perlu Dorong', className: 'text-amber-700 font-semibold' };
    case 'ahead-remote':
      return { label: 'Ada Pembaruan', className: 'text-sky-700 font-semibold' };
    case 'missing-table':
      return { label: 'Tabel Belum Ada', className: 'text-red-700 font-semibold' };
    case 'error':
      return { label: 'Kendala Koneksi', className: 'text-red-700 font-semibold' };
    default:
      return { label: 'Menunggu Konfigurasi', className: 'text-slate-500 font-medium' };
  }
}

export function SupabaseSyncView() {
  const [status, setStatus] = useState<SupabaseSyncStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<'refresh' | 'test' | 'push' | 'pull' | null>(null);
  const [lastResult, setLastResult] = useState<SupabaseSyncResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [supabaseSql, setSupabaseSql] = useState('');
  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const loadStatus = useCallback(async (isManual = false) => {
    if (isManual) setBusyAction('refresh');
    else setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ status: SupabaseSyncStatusResponse }>('/api/supabase/status');
      setStatus(res.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat status sinkronisasi Supabase.');
    } finally {
      setLoading(false);
      setBusyAction(null);
    }
  }, []);

  useEffect(() => {
    void loadStatus(false);
  }, [loadStatus]);

  const handleTestConnection = async () => {
    setBusyAction('test');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ status: SupabaseSyncStatusResponse }>('/api/supabase/test', {
        method: 'POST',
      });
      setStatus(res.status);
      setNotice(res.status.connectionMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uji koneksi Supabase gagal.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSync = async (direction: 'push' | 'pull') => {
    setBusyAction(direction);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ result: SupabaseSyncResult; status: SupabaseSyncStatusResponse }>(
        '/api/supabase/sync',
        {
          method: 'POST',
          body: JSON.stringify({ direction }),
        },
      );
      setLastResult(res.result);
      setStatus(res.status);
      setNotice(res.result.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sinkronisasi data Supabase gagal.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleSql = async () => {
    if (supabaseSql) {
      setShowSql((prev) => !prev);
      return;
    }
    setError(null);
    try {
      const res = await apiFetch<{ sql: string }>('/api/settings/supabase-schema');
      setSupabaseSql(res.sql);
      setShowSql(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat berkas skema SQL Supabase.');
    }
  };

  const handleCopySql = async () => {
    if (!supabaseSql) return;
    await navigator.clipboard.writeText(supabaseSql);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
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

  if (loading && !status) {
    return (
      <div className="py-12 text-center text-sm text-slate-500">
        Memeriksa koneksi dan status tabel Supabase...
      </div>
    );
  }

  const tables = status?.tables ?? [];
  const readyTablesCount = tables.filter(
    (t) => t.status === 'synced' || t.status === 'ahead-local' || t.status === 'ahead-remote',
  ).length;
  const docsTable = tables.find((t) => t.table === 'documents');
  const chunksTable = tables.find((t) => t.table === 'document_chunks');
  const isBusy = busyAction !== null;

  return (
    <div className="space-y-6">
      {/* Header & Toolbar Aksi */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="max-w-3xl">
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F2342]">
            Konsol Sinkronisasi Supabase PostgreSQL, pgvector & Storage
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
            Pantau kesiapan skema tabel, selaraskan dokumen kebijakan, vektor semantic search,
            riwayat revisi, berkas lampiran, dan audit log dengan proyek Supabase Yayasan Al Hasra.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void loadStatus(true)}
              className="px-3.5 py-2 text-xs font-semibold text-[#0F2342] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>

            <button
              type="button"
              disabled={!status?.configured || isBusy}
              onClick={() => void handleTestConnection()}
              className="px-3.5 py-2 text-xs font-semibold text-[#0F2342] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <PlugZap className="w-3.5 h-3.5 text-[#C69214]" />
              <span>{busyAction === 'test' ? 'Menguji...' : 'Uji Koneksi'}</span>
            </button>

            <button
              type="button"
              disabled={!status?.configured || !status?.schemaReady || isBusy}
              onClick={() => void handleSync('push')}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#5E4014] hover:bg-[#78521A] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <ArrowUpToLine className="w-3.5 h-3.5 text-[#F3CF67]" />
              <span>{busyAction === 'push' ? 'Mendorong...' : 'Sinkronkan ke Supabase'}</span>
            </button>

            <button
              type="button"
              disabled={!status?.configured || !status?.schemaReady || isBusy}
              onClick={() => void handleSync('pull')}
              className="px-4 py-2 text-xs font-semibold text-[#241706] bg-[#C69214] hover:bg-[#DDA92B] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>{busyAction === 'pull' ? 'Menarik...' : 'Tarik dari Supabase'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleSql()}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>{showSql ? 'Tutup Skema SQL' : 'Lihat Skema SQL'}</span>
            </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {notice && (
        <div role="status" className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* Ringkasan Metrik Sinkronisasi (4 Kartu) */}
      {status && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span>Status Koneksi</span>
              <Database className="w-4 h-4 text-[#C69214]" />
            </div>
            <p
              className={`mt-2 font-display text-xl font-bold ${
                status.connectionOk
                  ? 'text-emerald-700'
                  : status.configured
                    ? 'text-amber-700'
                    : 'text-[#0F2342]'
              }`}
            >
              {status.connectionOk
                ? 'Terhubung'
                : status.configured
                  ? 'Perlu Skema SQL'
                  : 'Menunggu Secrets'}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono truncate">
              {status.projectHost || 'Host Supabase belum diatur'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span>Kesiapan Tabel Skema</span>
              <ShieldCheck className="w-4 h-4 text-[#0F2342]" />
            </div>
            <p className="mt-2 font-display text-xl font-bold text-[#0F2342] tabular-nums">
              {readyTablesCount} / {tables.length} Tabel
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {status.schemaReady ? 'Seluruh tabel PostgreSQL siap' : 'Jalankan schema.sql di SQL Editor'}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span>Dokumen & Vektor</span>
              <ArrowUpToLine className="w-4 h-4 text-[#C69214]" />
            </div>
            <p className="mt-2 font-display text-xl font-bold text-[#0F2342] tabular-nums">
              {docsTable?.localCount ?? 0} Dokumen
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {chunksTable?.localCount ?? 0} potongan vektor pgvector lokal
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span>Storage Bucket</span>
              <HardDrive className="w-4 h-4 text-[#0F2342]" />
            </div>
            <p className="mt-2 font-display text-xl font-bold text-[#0F2342] truncate font-mono">
              {status.storageBucket}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {status.storageBucketReady === true
                ? 'Bucket penyimpanan siap'
                : status.storageBucketReady === false
                  ? 'Bucket belum dibuat di Storage'
                  : 'Menunggu koneksi proyek'}
            </p>
          </div>
        </div>
      )}

      {/* Hasil Eksekusi Sinkronisasi Terbaru */}
      {lastResult && (
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="font-display text-sm font-bold text-[#0F2342]">
              Ringkasan Eksekusi ({lastResult.direction === 'push' ? 'Dorong ke Supabase' : 'Tarik dari Supabase'})
            </h3>
            <span className="text-xs text-slate-500">{formatTimestamp(lastResult.syncedAt)}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs">
            <div className="p-2.5 bg-slate-50 rounded-lg">
              <p className="text-slate-500">Lembaga</p>
              <p className="mt-0.5 font-bold text-[#0F2342] tabular-nums">{lastResult.counts.institutions}</p>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-lg">
              <p className="text-slate-500">Dokumen</p>
              <p className="mt-0.5 font-bold text-[#0F2342] tabular-nums">{lastResult.counts.documents}</p>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-lg">
              <p className="text-slate-500">Revisi</p>
              <p className="mt-0.5 font-bold text-[#0F2342] tabular-nums">{lastResult.counts.revisions}</p>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-lg">
              <p className="text-slate-500">Vektor</p>
              <p className="mt-0.5 font-bold text-[#0F2342] tabular-nums">{lastResult.counts.chunks}</p>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-lg">
              <p className="text-slate-500">Berkas</p>
              <p className="mt-0.5 font-bold text-[#0F2342] tabular-nums">{lastResult.counts.storageFiles}</p>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-lg">
              <p className="text-slate-500">Profil Auth</p>
              <p className="mt-0.5 font-bold text-[#0F2342] tabular-nums">{lastResult.counts.profiles}</p>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-lg">
              <p className="text-slate-500">Audit Log</p>
              <p className="mt-0.5 font-bold text-[#0F2342] tabular-nums">{lastResult.counts.auditLogs}</p>
            </div>
            <div className="p-2.5 bg-slate-50 rounded-lg">
              <p className="text-slate-500">Pengaturan</p>
              <p className="mt-0.5 font-bold text-[#0F2342] tabular-nums">{lastResult.counts.settings}</p>
            </div>
          </div>
          {lastResult.warnings.length > 0 && (
            <div className="mt-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
              <p className="font-semibold">Catatan Sinkronisasi:</p>
              <ul className="list-disc pl-4 space-y-0.5">
                {lastResult.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Panel Skema SQL Supabase */}
      {showSql && supabaseSql && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F2342]">
                Skema SQL Supabase (PostgreSQL + pgvector + RLS + Storage)
              </h3>
              <p className="text-xs text-slate-600">
                Salin dan jalankan skrip ini pada SQL Editor di dashboard proyek Supabase Anda.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedSql ? 'Tersalin' : 'Salin SQL'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadSql}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#5E4014] hover:bg-[#78521A] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh schema.sql</span>
              </button>
            </div>
          </div>
          <pre className="p-4 bg-[#2A1B07] text-amber-50 rounded-xl text-xs font-mono overflow-x-auto max-h-96">
            {supabaseSql}
          </pre>
        </section>
      )}

      {/* Kesiapan Secrets Server & Panduan Integrasi */}
      {status && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F2342]">
                Status Variabel Konfigurasi Server (Secrets)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {status.connectionMessage}
              </p>
            </div>
            <span className="text-xs text-slate-500">
              Sinkronisasi terakhir: {formatTimestamp(status.lastSyncAt)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 bg-slate-50 rounded-lg flex flex-col justify-between gap-1.5">
              <span className="text-[11px] font-mono text-slate-600 break-all">SUPABASE_URL</span>
              {status.hasUrl ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Tersedia
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                  <XCircle className="w-3.5 h-3.5 shrink-0" /> Belum Diatur
                </span>
              )}
            </div>

            <div className="p-3.5 bg-slate-50 rounded-lg flex flex-col justify-between gap-1.5">
              <span className="text-[11px] font-mono text-slate-600 break-all">
                SUPABASE_SERVICE_ROLE_KEY
              </span>
              {status.hasServiceRoleKey ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Tersedia
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                  <XCircle className="w-3.5 h-3.5 shrink-0" /> Belum Diatur
                </span>
              )}
            </div>

            <div className="p-3.5 bg-slate-50 rounded-lg flex flex-col justify-between gap-1.5">
              <span className="text-[11px] font-mono text-slate-600 break-all">
                SUPABASE_ANON_KEY
              </span>
              {status.hasAnonKey ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Tersedia
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <XCircle className="w-3.5 h-3.5 shrink-0" /> Opsional
                </span>
              )}
            </div>

            <div className="p-3.5 bg-slate-50 rounded-lg flex flex-col justify-between gap-1.5">
              <span className="text-[11px] font-mono text-slate-600 break-all">
                SUPABASE_STORAGE_BUCKET
              </span>
              <span className="text-xs font-mono font-semibold text-[#0F2342] break-all">
                {status.storageBucket}
              </span>
            </div>
          </div>

          {(!status.configured || !status.schemaReady) && (
            <div className="p-4 rounded-lg bg-[#FBF5E6] border border-[#E0CC9C] text-xs text-slate-700 space-y-1.5">
              <p className="font-semibold text-[#0F2342]">
                Langkah Aktivasi Sinkronisasi Supabase Cloud:
              </p>
              <ol className="list-decimal pl-4 space-y-1">
                <li>
                  Tambahkan <span className="font-mono font-semibold">SUPABASE_URL</span>,{' '}
                  <span className="font-mono font-semibold">SUPABASE_ANON_KEY</span>, dan{' '}
                  <span className="font-mono font-semibold">SUPABASE_SERVICE_ROLE_KEY</span> pada
                  pengaturan Secrets server (kunci rahasia hanya dibaca di sisi server).
                </li>
                <li>
                  Klik <span className="font-semibold">Lihat Skema SQL</span> di atas, lalu jalankan
                  isi berkas di <span className="font-semibold">SQL Editor</span> proyek Supabase
                  Anda untuk membuat tabel, indeks pgvector, RLS, dan bucket{' '}
                  <span className="font-mono">{status.storageBucket}</span>.
                </li>
                <li>
                  Klik <span className="font-semibold">Uji Koneksi</span> lalu gunakan{' '}
                  <span className="font-semibold">Sinkronkan ke Supabase</span> untuk mengunggah
                  seluruh lembaga, dokumen resmi, embedding pgvector, dan berkas Storage.
                </li>
              </ol>
            </div>
          )}

          {status.lastSyncSummary && (
            <p className="text-xs text-slate-600">
              Catatan aktivitas terakhir: <span className="font-medium text-[#0F2342]">{status.lastSyncSummary}</span>
            </p>
          )}
        </section>
      )}

      {/* Tabel Perbandingan Data Lokal vs Supabase */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#0F2342]">
              Perbandingan Data Lokal dan Supabase PostgreSQL
            </h3>
            <p className="text-xs text-slate-500">
              Seluruh perubahan dokumen dan lembaga otomatis diselaraskan saat Supabase aktif, dan
              dapat disinkronkan penuh kapan saja dari halaman ini.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs">
                <th className="py-3 px-4 font-semibold">Tabel & Modul</th>
                <th className="py-3 px-4 font-semibold text-right">Data Lokal</th>
                <th className="py-3 px-4 font-semibold text-right">Data Supabase</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tables.map((row) => {
                const meta = getTableStatusMeta(row.status);
                return (
                  <tr key={row.table} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#0F2342]">{row.label}</p>
                      <p className="text-xs font-mono text-slate-500">{row.table}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#0F2342]">
                      {row.localCount !== null ? row.localCount : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-700">
                      {row.remoteCount !== null ? row.remoteCount : '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs ${meta.className}`}>{meta.label}</span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{row.detail || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
