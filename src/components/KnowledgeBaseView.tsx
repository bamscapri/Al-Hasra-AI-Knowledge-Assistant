import React, { useEffect, useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATUSES,
  type Institution,
  type UserProfile,
} from '../shared/types.ts';
import { ROLE_CAPABILITIES } from '../shared/rbac.ts';

interface SearchResultItem {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  documentNumber: string;
  institutionId: string;
  institutionName: string;
  category: string;
  status: string;
  version: string;
  accessLevel: string;
  articleOrSection: string;
  pageNumber: number;
  content: string;
  similarity: number;
}

interface KnowledgeBaseViewProps {
  user: UserProfile;
  onOpenDocument: (documentId: string, excerpt?: string) => void;
}

export function KnowledgeBaseView({ user, onOpenDocument }: KnowledgeBaseViewProps) {
  const [query, setQuery] = useState('');
  const [institutionId, setInstitutionId] = useState('all');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('Disahkan');
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSeeDraft = ROLE_CAPABILITIES[user.role].canViewDraftAndRevoked;

  useEffect(() => {
    apiFetch<{ institutions: Institution[] }>('/api/institutions')
      .then((res) => setInstitutions(res.institutions))
      .catch(() => {});
  }, []);

  const handleSearch = async (e?: React.FormEvent, customQuery?: string) => {
    if (e) e.preventDefault();
    const q = (customQuery ?? query).trim();
    if (!q) return;

    setLoading(true);
    setError(null);
    setSearched(true);

    try {
      const res = await apiFetch<{ results: SearchResultItem[] }>('/api/knowledge/search', {
        method: 'POST',
        body: JSON.stringify({ query: q, institutionId, category, status }),
      });
      setResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pencarian semantik gagal.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="font-display text-lg font-bold text-[#0F2342]">
          Pencarian Semantik & Hybrid Knowledge Base
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Telusuri potongan pasal, pedoman, dan regulasi berdasarkan makna semantik serta kata kunci
          dengan filter otomatis hak akses ({user.role}).
        </p>

        <form onSubmit={(e) => handleSearch(e)} className="mt-5 space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <label htmlFor="kb-search-input" className="sr-only">
                Kata kunci semantik
              </label>
              <input
                id="kb-search-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari ketentuan, misalnya: cuti melahirkan, seragam dinas, K3 bengkel, target tahfidz..."
                className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="px-5 py-2.5 bg-[#5E4014] hover:bg-[#78521A] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loading ? 'Mencari...' : 'Cari di Knowledge Base'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="kb-inst" className="block text-xs font-medium text-slate-600 mb-1">
                Lembaga
              </label>
              <select
                id="kb-inst"
                value={institutionId}
                onChange={(e) => setInstitutionId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="all">Semua Lembaga</option>
                {institutions.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="kb-cat" className="block text-xs font-medium text-slate-600 mb-1">
                Kategori Dokumen
              </label>
              <select
                id="kb-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="all">Semua Kategori</option>
                {DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="kb-status" className="block text-xs font-medium text-slate-600 mb-1">
                Status Dokumen
              </label>
              <select
                id="kb-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="Disahkan">Disahkan (Berlaku)</option>
                {canSeeDraft &&
                  DOCUMENT_STATUSES.filter((s) => s !== 'Disahkan').map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        </form>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {searched && !loading && (
        <div className="space-y-3">
          <p className="text-xs font-semibold text-slate-600 tabular-nums">
            Ditemukan {results.length} potongan dokumen relevan
          </p>

          {results.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Tidak ada potongan dokumen yang memenuhi ambang kemiripan atau hak akses Anda untuk
              kata kunci tersebut.
            </div>
          ) : (
            results.map((r) => (
              <div
                key={r.chunkId}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenDocument(r.documentId, r.content.slice(0, 240))}
                      className="text-left text-base font-display font-bold text-[#0F2342] hover:text-[#C69214] transition-colors cursor-pointer"
                    >
                      {r.documentTitle}
                    </button>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-mono text-slate-700">{r.documentNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{r.institutionName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{r.articleOrSection}</span>
                      <span aria-hidden="true">·</span>
                      <span>Halaman {r.pageNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>Versi {r.version}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs font-mono font-semibold text-[#0F2342] tabular-nums">
                      Relevansi {Math.min(99, Math.round(r.similarity * 100))}%
                    </span>
                    <p className="text-[11px] text-slate-500">{r.accessLevel}</p>
                  </div>
                </div>

                <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed bg-slate-50 border border-slate-100 rounded-lg p-3.5">
                  {r.content}
                </p>

                <button
                  type="button"
                  onClick={() => onOpenDocument(r.documentId, r.content.slice(0, 240))}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2342] hover:text-[#C69214] cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Buka Dokumen Lengkap</span>
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
