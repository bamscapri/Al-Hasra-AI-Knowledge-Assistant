import React, { useEffect, useState } from 'react';
import { Building2, Edit3, MapPin, UserCheck, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Institution, UserProfile } from '../shared/types.ts';
import { ROLE_CAPABILITIES } from '../shared/rbac.ts';

interface InstitutionsViewProps {
  user: UserProfile;
}

export function InstitutionsView({ user }: InstitutionsViewProps) {
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [editing, setEditing] = useState<Institution | null>(null);
  const [headName, setHeadName] = useState('');
  const [headTitle, setHeadTitle] = useState('');
  const [description, setDescription] = useState('');
  const [address, setAddress] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canManage = ROLE_CAPABILITIES[user.role].canManageInstitutions;

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ institutions: Institution[] }>('/api/institutions');
      setInstitutions(res.institutions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data lembaga.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openEdit = (inst: Institution) => {
    setEditing(inst);
    setHeadName(inst.headName);
    setHeadTitle(inst.headTitle);
    setDescription(inst.description);
    setAddress(inst.address);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/institutions/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ headName, headTitle, description, address }),
      });
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan lembaga.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="font-display text-lg font-bold text-[#0F2342]">
          Struktur Organisasi Yayasan Al Hasra
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Pusat kebijakan Yayasan beserta 4 unit pendidikan dan keagamaan di bawah naungannya.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-500">Memuat data lembaga...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {institutions.map((inst) => (
            <article
              key={inst.id}
              className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-[#4A3210] text-[#F3CF67] flex items-center justify-center shrink-0">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs font-mono text-slate-500">
                        {inst.code} · {inst.type}
                      </p>
                      <h3 className="font-display text-base font-bold text-[#0F2342]">
                        {inst.name}
                      </h3>
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openEdit(inst)}
                      aria-label={`Ubah ${inst.name}`}
                      className="p-2 rounded-lg text-slate-500 hover:text-[#0F2342] hover:bg-slate-100 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <p className="mt-3 text-sm text-slate-600 leading-relaxed">{inst.description}</p>
              </div>

              <div className="pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-[#C69214] shrink-0" />
                  <span>
                    <strong className="text-[#0F2342]">{inst.headName}</strong> ({inst.headTitle})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>{inst.address}</span>
                </div>
                <div className="pt-1 flex items-center justify-between text-xs font-mono text-slate-500 tabular-nums">
                  <span>Dokumen aktif: {inst.activeDocumentCount ?? 0}</span>
                  <span>Total arsip: {inst.documentCount ?? 0}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1B07]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Data Lembaga"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="font-display text-base font-bold text-[#0F2342]">
                Perbarui Profil {editing.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Tutup modal edit lembaga"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div>
                <label htmlFor="inst-head" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Pimpinan
                </label>
                <input
                  id="inst-head"
                  type="text"
                  required
                  value={headName}
                  onChange={(e) => setHeadName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="inst-title" className="block text-xs font-semibold text-slate-700 mb-1">
                  Jabatan Pimpinan
                </label>
                <input
                  id="inst-title"
                  type="text"
                  required
                  value={headTitle}
                  onChange={(e) => setHeadTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="inst-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                  Deskripsi Mandat
                </label>
                <textarea
                  id="inst-desc"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="inst-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                  Alamat Unit
                </label>
                <input
                  id="inst-addr"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#5E4014] hover:bg-[#78521A] rounded-lg cursor-pointer"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
