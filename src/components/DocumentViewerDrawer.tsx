import React, { useEffect, useState } from 'react';
import { Download, FileText, History, Lock, X } from 'lucide-react';
import { apiFetch, downloadDocumentFile } from '../lib/api.ts';
import type { DocumentRevision, PolicyDocument } from '../shared/types.ts';

interface DocumentViewerDrawerProps {
  documentId: string | null;
  highlightExcerpt?: string;
  onClose: () => void;
}

export function DocumentViewerDrawer({
  documentId,
  highlightExcerpt,
  onClose,
}: DocumentViewerDrawerProps) {
  const [doc, setDoc] = useState<PolicyDocument | null>(null);
  const [revisions, setRevisions] = useState<DocumentRevision[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'content' | 'revisions'>('content');

  useEffect(() => {
    if (!documentId) {
      setDoc(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setActiveTab('content');

    apiFetch<{ document: PolicyDocument; revisions: DocumentRevision[] }>(
      `/api/documents/${encodeURIComponent(documentId)}`,
    )
      .then((res) => {
        if (!cancelled) {
          setDoc(res.document);
          setRevisions(res.revisions);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat dokumen.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [documentId]);

  if (!documentId) return null;

  const handleDownload = async () => {
    if (!doc) return;
    try {
      await downloadDocumentFile(doc.id, doc.fileName || `${doc.documentNumber}.txt`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh dokumen.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#2A1B07]/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Pratinjau Dokumen Resmi"
    >
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl border-l border-[#DFCA9A] flex flex-col">
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[#78521A] bg-[#4A3210] text-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#F3CF67] font-mono">
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{doc?.documentNumber || 'Memuat dokumen...'}</span>
            </div>
            <h2 className="mt-1 font-display text-lg font-bold leading-snug text-white">
              {doc?.title || 'Dokumen Kebijakan Al Hasra'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau dokumen"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="p-8 space-y-4">
            <div className="h-5 bg-slate-200 rounded w-1/2 animate-pulse" />
            <div className="h-24 bg-slate-100 rounded animate-pulse" />
            <div className="h-48 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : error ? (
          <div className="p-8">
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3">
              <Lock className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-red-900">Akses Dokumen Dibatasi</h3>
                <p className="mt-1 text-sm text-red-800">{error}</p>
              </div>
            </div>
          </div>
        ) : doc ? (
          <>
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                <span className="font-semibold text-[#0F2342]">{doc.institutionName}</span>
                <span aria-hidden="true">·</span>
                <span>{doc.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Versi {doc.version}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    doc.status === 'Disahkan'
                      ? 'font-semibold text-emerald-700'
                      : doc.status === 'Dicabut'
                        ? 'font-semibold text-red-700'
                        : 'font-semibold text-amber-700'
                  }
                >
                  Status: {doc.status}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-slate-700">Akses: {doc.accessLevel}</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500 tabular-nums">
                  Pengesahan: {doc.approvedAt || '-'} · Berlaku: {doc.effectiveAt || '-'} · Berakhir:{' '}
                  {doc.expiresAt || '-'}
                </div>

                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2342] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh Berkas</span>
                </button>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => setActiveTab('content')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    activeTab === 'content'
                      ? 'bg-white text-[#0F2342] shadow-sm'
                      : 'text-slate-600 hover:text-[#0F2342]'
                  }`}
                >
                  Naskah Dokumen
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('revisions')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    activeTab === 'revisions'
                      ? 'bg-white text-[#0F2342] shadow-sm'
                      : 'text-slate-600 hover:text-[#0F2342]'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Riwayat Revisi ({revisions.length})</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {activeTab === 'content' ? (
                <div className="space-y-4">
                  {highlightExcerpt && (
                    <div className="p-3.5 rounded-lg bg-[#FBF4DE] border border-[#C69214]/35 text-xs text-[#0F2342]">
                      <p className="font-semibold mb-1">Kutipan Rujukan AI:</p>
                      <p className="leading-relaxed italic">"{highlightExcerpt}..."</p>
                    </div>
                  )}
                  <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed font-sans bg-white border border-slate-200 rounded-xl p-5">
                    {doc.rawText}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {revisions.length === 0 ? (
                    <p className="text-sm text-slate-500">Belum ada catatan revisi.</p>
                  ) : (
                    revisions.map((rev) => (
                      <div
                        key={rev.id}
                        className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-semibold text-[#0F2342]">
                            Versi {rev.version} · {rev.status}
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {new Date(rev.createdAt).toLocaleString('id-ID')}
                          </span>
                        </div>
                        <p className="text-sm text-slate-800">{rev.changeNote}</p>
                        <p className="text-xs text-slate-500">Oleh: {rev.changedBy}</p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
