export const USER_ROLES = [
  'Ketua Yayasan',
  'Pengurus Yayasan',
  'Koordinator SPMI',
  'Kepala Sekolah',
  'Pengelola Islamic Center',
  'Guru',
  'Karyawan',
  'Administrator',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const DOCUMENT_CATEGORIES = [
  'Kebijakan Yayasan',
  'Surat Keputusan (SK)',
  'SOP Operasional',
  'Pedoman Akademik',
  'Peraturan Kepegawaian',
  'Kebijakan Keuangan',
  'Pedoman SPMI',
  'Regulasi Umum',
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_STATUSES = [
  'Draft',
  'Review',
  'Disahkan',
  'Direvisi',
  'Dicabut',
] as const;

export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const ACCESS_LEVELS = ['Publik', 'Internal', 'Rahasia'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export interface Institution {
  id: string;
  code: string;
  name: string;
  type: 'Pusat Kebijakan' | 'Unit Pendidikan' | 'Unit Keagamaan';
  headName: string;
  headTitle: string;
  description: string;
  address: string;
  isActive: boolean;
  documentCount?: number;
  activeDocumentCount?: number;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  institutionId: string;
  institutionName?: string;
  isActive: boolean;
  createdAt: string;
}

export type RecoveryRequestType = 'password_reset' | 'account_lookup';
export type RecoveryRequestStatus = 'pending' | 'resolved' | 'dismissed';

export interface AccountRecoveryRequest {
  id: string;
  requestType: RecoveryRequestType;
  requestedEmail: string | null;
  requestedFullName: string | null;
  institutionId: string | null;
  institutionName?: string;
  note: string;
  matchedUserId: string | null;
  matchedUserName?: string | null;
  matchedUserEmail?: string | null;
  status: RecoveryRequestStatus;
  hasActiveCode: boolean;
  codeExpiresAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export interface PolicyDocument {
  id: string;
  title: string;
  documentNumber: string;
  institutionId: string;
  institutionName?: string;
  category: DocumentCategory;
  status: DocumentStatus;
  accessLevel: AccessLevel;
  version: string;
  approvedAt: string | null;
  effectiveAt: string | null;
  expiresAt: string | null;
  summary: string;
  rawText: string;
  fileName: string | null;
  fileMime: string | null;
  fileSize: number | null;
  storagePath: string | null;
  uploadedBy: string;
  chunkCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentRevision {
  id: string;
  documentId: string;
  version: string;
  status: DocumentStatus;
  changeNote: string;
  changedBy: string;
  createdAt: string;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  chunkIndex: number;
  articleOrSection: string;
  pageNumber: number;
  content: string;
  embedding: number[];
}

export interface Citation {
  documentId: string;
  documentTitle: string;
  documentNumber: string;
  institutionId: string;
  institutionName: string;
  category: string;
  status: string;
  version: string;
  accessLevel: AccessLevel;
  articleOrSection: string;
  pageNumber: number;
  excerpt: string;
  similarity: number;
}

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  institutionFilter: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  conflictDetected: boolean;
  conflictSummary: string | null;
  distinctionNote: string | null;
  found: boolean;
  feedback: -1 | 1 | null;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface AnalyticsSummary {
  totalDocuments: number;
  activeDocuments: number;
  expiredOrRevokedDocuments: number;
  draftOrReviewDocuments: number;
  totalQuestions: number;
  unansweredQuestionsCount: number;
  satisfactionRate: number;
  totalFeedbackCount: number;
  popularQuestions: Array<{ queryText: string; count: number }>;
  unansweredQuestions: Array<{
    id: string;
    queryText: string;
    userRole: string;
    institutionId: string;
    createdAt: string;
  }>;
  institutionStats: Array<{
    institutionId: string;
    institutionName: string;
    documentCount: number;
    activeDocumentCount: number;
    questionCount: number;
  }>;
}

export interface SystemSettings {
  similarityThreshold: number;
  maxChunksPerQuery: number;
  strictOfficialOnly: boolean;
  enableConflictDetection: boolean;
  prioritizeLatestRatified: boolean;
  fallbackMessage: string;
  databaseMode: 'supabase' | 'local-sqlite';
  supabaseConfigured: boolean;
  geminiConfigured: boolean;
}

export interface SupabaseTableSyncStatus {
  table: string;
  label: string;
  localCount: number | null;
  remoteCount: number | null;
  status: 'synced' | 'ahead-local' | 'ahead-remote' | 'missing-table' | 'unconfigured' | 'error';
  detail?: string;
}

export interface SupabaseSyncStatusResponse {
  configured: boolean;
  hasUrl: boolean;
  hasAnonKey: boolean;
  hasServiceRoleKey: boolean;
  projectHost: string | null;
  storageBucket: string;
  storageBucketReady: boolean | null;
  schemaReady: boolean;
  connectionOk: boolean;
  connectionMessage: string;
  lastSyncAt: string | null;
  lastSyncDirection: 'push' | 'pull' | 'test' | null;
  lastSyncSummary: string | null;
  tables: SupabaseTableSyncStatus[];
}

export interface SupabaseSyncResult {
  direction: 'push' | 'pull';
  syncedAt: string;
  summary: string;
  counts: {
    institutions: number;
    documents: number;
    revisions: number;
    chunks: number;
    storageFiles: number;
    profiles: number;
    auditLogs: number;
    settings: number;
  };
  warnings: string[];
}

export type AppNavPage =
  | 'dashboard'
  | 'chatbot'
  | 'knowledge-base'
  | 'documents'
  | 'institutions'
  | 'users'
  | 'analytics'
  | 'audit-log'
  | 'supabase-sync'
  | 'settings';
