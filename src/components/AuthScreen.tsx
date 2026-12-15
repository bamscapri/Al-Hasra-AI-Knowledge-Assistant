import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  HelpCircle,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { UserProfile } from '../shared/types.ts';
import { AlHasraLogo } from './AlHasraLogo.tsx';

type AuthMode = 'bootstrap' | 'login' | 'forgot-password' | 'forgot-account';

interface PublicInstitutionOption {
  id: string;
  name: string;
  type: string;
}

interface AuthScreenProps {
  bootstrapped: boolean;
  serverWarning?: string | null;
  onRetryConnection?: () => void;
  onAuthenticated: (user: UserProfile, token: string) => void;
}

export function AuthScreen({
  bootstrapped,
  serverWarning,
  onRetryConnection,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(bootstrapped ? 'login' : 'bootstrap');

  useEffect(() => {
    setMode((prev) => {
      if (prev === 'forgot-password' || prev === 'forgot-account') return prev;
      return bootstrapped ? 'login' : 'bootstrap';
    });
  }, [bootstrapped]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [adminRole, setAdminRole] = useState<'Administrator' | 'Ketua Yayasan'>('Administrator');

  // Lupa Kata Sandi state
  const [resetStep, setResetStep] = useState<'request' | 'verify'>('request');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [recoveryNote, setRecoveryNote] = useState('');

  // Lupa Akun state
  const [institutions, setInstitutions] = useState<PublicInstitutionOption[]>([]);
  const [lookupInstitutionId, setLookupInstitutionId] = useState('yayasan');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ticketRef, setTicketRef] = useState<string | null>(null);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    if (mode === 'forgot-account' && institutions.length === 0) {
      apiFetch<{ institutions: PublicInstitutionOption[] }>('/api/public/institutions')
        .then((res) => {
          setInstitutions(res.institutions);
          if (res.institutions.length > 0) {
            setLookupInstitutionId(res.institutions[0].id);
          }
        })
        .catch(() => {
          setInstitutions([
            { id: 'yayasan', name: 'Yayasan Al Hasra', type: 'Pusat Kebijakan' },
            { id: 'smp', name: 'SMP Al Hasra', type: 'Unit Pendidikan' },
            { id: 'sma', name: 'SMA Al Hasra', type: 'Unit Pendidikan' },
            { id: 'smk', name: 'SMK Al Hasra', type: 'Unit Pendidikan' },
            { id: 'islamic-center', name: 'Islamic Center Al Hasra', type: 'Unit Keagamaan' },
          ]);
        });
    }
  }, [mode, institutions.length]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
    setTicketRef(null);
    if (nextMode === 'forgot-password') {
      setResetStep('request');
      setResetCode('');
      setNewPassword('');
      setConfirmNewPassword('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      if (mode === 'bootstrap') {
        const res = await apiFetch<{ user: UserProfile; token: string }>('/api/auth/bootstrap', {
          method: 'POST',
          body: JSON.stringify({ fullName, email, password, role: adminRole }),
        });
        onAuthenticated(res.user, res.token);
      } else if (mode === 'login') {
        const res = await apiFetch<{ user: UserProfile; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        onAuthenticated(res.user, res.token);
      } else if (mode === 'forgot-password') {
        if (resetStep === 'request') {
          const res = await apiFetch<{ ticketRef: string; message: string }>(
            '/api/auth/forgot-password',
            {
              method: 'POST',
              body: JSON.stringify({ email, note: recoveryNote }),
            },
          );
          setTicketRef(res.ticketRef);
          setNotice(res.message);
          setResetStep('verify');
        } else {
          if (newPassword !== confirmNewPassword) {
            throw new Error('Konfirmasi kata sandi baru tidak cocok.');
          }
          const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({ email, code: resetCode, newPassword }),
          });
          setMode('login');
          setPassword('');
          setResetCode('');
          setNewPassword('');
          setConfirmNewPassword('');
          setTicketRef(null);
          setNotice(res.message);
        }
      } else if (mode === 'forgot-account') {
        const res = await apiFetch<{ ticketRef: string; message: string }>(
          '/api/auth/forgot-account',
          {
            method: 'POST',
            body: JSON.stringify({
              fullName,
              institutionId: lookupInstitutionId,
              note: recoveryNote,
            }),
          },
        );
        setTicketRef(res.ticketRef);
        setNotice(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Permintaan gagal diproses.');
    } finally {
      setLoading(false);
    }
  };

  const headingText =
    mode === 'bootstrap'
      ? 'Aktivasi Administrator Awal'
      : mode === 'forgot-password'
        ? 'Pemulihan Kata Sandi'
        : mode === 'forgot-account'
          ? 'Bantuan Lupa Akun Institusi'
          : 'Masuk ke Portal Pengetahuan';

  const subtitleText =
    mode === 'bootstrap'
      ? 'Buat akun pengelola pertama untuk mengaktifkan kontrol akses berbasis peran Yayasan Al Hasra.'
      : mode === 'forgot-password'
        ? resetStep === 'request'
          ? 'Ajukan permintaan reset kata sandi untuk email institusi Al Hasra Anda.'
          : 'Masukkan kode verifikasi 6-digit yang diberikan Administrator serta kata sandi baru Anda.'
        : mode === 'forgot-account'
          ? 'Lupa email institusi Anda? Kirim verifikasi identitas kepada Administrator Yayasan untuk pengecekan akun.'
          : 'Gunakan kredensial resmi akun Al Hasra Anda untuk mengakses kebijakan sesuai kewenangan.';

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#6B4A19] via-[#523710] to-[#35230A] flex flex-col lg:flex-row">
      {/* Panel Kiri: Identitas Visual & Institusi Al Hasra */}
      <div className="lg:w-[46%] bg-[#4A3210] lg:border-r lg:border-amber-200/15 text-white relative overflow-hidden flex flex-col justify-between p-8 lg:p-12 min-h-[280px] lg:min-h-screen">
        {!imgError && (
          <img
            src="/assets/aistudio/IMG_9078_7476fe24.jpg"
            alt="Gedung Pusat Pendidikan Yayasan Al Hasra"
            onError={() => setImgError(true)}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-45"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#2A1B07] via-[#523710]/80 to-[#7A541C]/55"
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center gap-3.5">
          <AlHasraLogo className="w-12 h-12 shrink-0" />
          <div>
            <p className="font-display font-bold text-base tracking-tight text-white">
              YAYASAN AL HASRA
            </p>
            <p className="text-xs text-[#F3CF67]">Knowledge Governance Portal</p>
          </div>
        </div>

        <div className="relative z-10 my-8 lg:my-auto max-w-md">
          <p className="text-xs font-medium tracking-wider uppercase text-[#F3CF67] mb-3">
            Pusat Kebijakan & Regulasi Terintegrasi
          </p>
          <h1 className="font-display text-3xl lg:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            Al Hasra AI Knowledge Assistant
          </h1>
          <p className="mt-4 text-sm lg:text-base text-amber-50/90 leading-relaxed">
            Asisten cerdas berbasis dokumen resmi untuk menelusuri Surat Keputusan, SOP operasional,
            pedoman akademik, serta tata kelola lintas unit Yayasan Al Hasra.
          </p>

          <div className="mt-8 pt-6 border-t border-amber-200/20 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-amber-50/90">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#F3CF67] shrink-0" />
              <span>Yayasan · SMP · SMA · SMK</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#F3CF67] shrink-0" />
              <span>Islamic Center Al Hasra</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-amber-200/75">
          Sistem Tata Kelola Pengetahuan Resmi · Yayasan Al Hasra Depok
        </div>
      </div>

      {/* Panel Kanan: Formulir Autentikasi & Pemulihan */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-16">
        <div className="w-full max-w-md bg-white border border-[#D4B475]/50 rounded-xl p-7 sm:p-9 shadow-xl">
          {(mode === 'forgot-password' || mode === 'forgot-account') && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0F2342] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Halaman Masuk</span>
            </button>
          )}

          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold text-[#0F2342]">{headingText}</h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{subtitleText}</p>
          </div>

          {serverWarning && !error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2"
            >
              <p className="leading-relaxed">{serverWarning}</p>
              {onRetryConnection && (
                <button
                  type="button"
                  onClick={onRetryConnection}
                  className="font-semibold underline text-[#6B4A19] hover:text-[#4A3210] cursor-pointer"
                >
                  Coba hubungkan ulang ke server
                </button>
              )}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 space-y-1.5"
            >
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <p className="leading-relaxed">{notice}</p>
              </div>
              {ticketRef && (
                <p className="text-xs font-mono font-semibold text-emerald-800 pl-6">
                  Kode Referensi Tiket: {ticketRef}
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'bootstrap' || mode === 'forgot-account') && (
              <div>
                <label htmlFor="auth-fullname" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Lengkap
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Contoh: H. Ahmad Fauzan, M.Pd."
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                  />
                </div>
              </div>
            )}

            {mode === 'bootstrap' && (
              <div>
                <label htmlFor="auth-role" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Peran Awal
                </label>
                <select
                  id="auth-role"
                  value={adminRole}
                  onChange={(e) => setAdminRole(e.target.value as 'Administrator' | 'Ketua Yayasan')}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                >
                  <option value="Administrator">Administrator Sistem</option>
                  <option value="Ketua Yayasan">Ketua Yayasan</option>
                </select>
              </div>
            )}

            {mode === 'forgot-account' && (
              <>
                <div>
                  <label
                    htmlFor="lookup-institution"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Unit Lembaga
                  </label>
                  <select
                    id="lookup-institution"
                    value={lookupInstitutionId}
                    onChange={(e) => setLookupInstitutionId(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                  >
                    {institutions.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {inst.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="lookup-note" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Jabatan / Keterangan Verifikasi (Opsional)
                  </label>
                  <textarea
                    id="lookup-note"
                    rows={2}
                    value={recoveryNote}
                    onChange={(e) => setRecoveryNote(e.target.value)}
                    placeholder="Contoh: Guru Matematika SMA Al Hasra, NIP/kontak unit..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                  />
                </div>
              </>
            )}

            {(mode === 'bootstrap' || mode === 'login' || mode === 'forgot-password') && (
              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Institusi
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@alhasra.or.id"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                  />
                </div>
              </div>
            )}

            {(mode === 'bootstrap' || mode === 'login') && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                    Kata Sandi
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot-password')}
                      className="text-xs font-medium text-[#0F2342] hover:text-[#C69214] transition-colors cursor-pointer"
                    >
                      Lupa kata sandi?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={mode === 'bootstrap' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'bootstrap' ? 'Minimal 8 karakter' : 'Masukkan kata sandi'}
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                  />
                </div>
              </div>
            )}

            {mode === 'forgot-password' && resetStep === 'request' && (
              <div>
                <label htmlFor="reset-note" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Catatan Tambahan untuk Administrator (Opsional)
                </label>
                <input
                  id="reset-note"
                  type="text"
                  value={recoveryNote}
                  onChange={(e) => setRecoveryNote(e.target.value)}
                  placeholder="Contoh: Unit SMP Al Hasra / kontak WA..."
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                />
              </div>
            )}

            {mode === 'forgot-password' && resetStep === 'verify' && (
              <>
                <div>
                  <label htmlFor="reset-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kode Verifikasi 6-Digit
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="reset-code"
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="Masukkan 6 digit kode"
                      className="w-full pl-9 pr-3 py-2.5 text-sm font-mono tracking-widest border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reset-new-password"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Kata Sandi Baru (min. 8 karakter)
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="reset-new-password"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reset-confirm-password"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Konfirmasi Kata Sandi Baru
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="reset-confirm-password"
                      type="password"
                      required
                      minLength={8}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Ulangi kata sandi baru"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
                    />
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-2.5 px-4 bg-[#6B4A19] hover:bg-[#523710] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>
                {loading
                  ? 'Memproses...'
                  : mode === 'bootstrap'
                    ? 'Aktifkan Akun & Masuk'
                    : mode === 'login'
                      ? 'Masuk ke Dashboard'
                      : mode === 'forgot-password'
                        ? resetStep === 'request'
                          ? 'Ajukan Reset Kata Sandi'
                          : 'Simpan Kata Sandi Baru'
                        : 'Kirim Permintaan Lupa Akun'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {mode === 'forgot-password' && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setResetStep(resetStep === 'request' ? 'verify' : 'request');
                }}
                className="text-xs font-medium text-[#0F2342] hover:text-[#C69214] transition-colors cursor-pointer"
              >
                {resetStep === 'request'
                  ? 'Sudah memiliki kode verifikasi 6-digit? Masukkan di sini'
                  : 'Ajukan ulang permintaan kode reset'}
              </button>
            </div>
          )}

          {mode === 'login' && (
            <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => switchMode('forgot-account')}
                className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-[#0F2342] transition-colors cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[#C69214]" />
                <span>Lupa akun / email institusi?</span>
              </button>

              {!bootstrapped && (
                <button
                  type="button"
                  onClick={() => switchMode('bootstrap')}
                  className="font-medium text-[#0F2342] hover:text-[#C69214] transition-colors cursor-pointer"
                >
                  Setup Admin Awal
                </button>
              )}
            </div>
          )}

          {mode === 'bootstrap' && (
            <div className="mt-5 pt-4 border-t border-slate-100 text-center">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-xs font-medium text-[#0F2342] hover:text-[#C69214] transition-colors cursor-pointer"
              >
                Sudah punya akun? Masuk di sini
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
