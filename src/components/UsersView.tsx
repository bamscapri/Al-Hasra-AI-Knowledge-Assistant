import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, LifeBuoy, ShieldCheck, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  USER_ROLES,
  type AccountRecoveryRequest,
  type Institution,
  type UserProfile,
  type UserRole,
} from '../shared/types.ts';
import { ROLE_CAPABILITIES } from '../shared/rbac.ts';

interface UsersViewProps {
  user: UserProfile;
}

export function UsersView({ user }: UsersViewProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [recoveryRequests, setRecoveryRequests] = useState<AccountRecoveryRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('Guru');
  const [institutionId, setInstitutionId] = useState('sma');
  const [submitting, setSubmitting] = useState(false);

  // Modal Reset Sandi Langsung oleh Admin
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetting, setResetting] = useState(false);

  // Kode Verifikasi 6-Digit yang baru diterbitkan
  const [issuedCodeInfo, setIssuedCodeInfo] = useState<{
    requestId: string;
    email: string;
    code: string;
    expiresAt: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const canManage = ROLE_CAPABILITIES[user.role].canManageUsers;

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, iRes, rRes] = await Promise.all([
        apiFetch<{ users: UserProfile[] }>('/api/users'),
        apiFetch<{ institutions: Institution[] }>('/api/institutions'),
        canManage
          ? apiFetch<{ requests: AccountRecoveryRequest[] }>('/api/recovery-requests')
          : Promise.resolve({ requests: [] as AccountRecoveryRequest[] }),
      ]);
      setUsers(uRes.users);
      setInstitutions(iRes.institutions);
      setRecoveryRequests(rRes.requests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data pengguna.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [user.role]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({ fullName, email, password, role, institutionId }),
      });
      setShowCreate(false);
      setFullName('');
      setEmail('');
      setPassword('');
      setNotice('Akun pengguna baru berhasil dibuat.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah pengguna.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (target: UserProfile) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/users/${encodeURIComponent(target.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !target.isActive }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui status pengguna.');
    }
  };

  const handleRoleChange = async (target: UserProfile, nextRole: UserRole) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/users/${encodeURIComponent(target.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui peran.');
    }
  };

  const handleAdminResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/users/${encodeURIComponent(resetTarget.id)}/reset-password`,
        {
          method: 'POST',
          body: JSON.stringify({ newPassword: resetPasswordVal }),
        },
      );
      setNotice(`${res.message} (${resetTarget.email})`);
      setResetTarget(null);
      setResetPasswordVal('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyetel ulang kata sandi.');
    } finally {
      setResetting(false);
    }
  };

  const handleIssueCode = async (reqItem: AccountRecoveryRequest) => {
    setError(null);
    setNotice(null);
    setCopiedCode(false);
    try {
      const res = await apiFetch<{ code: string; expiresAt: string }>(
        `/api/recovery-requests/${encodeURIComponent(reqItem.id)}/issue-code`,
        { method: 'POST' },
      );
      setIssuedCodeInfo({
        requestId: reqItem.id,
        email: reqItem.matchedUserEmail || reqItem.requestedEmail || '-',
        code: res.code,
        expiresAt: res.expiresAt,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menerbitkan kode verifikasi.');
    }
  };

  const handleUpdateTicketStatus = async (
    requestId: string,
    status: 'resolved' | 'dismissed',
  ) => {
    setError(null);
    try {
      await apiFetch(`/api/recovery-requests/${encodeURIComponent(requestId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (issuedCodeInfo?.requestId === requestId) {
        setIssuedCodeInfo(null);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui status tiket.');
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
    } catch {
      setCopiedCode(false);
    }
  };

  const pendingCount = recoveryRequests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0F2342]">
            Manajemen Pengguna & Matriks Hak Akses
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Kelola 8 peran otoritas Al Hasra, pemulihan akun, dan penyetelan ulang kata sandi
            secara teraudit.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 bg-[#5E4014] hover:bg-[#78521A] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Tambah Pengguna</span>
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900"
        >
          {notice}
        </div>
      )}

      {/* Tabel Pengguna */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Nama & Email</th>
                <th className="py-3 px-4">Peran Otoritas</th>
                <th className="py-3 px-4">Unit Lembaga</th>
                <th className="py-3 px-4">Status</th>
                {canManage && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                    Memuat daftar pengguna...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-[#0F2342]">{u.fullName}</p>
                      <p className="text-xs font-mono text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      {canManage && u.id !== user.id ? (
                        <select
                          aria-label={`Ubah peran ${u.fullName}`}
                          value={u.role}
                          onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        >
                          {USER_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-semibold text-[#0F2342]">{u.role}</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700">{u.institutionName}</td>
                    <td className="py-3.5 px-4 text-xs font-semibold">
                      <span className={u.isActive ? 'text-emerald-700' : 'text-red-700'}>
                        {u.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    {canManage && (
                      <td className="py-3.5 px-4 text-right">
                        {u.id !== user.id ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(u);
                                setResetPasswordVal('');
                              }}
                              className="px-2.5 py-1.5 text-xs font-semibold text-[#0F2342] border border-slate-300 rounded-lg hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5 text-[#C69214]" />
                              <span>Reset Sandi</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(u)}
                              className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              {u.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Akun Anda</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Panel Permintaan Pemulihan Akun & Lupa Password */}
      {canManage && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <LifeBuoy className="w-4 h-4 text-[#C69214]" />
              <h3 className="font-display text-base font-bold text-[#0F2342]">
                Permintaan Pemulihan Akun & Kata Sandi ({pendingCount} Menunggu)
              </h3>
            </div>
          </div>

          {issuedCodeInfo && (
            <div className="p-4 rounded-xl bg-[#4A3210] text-white flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs text-[#F3CF67] font-semibold">
                  Kode Verifikasi Reset Kata Sandi (Berlaku 15 Menit)
                </p>
                <p className="text-xs text-slate-200 mt-0.5">
                  Berikan kode ini secara langsung kepada pemilik akun{' '}
                  <span className="font-mono font-semibold text-white">{issuedCodeInfo.email}</span>:
                </p>
                <p className="mt-2 font-mono text-2xl font-bold tracking-[0.25em] text-[#DDA92B]">
                  {issuedCodeInfo.code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopyCode(issuedCodeInfo.code)}
                className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedCode ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCode ? 'Tersalin' : 'Salin Kode'}</span>
              </button>
            </div>
          )}

          {recoveryRequests.length === 0 ? (
            <p className="text-xs text-slate-500">
              Belum ada permintaan lupa kata sandi atau bantuan pencarian akun.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {recoveryRequests.map((reqItem) => (
                <div
                  key={reqItem.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-slate-50/70"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-[#0F2342]">
                        #{reqItem.id.slice(0, 8).toUpperCase()}
                      </span>
                      <span className="font-semibold text-slate-700">
                        {reqItem.requestType === 'password_reset' ? 'Lupa Kata Sandi' : 'Lupa Akun / Email'}
                      </span>
                      <span
                        className={`font-semibold ${
                          reqItem.status === 'pending'
                            ? 'text-amber-700'
                            : reqItem.status === 'resolved'
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                        }`}
                      >
                        · {reqItem.status === 'pending' ? 'Menunggu' : reqItem.status === 'resolved' ? 'Selesai' : 'Ditutup'}
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-[#0F2342]">
                      {reqItem.requestType === 'password_reset'
                        ? reqItem.requestedEmail
                        : `${reqItem.requestedFullName} (${reqItem.institutionName || reqItem.institutionId || '-'})`}
                    </p>

                    {reqItem.matchedUserEmail ? (
                      <p className="text-xs text-emerald-700">
                        Cocok dengan akun terdaftar: {reqItem.matchedUserName} ({reqItem.matchedUserEmail})
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">
                        Belum otomatis cocok dengan akun aktif terdaftar.
                      </p>
                    )}

                    {reqItem.note && <p className="text-xs text-slate-600">Catatan: {reqItem.note}</p>}
                  </div>

                  {reqItem.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {reqItem.matchedUserId && (
                        <button
                          type="button"
                          onClick={() => handleIssueCode(reqItem)}
                          className="px-3 py-1.5 bg-[#5E4014] hover:bg-[#78521A] text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-[#F3CF67]" />
                          <span>{reqItem.hasActiveCode ? 'Terbitkan Ulang Kode' : 'Terbitkan Kode 6-Digit'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleUpdateTicketStatus(reqItem.id, 'resolved')}
                        className="px-3 py-1.5 border border-slate-300 hover:bg-slate-100 text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        Tandai Selesai
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Ringkasan Matriks Kewenangan 8 Peran */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-2 mb-4">
          <ShieldCheck className="w-4 h-4 text-[#C69214]" />
          <h3 className="font-display text-base font-bold text-[#0F2342]">
            Matriks Kewenangan 8 Peran Sistem
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {USER_ROLES.map((r) => {
            const c = ROLE_CAPABILITIES[r];
            return (
              <div key={r} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
                <p className="font-semibold text-[#0F2342]">{r}</p>
                <p className="text-slate-600">
                  Dokumen Rahasia Yayasan: {c.canViewConfidentialFoundation ? 'Ya' : 'Tidak'}
                </p>
                <p className="text-slate-600">
                  Kelola Dokumen:{' '}
                  {c.canManageAllDocuments
                    ? 'Semua Unit'
                    : c.canManageOwnInstitutionDocuments
                      ? 'Unit Sendiri'
                      : 'Baca Saja'}
                </p>
                <p className="text-slate-600">
                  Audit Log: {c.canViewAuditLogs ? 'Akses Penuh' : 'Terbatas'}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Modal Tambah Pengguna */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1B07]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Tambah Pengguna Baru"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="font-display text-base font-bold text-[#0F2342]">
                Tambah Akun Pengguna Baru
              </h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                aria-label="Tutup modal tambah pengguna"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 space-y-4">
              <div>
                <label htmlFor="new-user-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  id="new-user-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="new-user-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Institusi
                </label>
                <input
                  id="new-user-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="new-user-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Sandi Awal (min. 8 karakter)
                </label>
                <input
                  id="new-user-pass"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-user-role" className="block text-xs font-semibold text-slate-700 mb-1">
                    Peran
                  </label>
                  <select
                    id="new-user-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {USER_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="new-user-inst" className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit Lembaga
                  </label>
                  <select
                    id="new-user-inst"
                    value={institutionId}
                    onChange={(e) => setInstitutionId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {institutions.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#5E4014] hover:bg-[#78521A] rounded-lg cursor-pointer"
                >
                  {submitting ? 'Menyimpan...' : 'Buat Pengguna'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Reset Sandi Langsung oleh Admin */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1B07]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Reset Kata Sandi Pengguna"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="font-display text-base font-bold text-[#0F2342]">
                Setel Ulang Kata Sandi
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Tutup modal reset sandi"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAdminResetPassword} className="p-6 space-y-4">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <p className="font-semibold text-[#0F2342]">{resetTarget.fullName}</p>
                <p className="font-mono text-slate-500 mt-0.5">{resetTarget.email}</p>
              </div>

              <div>
                <label
                  htmlFor="admin-reset-pw"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Kata Sandi Baru (min. 8 karakter)
                </label>
                <input
                  id="admin-reset-pw"
                  type="password"
                  required
                  minLength={8}
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="Masukkan kata sandi baru"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={resetting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#5E4014] hover:bg-[#78521A] rounded-lg cursor-pointer"
                >
                  {resetting ? 'Menyimpan...' : 'Simpan Sandi Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
