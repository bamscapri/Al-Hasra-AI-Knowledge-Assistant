import React, { useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, UserCog, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { UserProfile } from '../shared/types.ts';

interface AccountModalProps {
  user: UserProfile;
  onClose: () => void;
  onUpdated: (updatedUser: UserProfile) => void;
}

export function AccountModal({ user, onClose, onUpdated }: AccountModalProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword || confirmPassword) {
      if (!currentPassword) {
        setError('Masukkan kata sandi saat ini untuk mengganti kata sandi.');
        return;
      }
      if (newPassword.length < 8) {
        setError('Kata sandi baru wajib minimal 8 karakter.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('Konfirmasi kata sandi baru tidak cocok.');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/account', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          currentPassword: newPassword ? currentPassword : undefined,
          newPassword: newPassword || undefined,
        }),
      });
      onUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(
        newPassword
          ? 'Profil dan kata sandi akun Anda berhasil diperbarui.'
          : 'Nama profil akun berhasil diperbarui.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui akun.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1B07]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan Akun Saya"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/60">
          <div className="flex items-center gap-2.5">
            <UserCog className="w-5 h-5 text-[#0F2342]" />
            <h3 className="font-display text-base font-bold text-[#0F2342]">Akun & Keamanan Saya</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal akun"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-5 max-h-[85vh] overflow-y-auto">
          {/* Ringkasan Identitas Akun */}
          <div className="p-4 rounded-xl bg-[#FBF5E6] border border-[#E0CC9C] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <p className="text-slate-500">Email Institusi</p>
              <p className="font-mono font-semibold text-[#0F2342] mt-0.5 truncate">{user.email}</p>
            </div>
            <div>
              <p className="text-slate-500">Peran Otoritas</p>
              <p className="font-semibold text-[#0F2342] mt-0.5 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-[#C69214]" />
                <span>{user.role}</span>
              </p>
            </div>
            <div>
              <p className="text-slate-500">Unit Lembaga</p>
              <p className="font-semibold text-slate-800 mt-0.5">{user.institutionName ?? user.institutionId}</p>
            </div>
            <div>
              <p className="text-slate-500">Status Akun</p>
              <p className="font-semibold text-emerald-700 mt-0.5">{user.isActive ? 'Aktif' : 'Nonaktif'}</p>
            </div>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {success && (
            <div
              role="status"
              className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          <div>
            <label htmlFor="account-fullname" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Nama Lengkap
            </label>
            <input
              id="account-fullname"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2342]/20 focus:border-[#0F2342]"
            />
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#C69214]" />
              <p className="text-xs font-bold text-[#0F2342] uppercase tracking-wide">
                Ubah Kata Sandi (Opsional)
              </p>
            </div>

            <div>
              <label htmlFor="account-current-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                Kata Sandi Saat Ini
              </label>
              <input
                id="account-current-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Wajib diisi jika ingin mengganti sandi"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="account-new-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Sandi Baru
                </label>
                <input
                  id="account-new-pw"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="account-confirm-pw" className="block text-xs font-semibold text-slate-700 mb-1">
                  Konfirmasi Sandi Baru
                </label>
                <input
                  id="account-confirm-pw"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi kata sandi baru"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#5E4014] hover:bg-[#78521A] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Perubahan Akun'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
