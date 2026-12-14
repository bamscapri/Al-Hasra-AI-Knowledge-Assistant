import type { AccessLevel, DocumentStatus, UserProfile, UserRole } from './types';

export interface RoleCapability {
  canViewConfidentialFoundation: boolean;
  canViewDraftAndRevoked: boolean;
  canManageAllDocuments: boolean;
  canManageOwnInstitutionDocuments: boolean;
  canManageUsers: boolean;
  canManageInstitutions: boolean;
  canViewAnalytics: boolean;
  canViewAuditLogs: boolean;
  canManageSettings: boolean;
  canPreviewRoles: boolean;
}

export const ROLE_CAPABILITIES: Record<UserRole, RoleCapability> = {
  'Ketua Yayasan': {
    canViewConfidentialFoundation: true,
    canViewDraftAndRevoked: true,
    canManageAllDocuments: true,
    canManageOwnInstitutionDocuments: true,
    canManageUsers: true,
    canManageInstitutions: true,
    canViewAnalytics: true,
    canViewAuditLogs: true,
    canManageSettings: true,
    canPreviewRoles: true,
  },
  'Pengurus Yayasan': {
    canViewConfidentialFoundation: true,
    canViewDraftAndRevoked: true,
    canManageAllDocuments: true,
    canManageOwnInstitutionDocuments: true,
    canManageUsers: false,
    canManageInstitutions: true,
    canViewAnalytics: true,
    canViewAuditLogs: true,
    canManageSettings: false,
    canPreviewRoles: false,
  },
  'Koordinator SPMI': {
    canViewConfidentialFoundation: true,
    canViewDraftAndRevoked: true,
    canManageAllDocuments: true,
    canManageOwnInstitutionDocuments: true,
    canManageUsers: false,
    canManageInstitutions: false,
    canViewAnalytics: true,
    canViewAuditLogs: true,
    canManageSettings: false,
    canPreviewRoles: false,
  },
  Administrator: {
    canViewConfidentialFoundation: true,
    canViewDraftAndRevoked: true,
    canManageAllDocuments: true,
    canManageOwnInstitutionDocuments: true,
    canManageUsers: true,
    canManageInstitutions: true,
    canViewAnalytics: true,
    canViewAuditLogs: true,
    canManageSettings: true,
    canPreviewRoles: true,
  },
  'Kepala Sekolah': {
    canViewConfidentialFoundation: false,
    canViewDraftAndRevoked: true,
    canManageAllDocuments: false,
    canManageOwnInstitutionDocuments: true,
    canManageUsers: false,
    canManageInstitutions: false,
    canViewAnalytics: true,
    canViewAuditLogs: false,
    canManageSettings: false,
    canPreviewRoles: false,
  },
  'Pengelola Islamic Center': {
    canViewConfidentialFoundation: false,
    canViewDraftAndRevoked: true,
    canManageAllDocuments: false,
    canManageOwnInstitutionDocuments: true,
    canManageUsers: false,
    canManageInstitutions: false,
    canViewAnalytics: true,
    canViewAuditLogs: false,
    canManageSettings: false,
    canPreviewRoles: false,
  },
  Guru: {
    canViewConfidentialFoundation: false,
    canViewDraftAndRevoked: false,
    canManageAllDocuments: false,
    canManageOwnInstitutionDocuments: false,
    canManageUsers: false,
    canManageInstitutions: false,
    canViewAnalytics: false,
    canViewAuditLogs: false,
    canManageSettings: false,
    canPreviewRoles: false,
  },
  Karyawan: {
    canViewConfidentialFoundation: false,
    canViewDraftAndRevoked: false,
    canManageAllDocuments: false,
    canManageOwnInstitutionDocuments: false,
    canManageUsers: false,
    canManageInstitutions: false,
    canViewAnalytics: false,
    canViewAuditLogs: false,
    canManageSettings: false,
    canPreviewRoles: false,
  },
};

export interface DocumentAccessTarget {
  institutionId: string;
  accessLevel: AccessLevel;
  status: DocumentStatus;
}

/**
 * Menentukan apakah pengguna berhak membaca dokumen tertentu.
 * Memenuhi Aturan AI #8 & #9 serta Arsitektur Keamanan RBAC.
 */
export function canAccessDocument(
  user: Pick<UserProfile, 'role' | 'institutionId' | 'isActive'>,
  doc: DocumentAccessTarget,
  options: { includeNonRatified?: boolean } = {},
): boolean {
  if (!user.isActive) return false;
  const caps = ROLE_CAPABILITIES[user.role];
  if (!caps) return false;

  // Untuk pengguna non-manajemen (Guru/Karyawan), hanya dokumen berstatus 'Disahkan' yang dapat diakses
  if (!caps.canViewDraftAndRevoked && doc.status !== 'Disahkan') {
    return false;
  }

  // Untuk konteks RAG chatbot, secara default hanya dokumen resmi berstatus Disahkan (kecuali diminta manajemen untuk inspeksi)
  if (!options.includeNonRatified && doc.status !== 'Disahkan') {
    return false;
  }

  // Pimpinan Yayasan, Pengurus Yayasan, Koordinator SPMI, dan Administrator dapat mengakses seluruh dokumen resmi lintas unit
  if (caps.canViewConfidentialFoundation) {
    return true;
  }

  const isFoundationOrOwnUnit =
    doc.institutionId === 'yayasan' || doc.institutionId === user.institutionId;

  if (doc.accessLevel === 'Publik') {
    return isFoundationOrOwnUnit;
  }

  if (doc.accessLevel === 'Internal') {
    return isFoundationOrOwnUnit;
  }

  // Dokumen 'Rahasia': hanya dapat diakses oleh Kepala Sekolah / Pengelola Islamic Center untuk unit miliknya sendiri
  if (doc.accessLevel === 'Rahasia') {
    return (
      (user.role === 'Kepala Sekolah' || user.role === 'Pengelola Islamic Center') &&
      doc.institutionId === user.institutionId
    );
  }

  return false;
}

/**
 * Memvalidasi hak mengubah/mengunggah/mengesahkan dokumen pada unit tertentu.
 */
export function canEditDocumentInInstitution(
  role: UserRole,
  userInstitutionId: string,
  targetInstitutionId: string,
): boolean {
  const caps = ROLE_CAPABILITIES[role];
  if (!caps) return false;
  if (caps.canManageAllDocuments) return true;
  if (caps.canManageOwnInstitutionDocuments) {
    return userInstitutionId === targetInstitutionId;
  }
  return false;
}
