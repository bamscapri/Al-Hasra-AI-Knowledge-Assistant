import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Building2,
  History,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { ChatMessage, ChatSession, Institution, UserProfile } from '../shared/types.ts';

interface ChatbotViewProps {
  user: UserProfile;
  initialPrompt?: string | null;
  onClearInitialPrompt: () => void;
  onOpenDocument: (documentId: string, excerpt?: string) => void;
}

const STARTER_PROMPTS = [
  'Berapa jatah cuti tahunan guru tetap dan bagaimana prosedur pengajuannya?',
  'Apa ketentuan jam hadir guru piket SMK Al Hasra dibandingkan peraturan umum Yayasan?',
  'Bagaimana syarat pendaftaran PPDB jalur prestasi di Yayasan Al Hasra?',
  'Apa aturan penggunaan smartphone dan syarat kehadiran minimal siswa SMA Al Hasra?',
];

export function ChatbotView({
  user,
  initialPrompt,
  onClearInitialPrompt,
  onOpenDocument,
}: ChatbotViewProps) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [institutionFilter, setInstitutionFilter] = useState<string>('all');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadSessions = async () => {
    try {
      const res = await apiFetch<{ sessions: ChatSession[] }>('/api/chat/sessions');
      setSessions(res.sessions);
    } catch {
      // Abaikan jika sesi kosong
    }
  };

  useEffect(() => {
    loadSessions();
    apiFetch<{ institutions: Institution[] }>('/api/institutions')
      .then((res) => setInstitutions(res.institutions))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialPrompt) {
      setInput(initialPrompt);
      onClearInitialPrompt();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleSelectSession = async (sessionId: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ session: ChatSession; messages: ChatMessage[] }>(
        `/api/chat/sessions/${encodeURIComponent(sessionId)}`,
      );
      setActiveSessionId(res.session.id);
      setMessages(res.messages);
      if (res.session.institutionFilter) {
        setInstitutionFilter(res.session.institutionFilter);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat percakapan.');
    }
  };

  const handleNewChat = () => {
    setActiveSessionId(null);
    setMessages([]);
    setError(null);
  };

  const sendQuestion = async (questionText: string) => {
    const clean = questionText.trim();
    if (!clean || sending) return;

    setError(null);
    setSending(true);
    setInput('');

    const optimisticId = `temp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        sessionId: activeSessionId || 'pending',
        role: 'user',
        content: clean,
        citations: [],
        conflictDetected: false,
        conflictSummary: null,
        distinctionNote: null,
        found: true,
        feedback: null,
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const res = await apiFetch<{
        session: ChatSession;
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
      }>('/api/chat/ask', {
        method: 'POST',
        body: JSON.stringify({
          question: clean,
          sessionId: activeSessionId,
          institutionFilter: institutionFilter === 'all' ? null : institutionFilter,
        }),
      });

      setActiveSessionId(res.session.id);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticId),
        res.userMessage,
        res.assistantMessage,
      ]);
      loadSessions();
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setInput(clean);
      setError(err instanceof Error ? err.message : 'Gagal menghubungi AI Assistant.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendQuestion(input);
  };

  const handleFeedback = async (messageId: string, feedback: -1 | 1) => {
    try {
      await apiFetch(`/api/chat/messages/${encodeURIComponent(messageId)}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ feedback }),
      });
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, feedback } : m)),
      );
    } catch {
      // Abaikan error minor feedback
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-[calc(100vh-11rem)]">
      {/* Sidebar Riwayat Percakapan */}
      <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-4 flex flex-col max-h-[680px]">
        <button
          type="button"
          onClick={handleNewChat}
          className="w-full py-2.5 px-4 bg-[#5E4014] hover:bg-[#78521A] text-white text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
        >
          <MessageSquarePlus className="w-4 h-4" />
          <span>Percakapan Baru</span>
        </button>

        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2 text-xs font-semibold text-slate-500">
          <History className="w-3.5 h-3.5" />
          <span>Riwayat Percakapan</span>
        </div>

        <div className="mt-2 flex-1 overflow-y-auto space-y-1">
          {sessions.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">
              Belum ada riwayat percakapan tersimpan.
            </p>
          ) : (
            sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => handleSelectSession(s.id)}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-xs transition-colors cursor-pointer ${
                  activeSessionId === s.id
                    ? 'bg-[#5E4014]/12 text-[#4A3210] font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <p className="truncate">{s.title}</p>
                <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                  {new Date(s.updatedAt).toLocaleDateString('id-ID')}
                </p>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Area Percakapan Utama */}
      <section className="lg:col-span-9 bg-white border border-slate-200 rounded-xl flex flex-col max-h-[760px]">
        {/* Toolbar Filter Lembaga */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 rounded-t-xl">
          <div>
            <h2 className="font-display text-sm font-bold text-[#0F2342]">
              Asisten Kebijakan Resmi Yayasan Al Hasra
            </h2>
            <p className="text-xs text-slate-500">
              Hak akses aktif: {user.role} · Terverifikasi terhadap dokumen berstatus Disahkan
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-slate-400" />
            <label htmlFor="chat-institution-filter" className="sr-only">
              Filter Lembaga
            </label>
            <select
              id="chat-institution-filter"
              value={institutionFilter}
              onChange={(e) => setInstitutionFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-[#0F2342] focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20"
            >
              <option value="all">Semua Unit Al Hasra</option>
              {institutions.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Daftar Pesan */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.length === 0 ? (
            <div className="py-8 max-w-2xl mx-auto">
              <div className="text-center mb-6">
                <h3 className="font-display text-xl font-bold text-[#0F2342]">
                  Tanyakan Kebijakan, SK, atau SOP Resmi
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  AI hanya menjawab berdasarkan dokumen resmi yang berlaku dan mencantumkan nomor SK,
                  pasal, serta halaman sumber.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendQuestion(prompt)}
                    className="p-3.5 text-left text-xs text-slate-700 bg-slate-50 hover:bg-[#FBF4DE]/60 border border-slate-200 hover:border-[#C69214]/50 rounded-xl transition-colors leading-relaxed cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'user' ? (
                  <div className="max-w-xl bg-[#4A3210] text-white px-4 py-3 rounded-xl text-sm leading-relaxed">
                    {msg.content}
                  </div>
                ) : (
                  <div className="w-full max-w-3xl bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                    {/* Peringatan Konflik Peraturan */}
                    {msg.conflictDetected && msg.conflictSummary && (
                      <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 flex items-start gap-2.5 text-xs text-amber-950">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">Deteksi Perbedaan / Konflik Peraturan</p>
                          <p className="mt-0.5 leading-relaxed">{msg.conflictSummary}</p>
                        </div>
                      </div>
                    )}

                    {/* Pemberitahuan Sumber Tidak Ditemukan */}
                    {!msg.found && (
                      <div className="p-3 rounded-lg bg-slate-100 border border-slate-300 flex items-center gap-2 text-xs font-medium text-slate-700">
                        <ShieldAlert className="w-4 h-4 text-slate-600 shrink-0" />
                        <span>Sumber resmi belum ditemukan dalam cakupan hak akses Knowledge Base.</span>
                      </div>
                    )}

                    {/* Konten Jawaban */}
                    <div className="text-sm text-[#0F1E36] whitespace-pre-wrap leading-relaxed">
                      {msg.content}
                    </div>

                    {/* Pemisahan Kebijakan Yayasan vs Lembaga */}
                    {msg.distinctionNote && (
                      <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3.5 py-2.5">
                        <span className="font-semibold text-[#0F2342]">Lingkup Kebijakan: </span>
                        {msg.distinctionNote}
                      </div>
                    )}

                    {/* Referensi Sumber Dokumen */}
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <p className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 text-[#C69214]" />
                          <span>Referensi Dokumen Resmi ({msg.citations.length})</span>
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {msg.citations.map((cit, idx) => (
                            <button
                              key={`${cit.documentId}-${idx}`}
                              type="button"
                              onClick={() => onOpenDocument(cit.documentId, cit.excerpt)}
                              className="text-left p-3 bg-white hover:bg-[#FBF4DE]/50 border border-slate-200 hover:border-[#C69214] rounded-lg transition-colors cursor-pointer"
                            >
                              <p className="text-xs font-semibold text-[#0F2342] line-clamp-1">
                                {cit.documentTitle}
                              </p>
                              <p className="mt-1 text-[11px] font-mono text-slate-600 truncate">
                                {cit.documentNumber} · v{cit.version}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                                {cit.institutionName} · {cit.articleOrSection} · Hal. {cit.pageNumber}
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Umpan Balik Kepuasan */}
                    <div className="pt-2 flex items-center justify-between text-xs text-slate-500">
                      <span className="tabular-nums">
                        {new Date(msg.createdAt).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span>Apakah jawaban ini membantu?</span>
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg.id, 1)}
                          aria-label="Jawaban membantu"
                          className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                            msg.feedback === 1
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                              : 'bg-white border-slate-200 text-slate-500 hover:text-[#0F2342]'
                          }`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(msg.id, -1)}
                          aria-label="Jawaban kurang tepat"
                          className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                            msg.feedback === -1
                              ? 'bg-red-50 border-red-300 text-red-700'
                              : 'bg-white border-slate-200 text-slate-500 hover:text-[#0F2342]'
                          }`}
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-5 py-4 text-sm text-slate-600">
                Menelusuri dokumen resmi Al Hasra dan menyusun jawaban berbasis referensi...
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Error Banner */}
        {error && (
          <div role="alert" className="mx-5 mb-3 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        {/* Input Pertanyaan */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 bg-slate-50/70 rounded-b-xl flex gap-3">
          <label htmlFor="chatbot-question-input" className="sr-only">
            Tulis pertanyaan kebijakan
          </label>
          <input
            id="chatbot-question-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={sending}
            placeholder="Ajukan pertanyaan kebijakan, SK, SOP, atau peraturan Yayasan Al Hasra..."
            className="flex-1 px-4 py-2.5 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="px-5 py-2.5 bg-[#5E4014] hover:bg-[#78521A] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Kirim</span>
            <Send className="w-4 h-4" />
          </button>
        </form>
      </section>
    </div>
  );
}
