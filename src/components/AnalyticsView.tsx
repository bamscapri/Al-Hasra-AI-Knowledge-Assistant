import React, { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, FileWarning, HelpCircle, ThumbsUp } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { AnalyticsSummary } from '../shared/types.ts';

export function AnalyticsView() {
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ analytics: AnalyticsSummary }>('/api/analytics')
      .then((res) => setData(res.analytics))
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal memuat analitik.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-500">Memuat analitik penggunaan...</div>;
  }

  if (error || !data) {
    return (
      <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
        {error || 'Data analitik tidak tersedia.'}
      </div>
    );
  }

  const maxQuestionCount = Math.max(1, ...data.institutionStats.map((s) => s.questionCount));

  return (
    <div className="space-y-6">
      {/* Metrik Ringkas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500 font-medium">Total Dokumen</p>
          <p className="mt-2 font-display text-2xl font-bold text-[#0F2342] tabular-nums">
            {data.totalDocuments}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Dokumen Aktif</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-emerald-700 tabular-nums">
            {data.activeDocuments}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Kedaluwarsa / Dicabut</span>
            <FileWarning className="w-4 h-4 text-red-700" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-red-700 tabular-nums">
            {data.expiredOrRevokedDocuments}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Total Pertanyaan</span>
            <HelpCircle className="w-4 h-4 text-[#C69214]" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0F2342] tabular-nums">
            {data.totalQuestions}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Kepuasan Pengguna</span>
            <ThumbsUp className="w-4 h-4 text-[#0F2342]" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0F2342] tabular-nums">
            {data.satisfactionRate}%
          </p>
        </div>
      </div>

      {/* Statistik Penggunaan per Lembaga */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-5">
          <BarChart3 className="w-4 h-4 text-[#C69214]" />
          <h3 className="font-display text-base font-bold text-[#0F2342]">
            Statistik Dokumen & Pertanyaan per Lembaga
          </h3>
        </div>

        <div className="space-y-4">
          {data.institutionStats.map((stat) => {
            const pct = Math.round((stat.questionCount / maxQuestionCount) * 100);
            return (
              <div key={stat.institutionId} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#0F2342]">{stat.institutionName}</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {stat.questionCount} pertanyaan · {stat.activeDocumentCount}/{stat.documentCount}{' '}
                    dokumen aktif
                  </span>
                </div>
                <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#78521A] rounded-full transition-all"
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Pertanyaan Populer & Pertanyaan Tidak Terjawab */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-base font-bold text-[#0F2342] mb-4">
            Pertanyaan Paling Populer
          </h3>
          {data.popularQuestions.length === 0 ? (
            <p className="text-xs text-slate-500">Belum ada riwayat pertanyaan tercatat.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.popularQuestions.map((q, idx) => (
                <div key={idx} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                  <p className="text-sm text-slate-800">{q.queryText}</p>
                  <span className="text-xs font-mono font-semibold text-[#0F2342] tabular-nums shrink-0">
                    {q.count}x
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-base font-bold text-[#0F2342] mb-1">
            Pertanyaan Tidak Terjawab ({data.unansweredQuestionsCount})
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            Daftar pertanyaan yang belum memiliki dokumen resmi pendukung untuk ditindaklanjuti SPMI.
          </p>
          {data.unansweredQuestions.length === 0 ? (
            <p className="text-xs text-emerald-700 font-medium">
              Seluruh pertanyaan yang masuk telah menemukan dokumen rujukan.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.unansweredQuestions.map((uq) => (
                <div key={uq.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-sm text-slate-800">{uq.queryText}</p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {uq.userRole} · {uq.institutionId} ·{' '}
                    {new Date(uq.createdAt).toLocaleDateString('id-ID')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
