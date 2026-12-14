import type { UserRole } from '../shared/types.ts';

let memoryToken: string | null = null;
let previewRole: UserRole | null = null;
let previewInstitution: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
  if (!token) {
    previewRole = null;
    previewInstitution = null;
  }
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setPreviewPerspective(role: UserRole | null, institutionId: string | null) {
  previewRole = role;
  previewInstitution = institutionId;
}

export function getPreviewPerspective(): { role: UserRole | null; institutionId: string | null } {
  return { role: previewRole, institutionId: previewInstitution };
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (previewRole) {
    headers.set('X-Preview-Role', previewRole);
  }
  if (previewInstitution) {
    headers.set('X-Preview-Institution', previewInstitution);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as { error?: string };
      throw new Error(data.error || `Permintaan gagal (${res.status}).`);
    }
    if (res.status === 404) {
      throw new Error(
        `Endpoint ${url} belum tersedia pada server aktif (404). Muat ulang halaman (Refresh) atau publikasikan ulang aplikasi.`,
      );
    }
    throw new Error(`Permintaan gagal (${res.status}).`);
  }

  return (await res.json()) as T;
}

export async function downloadDocumentFile(documentId: string, fallbackName: string): Promise<void> {
  const headers = new Headers();
  if (memoryToken) headers.set('Authorization', `Bearer ${memoryToken}`);
  if (previewRole) headers.set('X-Preview-Role', previewRole);
  if (previewInstitution) headers.set('X-Preview-Institution', previewInstitution);

  const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/download`, { headers });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Gagal mengunduh dokumen.');
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const fileName = match ? match[1] : fallbackName;

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
