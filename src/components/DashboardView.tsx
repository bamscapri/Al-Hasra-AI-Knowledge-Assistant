import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  FileCheck2,
  FileText,
  HelpCircle,
  MessageSquareText,
  Search,
  ThumbsUp,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  AnalyticsSummary,
  AppNavPage,
  Institution,
  PolicyDocument,
  UserProfile,
} from '../shared/types.ts';

interface DashboardViewProps {
  user: UserProfile;
  onNavigate: (page: AppNavPage) => void;
  onQuickAsk: (question: string) => void;
  onOpenDocument: (documentId: string) => void;
}

export function DashboardView({
  user,
  onNavigate,
  onQuickAsk,
  onOpenDocument,
}: DashboardViewProps) {
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [recentDocs, setRecentDocs] = useState<Omit<PolicyDocument, 'rawText'>[]>([]);
  const [quickPrompt, setQuickPrompt] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      apiFetch<{ analytics: AnalyticsSummary }>('/api/analytics'),
      apiFetch<{ institutions: Institution[] }>('/api/institutions'),
      apiFetch<{ documents: Omit<PolicyDocument, 'rawText'>[] }>('/api/documents'),
    ])
      .then(([aRes, iRes, dRes]) => {
        if (!cancelled) {
          setAnalytics(aRes.analytics);
          setInstitutions(iRes.institutions);
          setRecentDocs(dRes.documents.slice(0, 6));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan dashboard.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user.role, user.institutionId]);

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPrompt.trim()) return;
    onQuickAsk(quickPrompt.trim());
  };

  return (
    <div className="space-y-8">
      {/* Hero Banner / Pencarian Cepat ke AI Chatbot */}
      <section className="bg-gradient-to-r from-[#4A3210] to-[#6B4A19] text-white rounded-xl p-6 sm:p-8 border border-[#8C6323]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#F3CF67]">
              Portal Pengetahuan Resmi · {user.role}
            </p>
            <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              Selamat datang, {user.fullName}
            </h2>
            <p className="mt-2 text-sm text-amber-50/90 leading-relaxed">
              Ajukan pertanyaan seputar SK Yayasan, SOP operasional unit, peraturan kepegawaian,
              atau pedoman akademik. Jawaban ditelusuri langsung dari dokumen resmi yang berlaku.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('chatbot')}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#C69214] hover:bg-[#DDA92B] text-[#241706] font-semibold text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquareText className="w-4 h-4" />
            <span>Buka AI Chatbot</span>
          </button>
        </div>

        <form onSubmit={handleQuickSubmit} className="mt-6 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <label htmlFor="dashboard-quick-ask" className="sr-only">
              Tanyakan kebijakan Al Hasra
            </label>
            <input
              id="dashboard-quick-ask"
              type="text"
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder="Contoh: Berapa jatah cuti tahunan dan ketentuan seragam guru Yayasan Al Hasra?"
              className="w-full pl-10 pr-4 py-2.5 bg-white text-[#0F1E36] placeholder:text-slate-400 text-sm rounded-lg border border-transparent focus:outline-none focus:ring-2 focus:ring-[#DDA92B]"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white border border-white/25 text-sm font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Tanya AI</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </section>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Ringkasan KPI Utama */}
      <section aria-label="Ringkasan Statistik">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Dokumen Terdaftar</span>
              <FileText className="w-4 h-4 text-[#0F2342]" />
            </div>
            <p className="mt-3 font-display text-3xl font-bold text-[#0F2342] tabular-nums">
              {loading ? '—' : analytics?.totalDocuments ?? 0}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums whitespace-nowrap">
              Draft/Review: {analytics?.draftOrReviewDocuments ?? 0} · Dicabut:{' '}
              {analytics?.expiredOrRevokedDocuments ?? 0}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Dokumen Resmi Aktif</span>
              <FileCheck2 className="w-4 h-4 text-emerald-700" />
            </div>
            <p className="mt-3 font-display text-3xl font-bold text-[#0F2342] tabular-nums">
              {loading ? '—' : analytics?.activeDocuments ?? 0}
            </p>
            <p className="mt-1 text-xs text-emerald-700 font-medium">
              Berstatus Disahkan & Terindeks RAG
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Pertanyaan Masuk</span>
              <HelpCircle className="w-4 h-4 text-[#C69214]" />
            </div>
            <p className="mt-3 font-display text-3xl font-bold text-[#0F2342] tabular-nums">
              {loading ? '—' : analytics?.totalQuestions ?? 0}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              Belum terjawab: {analytics?.unansweredQuestionsCount ?? 0} pertanyaan
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Tingkat Kepuasan</span>
              <ThumbsUp className="w-4 h-4 text-[#0F2342]" />
            </div>
            <p className="mt-3 font-display text-3xl font-bold text-[#0F2342] tabular-nums">
              {loading ? '—' : `${analytics?.satisfactionRate ?? 100}%`}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              Berdasarkan {analytics?.totalFeedbackCount ?? 0} evaluasi pengguna
            </p>
          </div>
        </div>
      </section>

      {/* Grid Lembaga & Dokumen Terbaru */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 5 Organisasi Yayasan Al Hasra */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-bold text-[#0F2342]">
              Unit Organisasi Al Hasra
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('institutions')}
              className="text-xs font-semibold text-[#0F2342] hover:text-[#C69214] transition-colors cursor-pointer"
            >
              Kelola Lembaga
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {institutions.map((inst) => (
              <div key={inst.id} className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#C69214] shrink-0" />
                    <p className="text-sm font-semibold text-[#0F2342] truncate">{inst.name}</p>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 truncate">
                    {inst.type} · {inst.headName}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-mono font-semibold text-[#0F2342] tabular-nums">
                    {inst.activeDocumentCount ?? 0} aktif
                  </p>
                  <p className="text-xs text-slate-400 tabular-nums">
                    dari {inst.documentCount ?? 0} dok
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Dokumen Resmi Terbaru Sesuai Hak Akses */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-bold text-[#0F2342]">
              Dokumen Kebijakan yang Dapat Anda Akses
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-semibold text-[#0F2342] hover:text-[#C69214] transition-colors cursor-pointer"
            >
              Lihat Semua
            </button>
          </div>

          {recentDocs.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Belum ada dokumen yang dapat ditampilkan untuk hak akses Anda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-4"
                >
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc.id)}
                      className="text-left text-sm font-semibold text-[#0F2342] hover:text-[#C69214] transition-colors line-clamp-1 cursor-pointer"
                    >
                      {doc.title}
                    </button>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-mono text-slate-700">{doc.documentNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{doc.institutionName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{doc.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>Akses: {doc.accessLevel}</span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                      doc.status === 'Disahkan'
                        ? 'text-emerald-700'
                        : doc.status === 'Dicabut'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {doc.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
