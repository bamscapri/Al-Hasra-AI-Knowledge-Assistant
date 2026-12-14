import React, { useEffect, useState } from 'react';
import {
  Edit3,
  Eye,
  FilePlus2,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { apiFetch, getAuthToken, getPreviewPerspective } from '../lib/api.ts';
import {
  ACCESS_LEVELS,
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATUSES,
  type AccessLevel,
  type DocumentCategory,
  type DocumentStatus,
  type Institution,
  type PolicyDocument,
  type UserProfile,
} from '../shared/types.ts';
import { canEditDocumentInInstitution, ROLE_CAPABILITIES } from '../shared/rbac.ts';

interface DocumentsViewProps {
  user: UserProfile;
  onOpenDocument: (documentId: string) => void;
}

export function DocumentsView({ user, onOpenDocument }: DocumentsViewProps) {
  const [docs, setDocs] = useState<Omit<PolicyDocument, 'rawText'>[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [filterInst, setFilterInst] = useState('all');
  const [filterCat, setFilterCat] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal unggah
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [upTitle, setUpTitle] = useState('');
  const [upNumber, setUpNumber] = useState('');
  const [upInst, setUpInst] = useState(user.institutionId || 'yayasan');
  const [upCat, setUpCat] = useState<DocumentCategory>('SOP Operasional');
  const [upStatus, setUpStatus] = useState<DocumentStatus>('Disahkan');
  const [upAccess, setUpAccess] = useState<AccessLevel>('Publik');
  const [upVersion, setUpVersion] = useState('1.0');
  const [upApprovedAt, setUpApprovedAt] = useState(new Date().toISOString().slice(0, 10));
  const [upEffectiveAt, setUpEffectiveAt] = useState(new Date().toISOString().slice(0, 10));
  const [upSummary, setUpSummary] = useState('');
  const [upRawText, setUpRawText] = useState('');
  const [upFile, setUpFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Modal edit metadata / status
  const [editingDoc, setEditingDoc] = useState<Omit<PolicyDocument, 'rawText'> | null>(null);
  const [editStatus, setEditStatus] = useState<DocumentStatus>('Disahkan');
  const [editVersion, setEditVersion] = useState('1.0');
  const [editAccess, setEditAccess] = useState<AccessLevel>('Publik');
  const [editNote, setEditNote] = useState('');

  const caps = ROLE_CAPABILITIES[user.role];
  const canCreateAny = caps.canManageAllDocuments || caps.canManageOwnInstitutionDocuments;

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterInst !== 'all') params.set('institutionId', filterInst);
      if (filterCat !== 'all') params.set('category', filterCat);
      if (filterStatus !== 'all') params.set('status', filterStatus);
      if (searchText.trim()) params.set('search', searchText.trim());

      const [dRes, iRes] = await Promise.all([
        apiFetch<{ documents: Omit<PolicyDocument, 'rawText'>[] }>(`/api/documents?${params}`),
        apiFetch<{ institutions: Institution[] }>('/api/institutions'),
      ]);
      setDocs(dRes.documents);
      setInstitutions(iRes.institutions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar dokumen.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [filterInst, filterCat, filterStatus, user.role, user.institutionId]);

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('title', upTitle);
      formData.append('documentNumber', upNumber);
      formData.append('institutionId', upInst);
      formData.append('category', upCat);
      formData.append('status', upStatus);
      formData.append('accessLevel', upAccess);
      formData.append('version', upVersion);
      formData.append('approvedAt', upApprovedAt);
      formData.append('effectiveAt', upEffectiveAt);
      formData.append('summary', upSummary);
      if (upRawText.trim()) formData.append('rawText', upRawText);
      if (upFile) formData.append('file', upFile);

      const headers = new Headers();
      const token = getAuthToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const preview = getPreviewPerspective();
      if (preview.role) headers.set('X-Preview-Role', preview.role);
      if (preview.institutionId) headers.set('X-Preview-Institution', preview.institutionId);

      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        headers,
        body: formData,
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Gagal mengunggah dokumen.');
      }

      setShowUploadModal(false);
      setUpTitle('');
      setUpNumber('');
      setUpSummary('');
      setUpRawText('');
      setUpFile(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah dokumen.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenEdit = (doc: Omit<PolicyDocument, 'rawText'>) => {
    setEditingDoc(doc);
    setEditStatus(doc.status);
    setEditVersion(doc.version);
    setEditAccess(doc.accessLevel);
    setEditNote('');
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch(`/api/documents/${encodeURIComponent(editingDoc.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: editStatus,
          version: editVersion,
          accessLevel: editAccess,
          changeNote: editNote || `Pembaruan status ke ${editStatus} (v${editVersion})`,
        }),
      });
      setEditingDoc(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui dokumen.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (doc: Omit<PolicyDocument, 'rawText'>) => {
    setError(null);
    try {
      await apiFetch(`/api/documents/${encodeURIComponent(doc.id)}`, {
        method: 'DELETE',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus dokumen.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0F2342]">
              Manajemen Dokumen Resmi
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Unggah PDF, DOCX, XLSX, atau teks kebijakan untuk ekstraksi otomatis dan indeks vektor RAG.
            </p>
          </div>

          {canCreateAny && (
            <button
              type="button"
              onClick={() => setShowUploadModal(true)}
              className="px-4 py-2 bg-[#5E4014] hover:bg-[#78521A] text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>Unggah Dokumen</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadData();
              }}
              placeholder="Cari judul atau nomor SK..."
              aria-label="Cari judul atau nomor SK"
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          <select
            value={filterInst}
            onChange={(e) => setFilterInst(e.target.value)}
            aria-label="Filter lembaga"
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">Semua Lembaga</option>
            {institutions.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>

          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value)}
            aria-label="Filter kategori"
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">Semua Kategori</option>
            {DOCUMENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            aria-label="Filter status"
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          >
            <option value="all">Semua Status</option>
            {DOCUMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Tabel Dokumen */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Dokumen & Nomor</th>
                <th className="py-3 px-4">Lembaga</th>
                <th className="py-3 px-4">Kategori</th>
                <th className="py-3 px-4">Versi</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Akses</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                    Memuat dokumen...
                  </td>
                </tr>
              ) : docs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-slate-500">
                    Tidak ada dokumen yang sesuai dengan filter atau hak akses Anda.
                  </td>
                </tr>
              ) : (
                docs.map((doc) => {
                  const canEdit = canEditDocumentInInstitution(
                    user.role,
                    user.institutionId,
                    doc.institutionId,
                  );
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 max-w-xs">
                        <button
                          type="button"
                          onClick={() => onOpenDocument(doc.id)}
                          className="text-left font-semibold text-[#0F2342] hover:text-[#C69214] transition-colors line-clamp-1 cursor-pointer"
                        >
                          {doc.title}
                        </button>
                        <p className="text-xs font-mono text-slate-500 mt-0.5 truncate">
                          {doc.documentNumber} · {doc.chunkCount ?? 0} chunks
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {doc.institutionName}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {doc.category}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        v{doc.version}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            doc.status === 'Disahkan'
                              ? 'text-emerald-700'
                              : doc.status === 'Dicabut'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }
                        >
                          {doc.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {doc.accessLevel}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenDocument(doc.id)}
                            aria-label={`Lihat ${doc.title}`}
                            className="p-1.5 rounded-md text-slate-500 hover:text-[#0F2342] hover:bg-slate-100 cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(doc)}
                                aria-label={`Edit ${doc.title}`}
                                className="p-1.5 rounded-md text-slate-500 hover:text-[#0F2342] hover:bg-slate-100 cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(doc)}
                                aria-label={`Hapus ${doc.title}`}
                                className="p-1.5 rounded-md text-slate-500 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Unggah Dokumen */}
      {showUploadModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1B07]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Unggah Dokumen Resmi"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="font-display text-base font-bold text-[#0F2342]">
                Unggah & Indeks Dokumen Kebijakan
              </h3>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                aria-label="Tutup modal unggah"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="up-title" className="block text-xs font-semibold text-slate-700 mb-1">
                    Judul Dokumen
                  </label>
                  <input
                    id="up-title"
                    type="text"
                    required
                    value={upTitle}
                    onChange={(e) => setUpTitle(e.target.value)}
                    placeholder="Contoh: SOP Penanganan Kesehatan UKS"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="up-number" className="block text-xs font-semibold text-slate-700 mb-1">
                    Nomor SK / Dokumen
                  </label>
                  <input
                    id="up-number"
                    type="text"
                    required
                    value={upNumber}
                    onChange={(e) => setUpNumber(e.target.value)}
                    placeholder="Contoh: SOP-019/SMP-AH/2026"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="up-inst" className="block text-xs font-semibold text-slate-700 mb-1">
                    Lembaga
                  </label>
                  <select
                    id="up-inst"
                    value={upInst}
                    onChange={(e) => setUpInst(e.target.value)}
                    disabled={!caps.canManageAllDocuments}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {institutions.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="up-cat" className="block text-xs font-semibold text-slate-700 mb-1">
                    Kategori
                  </label>
                  <select
                    id="up-cat"
                    value={upCat}
                    onChange={(e) => setUpCat(e.target.value as DocumentCategory)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {DOCUMENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="up-access" className="block text-xs font-semibold text-slate-700 mb-1">
                    Hak Akses
                  </label>
                  <select
                    id="up-access"
                    value={upAccess}
                    onChange={(e) => setUpAccess(e.target.value as AccessLevel)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {ACCESS_LEVELS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="up-status" className="block text-xs font-semibold text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    id="up-status"
                    value={upStatus}
                    onChange={(e) => setUpStatus(e.target.value as DocumentStatus)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {DOCUMENT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="up-version" className="block text-xs font-semibold text-slate-700 mb-1">
                    Versi
                  </label>
                  <input
                    id="up-version"
                    type="text"
                    value={upVersion}
                    onChange={(e) => setUpVersion(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="up-approved" className="block text-xs font-semibold text-slate-700 mb-1">
                    Tgl Pengesahan
                  </label>
                  <input
                    id="up-approved"
                    type="date"
                    value={upApprovedAt}
                    onChange={(e) => setUpApprovedAt(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="up-effective" className="block text-xs font-semibold text-slate-700 mb-1">
                    Tgl Berlaku
                  </label>
                  <input
                    id="up-effective"
                    type="date"
                    value={upEffectiveAt}
                    onChange={(e) => setUpEffectiveAt(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="up-file" className="block text-xs font-semibold text-slate-700 mb-1">
                  Berkas Dokumen (PDF, DOCX, XLSX, CSV, TXT)
                </label>
                <label
                  htmlFor="up-file"
                  className="flex items-center justify-center gap-2 p-4 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs text-slate-600"
                >
                  <UploadCloud className="w-4 h-4 text-[#0F2342]" />
                  <span>{upFile ? `${upFile.name} (${Math.round(upFile.size / 1024)} KB)` : 'Pilih file PDF / DOCX / XLSX / TXT (Opsional jika menempelkan teks di bawah)'}</span>
                  <input
                    id="up-file"
                    type="file"
                    accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md"
                    onChange={(e) => setUpFile(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label htmlFor="up-summary" className="block text-xs font-semibold text-slate-700 mb-1">
                  Ringkasan Kebijakan
                </label>
                <input
                  id="up-summary"
                  type="text"
                  value={upSummary}
                  onChange={(e) => setUpSummary(e.target.value)}
                  placeholder="Ringkasan singkat isi regulasi atau SOP..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="up-raw" className="block text-xs font-semibold text-slate-700 mb-1">
                  Naskah Teks Lengkap (otomatis terisi dari file saat diunggah, atau tempel langsung di sini)
                </label>
                <textarea
                  id="up-raw"
                  rows={5}
                  value={upRawText}
                  onChange={(e) => setUpRawText(e.target.value)}
                  placeholder="Tempelkan isi pasal-pasal dokumen di sini jika tidak mengunggah file..."
                  className="w-full px-3 py-2 text-xs font-sans border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowUploadModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#5E4014] hover:bg-[#78521A] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {submitting ? 'Mengekstrak & Mengindeks...' : 'Simpan & Indeks ke Knowledge Base'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit Status & Revisi */}
      {editingDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2A1B07]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Ubah Status Dokumen"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="font-display text-base font-bold text-[#0F2342]">
                Kelola Status & Revisi Dokumen
              </h3>
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                aria-label="Tutup modal edit"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-6 space-y-4">
              <p className="text-xs font-semibold text-[#0F2342]">{editingDoc.title}</p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="edit-status" className="block text-xs font-semibold text-slate-700 mb-1">
                    Status Dokumen
                  </label>
                  <select
                    id="edit-status"
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as DocumentStatus)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    {DOCUMENT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="edit-version" className="block text-xs font-semibold text-slate-700 mb-1">
                    Versi
                  </label>
                  <input
                    id="edit-version"
                    type="text"
                    value={editVersion}
                    onChange={(e) => setEditVersion(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="edit-access" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tingkat Akses
                </label>
                <select
                  id="edit-access"
                  value={editAccess}
                  onChange={(e) => setEditAccess(e.target.value as AccessLevel)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  {ACCESS_LEVELS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="edit-note" className="block text-xs font-semibold text-slate-700 mb-1">
                  Catatan Revisi
                </label>
                <input
                  id="edit-note"
                  type="text"
                  required
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="Contoh: Disahkan oleh Ketua Yayasan per Semester Genap"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDoc(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#5E4014] hover:bg-[#78521A] rounded-lg cursor-pointer"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
