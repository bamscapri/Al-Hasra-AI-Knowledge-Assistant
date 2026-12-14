import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AccessLevel,
  AccountRecoveryRequest,
  AnalyticsSummary,
  AuditLogEntry,
  ChatMessage,
  ChatSession,
  DocumentCategory,
  DocumentRevision,
  DocumentStatus,
  Institution,
  PolicyDocument,
  RecoveryRequestStatus,
  SupabaseSyncResult,
  SupabaseSyncStatusResponse,
  SupabaseTableSyncStatus,
  SystemSettings,
  UserProfile,
  UserRole,
} from '../../shared/types.ts';
import { canAccessDocument } from '../../shared/rbac.ts';
import {
  generateRecoveryCode,
  hashRecoveryCode,
  MAX_RECOVERY_ATTEMPTS,
  RECOVERY_CODE_TTL_MS,
  verifyRecoveryCodeHash,
} from './recoveryUtils.ts';
import {
  chunkDocumentText,
  cosineSimilarity,
  lexicalScore,
  statusPriorityScore,
} from '../rag/chunker.ts';
import { generateEmbedding, MANDATED_NOT_FOUND_RESPONSE, type RetrievedChunkContext } from '../rag/gemini.ts';
import { SEED_DOCUMENTS, SEED_INSTITUTIONS } from './seedData.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = process.env.ALHASRA_DB_PATH?.trim() || path.join(DATA_DIR, 'alhasra.sqlite');

const SIGNING_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return Boolean(url && key && url.startsWith('http'));
}

function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  return createClient(
    process.env.SUPABASE_URL!.trim(),
    process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export interface SessionTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  exp: number;
}

export function signSessionToken(user: UserProfile): string {
  const payload: SessionTokenPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SIGNING_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.sub || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

class AlHasraDataStore {
  private db: DatabaseSync;
  private seedPromise: Promise<void> | null = null;

  constructor() {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    this.db = new DatabaseSync(DB_PATH);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS institutions (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        head_name TEXT NOT NULL DEFAULT '',
        head_title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL,
        institution_id TEXT NOT NULL REFERENCES institutions(id),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        document_number TEXT NOT NULL,
        institution_id TEXT NOT NULL REFERENCES institutions(id),
        category TEXT NOT NULL,
        status TEXT NOT NULL,
        access_level TEXT NOT NULL,
        version TEXT NOT NULL DEFAULT '1.0',
        approved_at TEXT,
        effective_at TEXT,
        expires_at TEXT,
        summary TEXT NOT NULL DEFAULT '',
        raw_text TEXT NOT NULL DEFAULT '',
        file_name TEXT,
        file_mime TEXT,
        file_size INTEGER,
        storage_path TEXT,
        uploaded_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS document_revisions (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        version TEXT NOT NULL,
        status TEXT NOT NULL,
        change_note TEXT NOT NULL,
        changed_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS document_chunks (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        article_or_section TEXT NOT NULL DEFAULT '',
        page_number INTEGER NOT NULL DEFAULT 1,
        content TEXT NOT NULL,
        embedding_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS chat_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        institution_filter TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        citations_json TEXT NOT NULL DEFAULT '[]',
        conflict_detected INTEGER NOT NULL DEFAULT 0,
        conflict_summary TEXT,
        distinction_note TEXT,
        found INTEGER NOT NULL DEFAULT 1,
        feedback INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS query_analytics (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        user_role TEXT NOT NULL,
        institution_id TEXT NOT NULL,
        query_text TEXT NOT NULL,
        answered INTEGER NOT NULL DEFAULT 1,
        conflict_detected INTEGER NOT NULL DEFAULT 0,
        matched_document_ids_json TEXT NOT NULL DEFAULT '[]',
        satisfaction INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_id TEXT NOT NULL,
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_by TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS account_recovery_requests (
        id TEXT PRIMARY KEY,
        request_type TEXT NOT NULL,
        requested_email TEXT,
        requested_full_name TEXT,
        institution_id TEXT,
        note TEXT NOT NULL DEFAULT '',
        matched_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        code_hash TEXT,
        code_expires_at TEXT,
        failed_attempts INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending',
        resolved_by TEXT,
        resolved_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  async ensureSeeded(): Promise<void> {
    if (!this.seedPromise) {
      this.seedPromise = this.runSeed().catch((err) => {
        this.seedPromise = null;
        throw err;
      });
    }
    return this.seedPromise;
  }

  private async runSeed(): Promise<void> {

    const instCountRow = this.db.prepare('SELECT COUNT(*) as cnt FROM institutions').get() as { cnt: number };
    if (instCountRow.cnt === 0) {
      const insertInst = this.db.prepare(`
        INSERT INTO institutions (id, code, name, type, head_name, head_title, description, address, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const inst of SEED_INSTITUTIONS) {
        insertInst.run(
          inst.id,
          inst.code,
          inst.name,
          inst.type,
          inst.headName,
          inst.headTitle,
          inst.description,
          inst.address,
          inst.isActive ? 1 : 0,
        );
      }
    }

    const settingsCount = this.db.prepare('SELECT COUNT(*) as cnt FROM system_settings').get() as { cnt: number };
    if (settingsCount.cnt === 0) {
      const insertSetting = this.db.prepare(
        'INSERT INTO system_settings (key, value, updated_by) VALUES (?, ?, ?)',
      );
      insertSetting.run('similarityThreshold', '0.22', 'System');
      insertSetting.run('maxChunksPerQuery', '6', 'System');
      insertSetting.run('strictOfficialOnly', 'true', 'System');
      insertSetting.run('enableConflictDetection', 'true', 'System');
      insertSetting.run('prioritizeLatestRatified', 'true', 'System');
      insertSetting.run('fallbackMessage', MANDATED_NOT_FOUND_RESPONSE, 'System');
    }

    const docCountRow = this.db.prepare('SELECT COUNT(*) as cnt FROM documents').get() as { cnt: number };
    if (docCountRow.cnt === 0) {
      for (const doc of SEED_DOCUMENTS) {
        await this.insertDocumentWithChunks({
          id: doc.id,
          title: doc.title,
          documentNumber: doc.documentNumber,
          institutionId: doc.institutionId,
          category: doc.category,
          status: doc.status,
          accessLevel: doc.accessLevel,
          version: doc.version,
          approvedAt: doc.approvedAt,
          effectiveAt: doc.effectiveAt,
          expiresAt: doc.expiresAt,
          summary: doc.summary,
          rawText: doc.rawText,
          fileName: `${doc.documentNumber.replaceAll('/', '-')}.txt`,
          fileMime: 'text/plain',
          fileSize: Buffer.byteLength(doc.rawText, 'utf8'),
          storagePath: null,
          uploadedBy: doc.uploadedBy,
          changeNote: 'Inisialisasi dokumen resmi Yayasan Al Hasra ke Knowledge Base',
        });
      }

      // Seed analitik awal agar dashboard & analytics menampilkan histori realistis
      const seedQueries = [
        {
          role: 'Guru',
          inst: 'sma',
          q: 'Berapa jatah cuti tahunan untuk guru tetap Yayasan Al Hasra?',
          answered: 1,
          sat: 1,
        },
        {
          role: 'Kepala Sekolah',
          inst: 'smk',
          q: 'Bagaimana aturan jam hadir guru piket dan K3 bengkel SMK Al Hasra?',
          answered: 1,
          sat: 1,
        },
        {
          role: 'Karyawan',
          inst: 'yayasan',
          q: 'Ketentuan seragam dinas hari Senin sampai Jumat di Al Hasra',
          answered: 1,
          sat: 1,
        },
        {
          role: 'Pengelola Islamic Center',
          inst: 'islamic-center',
          q: 'Prosedur peminjaman aula masjid Islamic Center Al Hasra',
          answered: 1,
          sat: 1,
        },
        {
          role: 'Guru',
          inst: 'smp',
          q: 'Jadwal dan syarat pengajuan dana hibah kendaraan operasional dinas',
          answered: 0,
          sat: null,
        },
      ];
      const insertQa = this.db.prepare(`
        INSERT INTO query_analytics (id, user_id, user_role, institution_id, query_text, answered, conflict_detected, matched_document_ids_json, satisfaction)
        VALUES (?, NULL, ?, ?, ?, ?, 0, '[]', ?)
      `);
      for (const sq of seedQueries) {
        insertQa.run(crypto.randomUUID(), sq.role, sq.inst, sq.q, sq.answered, sq.sat);
      }

      this.logAudit({
        actorId: 'system',
        actorName: 'Sistem Inisialisasi',
        actorRole: 'Administrator',
        action: 'SEED_KNOWLEDGE_BASE',
        targetType: 'knowledge_base',
        targetId: 'yayasan',
        details: `Memuat ${SEED_DOCUMENTS.length} dokumen kebijakan resmi lintas 5 unit organisasi Al Hasra.`,
      });
    }
  }

  private async insertDocumentWithChunks(input: {
    id?: string;
    title: string;
    documentNumber: string;
    institutionId: string;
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
    changeNote: string;
  }): Promise<PolicyDocument> {
    const id = input.id ?? crypto.randomUUID();
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO documents (
          id, title, document_number, institution_id, category, status, access_level,
          version, approved_at, effective_at, expires_at, summary, raw_text,
          file_name, file_mime, file_size, storage_path, uploaded_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.title,
        input.documentNumber,
        input.institutionId,
        input.category,
        input.status,
        input.accessLevel,
        input.version,
        input.approvedAt,
        input.effectiveAt,
        input.expiresAt,
        input.summary,
        input.rawText,
        input.fileName,
        input.fileMime,
        input.fileSize,
        input.storagePath,
        input.uploadedBy,
        now,
        now,
      );

    this.db
      .prepare(
        `INSERT INTO document_revisions (id, document_id, version, status, change_note, changed_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(crypto.randomUUID(), id, input.version, input.status, input.changeNote, input.uploadedBy, now);

    await this.reindexDocumentChunks(id, input.rawText, input.title);

    // Jika Supabase dikonfigurasi, sinkronkan metadata dokumen & chunks ke Supabase PostgreSQL juga
    const supabase = getSupabaseAdmin();
    if (supabase) {
      try {
        await supabase.from('documents').upsert({
          id,
          title: input.title,
          document_number: input.documentNumber,
          institution_id: input.institutionId,
          category: input.category,
          status: input.status,
          access_level: input.accessLevel,
          version: input.version,
          approved_at: input.approvedAt,
          effective_at: input.effectiveAt,
          expires_at: input.expiresAt,
          summary: input.summary,
          raw_text: input.rawText,
          file_name: input.fileName,
          file_mime: input.fileMime,
          file_size: input.fileSize,
          storage_path: input.storagePath,
          uploaded_by: input.uploadedBy,
        });
      } catch (err) {
        console.warn('Supabase sync skipped:', err instanceof Error ? err.message : err);
      }
    }

    return (await this.getDocumentById(id))!;
  }

  async reindexDocumentChunks(documentId: string, rawText: string, docTitle: string): Promise<number> {
    this.db.prepare('DELETE FROM document_chunks WHERE document_id = ?').run(documentId);
    const parsed = chunkDocumentText(rawText);
    const embeddedChunks = await Promise.all(
      parsed.map(async (chunk) => {
        const textToEmbed = `${docTitle}\n${chunk.articleOrSection}\n${chunk.content}`;
        const { embedding } = await generateEmbedding(textToEmbed);
        return { chunk, embedding };
      }),
    );

    const insertChunk = this.db.prepare(`
      INSERT INTO document_chunks (id, document_id, chunk_index, article_or_section, page_number, content, embedding_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    for (const { chunk, embedding } of embeddedChunks) {
      insertChunk.run(
        crypto.randomUUID(),
        documentId,
        chunk.chunkIndex,
        chunk.articleOrSection,
        chunk.pageNumber,
        chunk.content,
        JSON.stringify(embedding),
      );
    }
    return parsed.length;
  }

  // ==================== AUTH & USERS ====================

  hasBootstrappedAdmin(): boolean {
    const row = this.db
      .prepare("SELECT COUNT(*) as cnt FROM users WHERE role IN ('Administrator', 'Ketua Yayasan')")
      .get() as { cnt: number };
    return row.cnt > 0;
  }

  async bootstrapAdmin(input: {
    fullName: string;
    email: string;
    password: string;
    role?: UserRole;
  }): Promise<{ user: UserProfile; token: string }> {
    if (this.hasBootstrappedAdmin()) {
      throw new Error('Akun Administrator pertama sudah diaktivasi. Silakan masuk melalui formulir login.');
    }

    const emailNorm = input.email.trim().toLowerCase();
    const role: UserRole = input.role === 'Ketua Yayasan' ? 'Ketua Yayasan' : 'Administrator';
    const id = crypto.randomUUID();
    const pwHash = hashPassword(input.password);

    this.db
      .prepare(
        `INSERT INTO users (id, email, full_name, password_hash, role, institution_id, is_active)
         VALUES (?, ?, ?, ?, ?, 'yayasan', 1)`,
      )
      .run(id, emailNorm, input.fullName.trim(), pwHash, role);

    const user = this.getUserById(id)!;
    this.logAudit({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'ADMIN_BOOTSTRAP',
      targetType: 'user',
      targetId: user.id,
      details: `Aktivasi akun awal ${role} (${user.email}) untuk Yayasan Al Hasra.`,
    });

    return { user, token: signSessionToken(user) };
  }

  async login(email: string, password: string): Promise<{ user: UserProfile; token: string }> {
    const emailNorm = email.trim().toLowerCase();

    // Jika Supabase aktif, coba verifikasi via Supabase Auth terlebih dahulu jika user ada di Supabase
    const supabase = getSupabaseAdmin();
    if (supabase) {
      const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
        email: emailNorm,
        password,
      });
      if (!authErr && authData.user) {
        const localUser = this.getUserByEmail(emailNorm);
        if (localUser && localUser.isActive) {
          this.logAudit({
            actorId: localUser.id,
            actorName: localUser.fullName,
            actorRole: localUser.role,
            action: 'LOGIN_SUPABASE',
            targetType: 'auth',
            targetId: localUser.id,
            details: `Pengguna masuk melalui autentikasi Supabase (${localUser.email}).`,
          });
          return { user: localUser, token: signSessionToken(localUser) };
        }
      }
    }

    const row = this.db
      .prepare('SELECT id, password_hash, is_active FROM users WHERE email = ?')
      .get(emailNorm) as { id: string; password_hash: string; is_active: number } | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new Error('Email atau kata sandi tidak valid.');
    }
    if (!row.is_active) {
      throw new Error('Akun Anda sedang dinonaktifkan. Hubungi Administrator Yayasan.');
    }

    const user = this.getUserById(row.id)!;
    this.logAudit({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'LOGIN',
      targetType: 'auth',
      targetId: user.id,
      details: `Pengguna masuk sebagai ${user.role}.`,
    });

    return { user, token: signSessionToken(user) };
  }

  getUserById(id: string): UserProfile | null {
    const row = this.db
      .prepare(
        `SELECT u.id, u.email, u.full_name, u.role, u.institution_id, u.is_active, u.created_at,
                i.name as institution_name
         FROM users u
         LEFT JOIN institutions i ON i.id = u.institution_id
         WHERE u.id = ?`,
      )
      .get(id) as
      | {
          id: string;
          email: string;
          full_name: string;
          role: UserRole;
          institution_id: string;
          institution_name: string;
          is_active: number;
          created_at: string;
        }
      | undefined;

    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
      institutionId: row.institution_id,
      institutionName: row.institution_name ?? row.institution_id,
      isActive: Boolean(row.is_active),
      createdAt: row.created_at,
    };
  }

  getUserByEmail(email: string): UserProfile | null {
    const row = this.db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as { id: string } | undefined;
    return row ? this.getUserById(row.id) : null;
  }

  listUsers(): UserProfile[] {
    const rows = this.db
      .prepare(
        `SELECT u.id, u.email, u.full_name, u.role, u.institution_id, u.is_active, u.created_at,
                i.name as institution_name
         FROM users u
         LEFT JOIN institutions i ON i.id = u.institution_id
         ORDER BY u.created_at DESC`,
      )
      .all() as Array<{
      id: string;
      email: string;
      full_name: string;
      role: UserRole;
      institution_id: string;
      institution_name: string;
      is_active: number;
      created_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
      institutionId: row.institution_id,
      institutionName: row.institution_name ?? row.institution_id,
      isActive: Boolean(row.is_active),
      createdAt: row.created_at,
    }));
  }

  async createUser(
    input: {
      fullName: string;
      email: string;
      password: string;
      role: UserRole;
      institutionId: string;
    },
    actor: UserProfile,
  ): Promise<UserProfile> {
    const emailNorm = input.email.trim().toLowerCase();
    const existing = this.getUserByEmail(emailNorm);
    if (existing) {
      throw new Error('Email sudah terdaftar pada sistem.');
    }

    const id = crypto.randomUUID();
    const pwHash = hashPassword(input.password);

    this.db
      .prepare(
        `INSERT INTO users (id, email, full_name, password_hash, role, institution_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(id, emailNorm, input.fullName.trim(), pwHash, input.role, input.institutionId);

    // Sinkronkan juga ke Supabase Auth jika dikonfigurasi
    const supabase = getSupabaseAdmin();
    if (supabase) {
      try {
        await supabase.auth.admin.createUser({
          email: emailNorm,
          password: input.password,
          email_confirm: true,
          user_metadata: { full_name: input.fullName.trim(), role: input.role },
        });
      } catch (err) {
        console.warn('Supabase user sync skipped:', err instanceof Error ? err.message : err);
      }
    }

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'CREATE_USER',
      targetType: 'user',
      targetId: id,
      details: `Membuat pengguna ${input.fullName} (${emailNorm}) sebagai ${input.role}.`,
    });

    return this.getUserById(id)!;
  }

  updateUser(
    id: string,
    updates: { fullName?: string; role?: UserRole; institutionId?: string; isActive?: boolean },
    actor: UserProfile,
  ): UserProfile {
    const target = this.getUserById(id);
    if (!target) throw new Error('Pengguna tidak ditemukan.');

    const fullName = updates.fullName?.trim() || target.fullName;
    const role = updates.role || target.role;
    const institutionId = updates.institutionId || target.institutionId;
    const isActive = updates.isActive !== undefined ? (updates.isActive ? 1 : 0) : target.isActive ? 1 : 0;

    this.db
      .prepare(
        `UPDATE users SET full_name = ?, role = ?, institution_id = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(fullName, role, institutionId, isActive, id);

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'UPDATE_USER',
      targetType: 'user',
      targetId: id,
      details: `Memperbarui pengguna ${target.email}: role=${role}, unit=${institutionId}, aktif=${Boolean(isActive)}.`,
    });

    return this.getUserById(id)!;
  }

  private async syncSupabaseUserPassword(email: string, newPassword: string): Promise<void> {
    const supabase = getSupabaseAdmin();
    if (!supabase) return;
    try {
      const { data } = await supabase.auth.admin.listUsers({ page: 1, perPage: 200 });
      const sbUser = data?.users?.find(
        (u) => u.email?.toLowerCase() === email.trim().toLowerCase(),
      );
      if (sbUser) {
        await supabase.auth.admin.updateUserById(sbUser.id, { password: newPassword });
      }
    } catch {
      // Non-blocking sync
    }
  }

  async updateOwnAccount(
    userId: string,
    input: { fullName?: string; currentPassword?: string; newPassword?: string },
  ): Promise<UserProfile> {
    const row = this.db
      .prepare('SELECT id, email, full_name, password_hash, is_active FROM users WHERE id = ?')
      .get(userId) as
      | { id: string; email: string; full_name: string; password_hash: string; is_active: number }
      | undefined;

    if (!row || !row.is_active) {
      throw new Error('Akun pengguna tidak ditemukan atau nonaktif.');
    }

    const nextName = input.fullName?.trim() || row.full_name;
    let nextHash = row.password_hash;
    let passwordChanged = false;

    if (input.newPassword && input.newPassword.length > 0) {
      if (!input.currentPassword || !verifyPassword(input.currentPassword, row.password_hash)) {
        throw new Error('Kata sandi saat ini tidak sesuai.');
      }
      if (input.newPassword.length < 8) {
        throw new Error('Kata sandi baru wajib minimal 8 karakter.');
      }
      nextHash = hashPassword(input.newPassword);
      passwordChanged = true;
    }

    this.db
      .prepare(
        `UPDATE users SET full_name = ?, password_hash = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(nextName, nextHash, userId);

    if (passwordChanged && input.newPassword) {
      await this.syncSupabaseUserPassword(row.email, input.newPassword);
    }

    const updated = this.getUserById(userId)!;
    this.logAudit({
      actorId: updated.id,
      actorName: updated.fullName,
      actorRole: updated.role,
      action: passwordChanged ? 'CHANGE_OWN_PASSWORD' : 'UPDATE_OWN_PROFILE',
      targetType: 'user',
      targetId: updated.id,
      details: passwordChanged
        ? `Pengguna ${updated.email} memperbarui profil dan kata sandi akun secara mandiri.`
        : `Pengguna ${updated.email} memperbarui nama profil menjadi ${updated.fullName}.`,
    });

    return updated;
  }

  async adminResetUserPassword(
    targetUserId: string,
    newPassword: string,
    actor: UserProfile,
  ): Promise<void> {
    if (!newPassword || newPassword.length < 8) {
      throw new Error('Kata sandi baru wajib minimal 8 karakter.');
    }
    const target = this.getUserById(targetUserId);
    if (!target) {
      throw new Error('Pengguna tidak ditemukan.');
    }

    const pwHash = hashPassword(newPassword);
    this.db
      .prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
      .run(pwHash, targetUserId);

    this.db
      .prepare(
        `UPDATE account_recovery_requests
         SET status = 'resolved', code_hash = NULL, resolved_by = ?, resolved_at = datetime('now')
         WHERE matched_user_id = ? AND status = 'pending'`,
      )
      .run(actor.fullName, targetUserId);

    await this.syncSupabaseUserPassword(target.email, newPassword);

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'ADMIN_RESET_PASSWORD',
      targetType: 'user',
      targetId: target.id,
      details: `Administrator menyetel ulang kata sandi untuk ${target.email}.`,
    });
  }

  async requestPasswordReset(email: string, note = ''): Promise<{ ticketRef: string; message: string }> {
    const emailNorm = email.trim().toLowerCase();
    const matchedUser = this.getUserByEmail(emailNorm);
    const id = crypto.randomUUID();
    const cleanNote = note.trim().slice(0, 300);

    // Jika Supabase aktif dan email terdaftar, kirim email reset Supabase juga
    const supabase = getSupabaseAdmin();
    if (supabase && matchedUser && matchedUser.isActive) {
      try {
        await supabase.auth.resetPasswordForEmail(emailNorm);
      } catch {
        // Non-blocking
      }
    }

    this.db
      .prepare(
        `INSERT INTO account_recovery_requests
          (id, request_type, requested_email, institution_id, note, matched_user_id, status)
         VALUES (?, 'password_reset', ?, ?, ?, ?, 'pending')`,
      )
      .run(id, emailNorm, matchedUser?.institutionId ?? null, cleanNote, matchedUser?.id ?? null);

    this.logAudit({
      actorId: matchedUser?.id ?? 'anonymous',
      actorName: matchedUser?.fullName ?? emailNorm,
      actorRole: matchedUser?.role ?? 'Tamu',
      action: 'PASSWORD_RESET_REQUESTED',
      targetType: 'recovery',
      targetId: id,
      details: `Permintaan reset kata sandi diajukan untuk email ${emailNorm}.`,
    });

    return {
      ticketRef: id.slice(0, 8).toUpperCase(),
      message:
        'Permintaan reset kata sandi telah dicatat. Silakan hubungi Administrator Yayasan atau Ketua Yayasan untuk mendapatkan kode verifikasi 6-digit (atau periksa email jika Supabase Auth aktif).',
    };
  }

  requestAccountRecovery(input: {
    fullName: string;
    institutionId: string;
    note?: string;
  }): { ticketRef: string; message: string } {
    const cleanName = input.fullName.trim();
    const cleanNote = (input.note ?? '').trim().slice(0, 300);
    const id = crypto.randomUUID();

    const matchedRow = this.db
      .prepare(
        `SELECT id FROM users
         WHERE LOWER(full_name) LIKE ? AND institution_id = ? AND is_active = 1
         LIMIT 1`,
      )
      .get(`%${cleanName.toLowerCase()}%`, input.institutionId) as { id: string } | undefined;

    this.db
      .prepare(
        `INSERT INTO account_recovery_requests
          (id, request_type, requested_full_name, institution_id, note, matched_user_id, status)
         VALUES (?, 'account_lookup', ?, ?, ?, ?, 'pending')`,
      )
      .run(id, cleanName, input.institutionId, cleanNote, matchedRow?.id ?? null);

    this.logAudit({
      actorId: matchedRow?.id ?? 'anonymous',
      actorName: cleanName,
      actorRole: 'Tamu',
      action: 'ACCOUNT_RECOVERY_REQUESTED',
      targetType: 'recovery',
      targetId: id,
      details: `Permintaan pelacakan akun/email untuk "${cleanName}" pada unit ${input.institutionId}.`,
    });

    return {
      ticketRef: id.slice(0, 8).toUpperCase(),
      message:
        'Permintaan verifikasi akun telah dicatat. Silakan tunjukkan kode referensi ini kepada Administrator Yayasan atau Kepala Unit Anda untuk konfirmasi email institusi.',
    };
  }

  listRecoveryRequests(): AccountRecoveryRequest[] {
    const rows = this.db
      .prepare(
        `SELECT r.*, i.name as institution_name, u.full_name as matched_user_name, u.email as matched_user_email
         FROM account_recovery_requests r
         LEFT JOIN institutions i ON i.id = r.institution_id
         LEFT JOIN users u ON u.id = r.matched_user_id
         ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC
         LIMIT 50`,
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      requestType: r.request_type as AccountRecoveryRequest['requestType'],
      requestedEmail: r.requested_email ? String(r.requested_email) : null,
      requestedFullName: r.requested_full_name ? String(r.requested_full_name) : null,
      institutionId: r.institution_id ? String(r.institution_id) : null,
      institutionName: r.institution_name ? String(r.institution_name) : undefined,
      note: String(r.note ?? ''),
      matchedUserId: r.matched_user_id ? String(r.matched_user_id) : null,
      matchedUserName: r.matched_user_name ? String(r.matched_user_name) : null,
      matchedUserEmail: r.matched_user_email ? String(r.matched_user_email) : null,
      status: r.status as RecoveryRequestStatus,
      hasActiveCode: Boolean(
        r.code_hash &&
          r.code_expires_at &&
          new Date(String(r.code_expires_at)).getTime() > Date.now(),
      ),
      codeExpiresAt: r.code_expires_at ? String(r.code_expires_at) : null,
      createdAt: String(r.created_at),
      resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
      resolvedBy: r.resolved_by ? String(r.resolved_by) : null,
    }));
  }

  issueRecoveryCode(
    requestId: string,
    actor: UserProfile,
  ): { code: string; expiresAt: string } {
    const reqRow = this.db
      .prepare('SELECT * FROM account_recovery_requests WHERE id = ?')
      .get(requestId) as Record<string, unknown> | undefined;
    if (!reqRow) {
      throw new Error('Permintaan pemulihan tidak ditemukan.');
    }

    let matchedUserId = reqRow.matched_user_id ? String(reqRow.matched_user_id) : null;
    if (!matchedUserId && reqRow.requested_email) {
      const userByEmail = this.getUserByEmail(String(reqRow.requested_email));
      if (userByEmail) matchedUserId = userByEmail.id;
    }

    if (!matchedUserId) {
      throw new Error('Pengguna terdaftar belum cocok dengan permintaan ini. Tidak dapat menerbitkan kode reset.');
    }

    const targetUser = this.getUserById(matchedUserId);
    if (!targetUser || !targetUser.isActive) {
      throw new Error('Akun pengguna sedang nonaktif atau tidak ditemukan.');
    }

    const code = generateRecoveryCode();
    const codeHash = hashRecoveryCode(code, SIGNING_SECRET);
    const expiresAt = new Date(Date.now() + RECOVERY_CODE_TTL_MS).toISOString();

    this.db
      .prepare(
        `UPDATE account_recovery_requests
         SET matched_user_id = ?, code_hash = ?, code_expires_at = ?, failed_attempts = 0, status = 'pending'
         WHERE id = ?`,
      )
      .run(matchedUserId, codeHash, expiresAt, requestId);

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'ISSUE_RECOVERY_CODE',
      targetType: 'recovery',
      targetId: requestId,
      details: `Menerbitkan kode verifikasi reset kata sandi 6-digit (berlaku 15 menit) untuk ${targetUser.email}.`,
    });

    return { code, expiresAt };
  }

  updateRecoveryRequestStatus(
    requestId: string,
    status: 'resolved' | 'dismissed',
    actor: UserProfile,
  ): void {
    const exists = this.db
      .prepare('SELECT id FROM account_recovery_requests WHERE id = ?')
      .get(requestId) as { id: string } | undefined;
    if (!exists) {
      throw new Error('Permintaan pemulihan tidak ditemukan.');
    }

    this.db
      .prepare(
        `UPDATE account_recovery_requests
         SET status = ?, code_hash = NULL, resolved_by = ?, resolved_at = datetime('now')
         WHERE id = ?`,
      )
      .run(status, actor.fullName, requestId);

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: status === 'resolved' ? 'RESOLVE_RECOVERY_REQUEST' : 'DISMISS_RECOVERY_REQUEST',
      targetType: 'recovery',
      targetId: requestId,
      details: `Menandai tiket pemulihan akun ${requestId.slice(0, 8).toUpperCase()} sebagai ${status}.`,
    });
  }

  async verifyAndResetPassword(input: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<void> {
    const emailNorm = input.email.trim().toLowerCase();
    if (!input.newPassword || input.newPassword.length < 8) {
      throw new Error('Kata sandi baru wajib minimal 8 karakter.');
    }

    const user = this.getUserByEmail(emailNorm);
    if (!user || !user.isActive) {
      throw new Error('Kode verifikasi tidak valid atau telah kedaluwarsa.');
    }

    const reqRow = this.db
      .prepare(
        `SELECT * FROM account_recovery_requests
         WHERE matched_user_id = ? AND status = 'pending' AND code_hash IS NOT NULL
         ORDER BY created_at DESC
         LIMIT 1`,
      )
      .get(user.id) as
      | {
          id: string;
          code_hash: string;
          code_expires_at: string;
          failed_attempts: number;
        }
      | undefined;

    if (!reqRow) {
      throw new Error('Kode verifikasi tidak valid atau telah kedaluwarsa.');
    }

    if (reqRow.failed_attempts >= MAX_RECOVERY_ATTEMPTS) {
      this.db
        .prepare("UPDATE account_recovery_requests SET status = 'dismissed', code_hash = NULL WHERE id = ?")
        .run(reqRow.id);
      throw new Error('Batas percobaan kode verifikasi terlampaui. Ajukan ulang permintaan reset sandi.');
    }

    if (new Date(reqRow.code_expires_at).getTime() <= Date.now()) {
      throw new Error('Kode verifikasi telah kedaluwarsa. Minta kode baru kepada Administrator.');
    }

    if (!verifyRecoveryCodeHash(input.code, reqRow.code_hash, SIGNING_SECRET)) {
      this.db
        .prepare('UPDATE account_recovery_requests SET failed_attempts = failed_attempts + 1 WHERE id = ?')
        .run(reqRow.id);
      throw new Error('Kode verifikasi tidak valid atau telah kedaluwarsa.');
    }

    const pwHash = hashPassword(input.newPassword);
    this.db
      .prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
      .run(pwHash, user.id);

    this.db
      .prepare(
        `UPDATE account_recovery_requests
         SET status = 'resolved', code_hash = NULL, resolved_by = 'Verifikasi Pengguna', resolved_at = datetime('now')
         WHERE matched_user_id = ? AND status = 'pending'`,
      )
      .run(user.id);

    await this.syncSupabaseUserPassword(user.email, input.newPassword);

    this.logAudit({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      targetType: 'user',
      targetId: user.id,
      details: `Pengguna ${user.email} berhasil menyetel ulang kata sandi menggunakan kode verifikasi.`,
    });
  }

  // ==================== INSTITUTIONS ====================

  listInstitutions(): Institution[] {
    const rows = this.db
      .prepare(
        `SELECT i.*,
          (SELECT COUNT(*) FROM documents d WHERE d.institution_id = i.id) as doc_count,
          (SELECT COUNT(*) FROM documents d WHERE d.institution_id = i.id AND d.status = 'Disahkan') as active_doc_count
         FROM institutions i
         ORDER BY CASE WHEN i.id = 'yayasan' THEN 0 ELSE 1 END, i.name ASC`,
      )
      .all() as Array<{
      id: string;
      code: string;
      name: string;
      type: Institution['type'];
      head_name: string;
      head_title: string;
      description: string;
      address: string;
      is_active: number;
      doc_count: number;
      active_doc_count: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      type: r.type,
      headName: r.head_name,
      headTitle: r.head_title,
      description: r.description,
      address: r.address,
      isActive: Boolean(r.is_active),
      documentCount: r.doc_count,
      activeDocumentCount: r.active_doc_count,
    }));
  }

  updateInstitution(
    id: string,
    updates: Partial<Pick<Institution, 'name' | 'headName' | 'headTitle' | 'description' | 'address' | 'isActive'>>,
    actor: UserProfile,
  ): Institution {
    const existing = this.listInstitutions().find((i) => i.id === id);
    if (!existing) throw new Error('Lembaga tidak ditemukan.');

    this.db
      .prepare(
        `UPDATE institutions
         SET name = ?, head_name = ?, head_title = ?, description = ?, address = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .run(
        updates.name?.trim() || existing.name,
        updates.headName?.trim() ?? existing.headName,
        updates.headTitle?.trim() ?? existing.headTitle,
        updates.description?.trim() ?? existing.description,
        updates.address?.trim() ?? existing.address,
        updates.isActive !== undefined ? (updates.isActive ? 1 : 0) : existing.isActive ? 1 : 0,
        id,
      );

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'UPDATE_INSTITUTION',
      targetType: 'institution',
      targetId: id,
      details: `Memperbarui profil lembaga ${existing.name}.`,
    });

    const updated = this.listInstitutions().find((i) => i.id === id)!;
    const supabase = getSupabaseAdmin();
    if (supabase) {
      void Promise.resolve(
        supabase.from('institutions').upsert({
          id: updated.id,
          code: updated.code,
          name: updated.name,
          type: updated.type,
          head_name: updated.headName,
          head_title: updated.headTitle,
          description: updated.description,
          address: updated.address,
          is_active: updated.isActive,
        }),
      ).catch(() => {});
    }

    return updated;
  }

  // ==================== DOCUMENTS & REVISIONS ====================

  private mapDocRow(r: Record<string, unknown>): PolicyDocument {
    return {
      id: String(r.id),
      title: String(r.title),
      documentNumber: String(r.document_number),
      institutionId: String(r.institution_id),
      institutionName: String(r.institution_name ?? r.institution_id),
      category: r.category as DocumentCategory,
      status: r.status as DocumentStatus,
      accessLevel: r.access_level as AccessLevel,
      version: String(r.version),
      approvedAt: r.approved_at ? String(r.approved_at) : null,
      effectiveAt: r.effective_at ? String(r.effective_at) : null,
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      summary: String(r.summary ?? ''),
      rawText: String(r.raw_text ?? ''),
      fileName: r.file_name ? String(r.file_name) : null,
      fileMime: r.file_mime ? String(r.file_mime) : null,
      fileSize: r.file_size !== null && r.file_size !== undefined ? Number(r.file_size) : null,
      storagePath: r.storage_path ? String(r.storage_path) : null,
      uploadedBy: String(r.uploaded_by),
      chunkCount: r.chunk_count !== undefined ? Number(r.chunk_count) : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  listDocumentsForUser(
    user: UserProfile,
    filters: { institutionId?: string; category?: string; status?: string; search?: string } = {},
  ): PolicyDocument[] {
    const rows = this.db
      .prepare(
        `SELECT d.*, i.name as institution_name,
          (SELECT COUNT(*) FROM document_chunks c WHERE c.document_id = d.id) as chunk_count
         FROM documents d
         LEFT JOIN institutions i ON i.id = d.institution_id
         ORDER BY CASE WHEN d.status = 'Disahkan' THEN 0 ELSE 1 END, d.updated_at DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    return rows
      .map((r) => this.mapDocRow(r))
      .filter((doc) => canAccessDocument(user, doc, { includeNonRatified: true }))
      .filter((doc) => {
        if (filters.institutionId && filters.institutionId !== 'all' && doc.institutionId !== filters.institutionId) {
          return false;
        }
        if (filters.category && filters.category !== 'all' && doc.category !== filters.category) {
          return false;
        }
        if (filters.status && filters.status !== 'all' && doc.status !== filters.status) {
          return false;
        }
        if (filters.search) {
          const q = filters.search.toLowerCase();
          const hay = `${doc.title} ${doc.documentNumber} ${doc.summary} ${doc.institutionName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }

  async getDocumentById(id: string): Promise<PolicyDocument | null> {
    const row = this.db
      .prepare(
        `SELECT d.*, i.name as institution_name,
          (SELECT COUNT(*) FROM document_chunks c WHERE c.document_id = d.id) as chunk_count
         FROM documents d
         LEFT JOIN institutions i ON i.id = d.institution_id
         WHERE d.id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;

    return row ? this.mapDocRow(row) : null;
  }

  async createDocument(
    input: {
      title: string;
      documentNumber: string;
      institutionId: string;
      category: DocumentCategory;
      status: DocumentStatus;
      accessLevel: AccessLevel;
      version: string;
      approvedAt: string | null;
      effectiveAt: string | null;
      expiresAt: string | null;
      summary: string;
      rawText: string;
      fileBuffer?: Buffer | null;
      fileName: string | null;
      fileMime: string | null;
      fileSize: number | null;
    },
    actor: UserProfile,
  ): Promise<PolicyDocument> {
    let storagePath: string | null = null;
    if (input.fileBuffer && input.fileName) {
      const safeName = `${Date.now()}-${input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const localPath = path.join(UPLOAD_DIR, safeName);
      fs.writeFileSync(localPath, input.fileBuffer);
      storagePath = safeName;

      // Upload ke Supabase Storage jika dikonfigurasi
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'alhasra-documents';
        await supabase.storage
          .from(bucket)
          .upload(`${input.institutionId}/${safeName}`, input.fileBuffer, {
            contentType: input.fileMime || 'application/octet-stream',
            upsert: true,
          })
          .catch((e) => console.warn('Supabase storage upload warning:', e));
      }
    }

    const doc = await this.insertDocumentWithChunks({
      title: input.title.trim(),
      documentNumber: input.documentNumber.trim(),
      institutionId: input.institutionId,
      category: input.category,
      status: input.status,
      accessLevel: input.accessLevel,
      version: input.version.trim() || '1.0',
      approvedAt: input.approvedAt || null,
      effectiveAt: input.effectiveAt || null,
      expiresAt: input.expiresAt || null,
      summary: input.summary.trim(),
      rawText: input.rawText.trim(),
      fileName: input.fileName,
      fileMime: input.fileMime,
      fileSize: input.fileSize,
      storagePath,
      uploadedBy: actor.fullName,
      changeNote: `Dokumen baru diunggah (${input.status})`,
    });

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'UPLOAD_DOCUMENT',
      targetType: 'document',
      targetId: doc.id,
      details: `Mengunggah "${doc.title}" (${doc.documentNumber}) · ${doc.accessLevel} · ${doc.status}.`,
    });

    return doc;
  }

  async updateDocumentMetadataAndStatus(
    id: string,
    updates: {
      title?: string;
      documentNumber?: string;
      institutionId?: string;
      category?: DocumentCategory;
      status?: DocumentStatus;
      accessLevel?: AccessLevel;
      version?: string;
      approvedAt?: string | null;
      effectiveAt?: string | null;
      expiresAt?: string | null;
      summary?: string;
      rawText?: string;
      changeNote?: string;
    },
    actor: UserProfile,
  ): Promise<PolicyDocument> {
    const existing = await this.getDocumentById(id);
    if (!existing) throw new Error('Dokumen tidak ditemukan.');

    const title = updates.title?.trim() || existing.title;
    const documentNumber = updates.documentNumber?.trim() || existing.documentNumber;
    const institutionId = updates.institutionId || existing.institutionId;
    const category = updates.category || existing.category;
    const status = updates.status || existing.status;
    const accessLevel = updates.accessLevel || existing.accessLevel;
    const version = updates.version?.trim() || existing.version;
    const approvedAt = updates.approvedAt !== undefined ? updates.approvedAt : existing.approvedAt;
    const effectiveAt = updates.effectiveAt !== undefined ? updates.effectiveAt : existing.effectiveAt;
    const expiresAt = updates.expiresAt !== undefined ? updates.expiresAt : existing.expiresAt;
    const summary = updates.summary !== undefined ? updates.summary.trim() : existing.summary;
    const rawText = updates.rawText !== undefined ? updates.rawText.trim() : existing.rawText;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `UPDATE documents
         SET title = ?, document_number = ?, institution_id = ?, category = ?, status = ?, access_level = ?,
             version = ?, approved_at = ?, effective_at = ?, expires_at = ?, summary = ?, raw_text = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        title,
        documentNumber,
        institutionId,
        category,
        status,
        accessLevel,
        version,
        approvedAt,
        effectiveAt,
        expiresAt,
        summary,
        rawText,
        now,
        id,
      );

    this.db
      .prepare(
        `INSERT INTO document_revisions (id, document_id, version, status, change_note, changed_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        id,
        version,
        status,
        updates.changeNote?.trim() || `Pembaruan status ke ${status} (versi ${version})`,
        actor.fullName,
        now,
      );

    if (updates.rawText !== undefined && updates.rawText.trim() !== existing.rawText) {
      await this.reindexDocumentChunks(id, rawText, title);
    }

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'UPDATE_DOCUMENT',
      targetType: 'document',
      targetId: id,
      details: `Memperbarui "${title}" (${documentNumber}): status=${status}, versi=${version}, akses=${accessLevel}.`,
    });

    const updated = (await this.getDocumentById(id))!;
    const supabase = getSupabaseAdmin();
    if (supabase) {
      try {
        await supabase.from('documents').upsert({
          id: updated.id,
          title: updated.title,
          document_number: updated.documentNumber,
          institution_id: updated.institutionId,
          category: updated.category,
          status: updated.status,
          access_level: updated.accessLevel,
          version: updated.version,
          approved_at: updated.approvedAt,
          effective_at: updated.effectiveAt,
          expires_at: updated.expiresAt,
          summary: updated.summary,
          raw_text: updated.rawText,
          file_name: updated.fileName,
          file_mime: updated.fileMime,
          file_size: updated.fileSize,
          storage_path: updated.storagePath,
          uploaded_by: updated.uploadedBy,
        });
        if (updates.rawText !== undefined && updates.rawText.trim() !== existing.rawText) {
          await supabase.from('document_chunks').delete().eq('document_id', id);
          const chunkRows = this.db
            .prepare('SELECT * FROM document_chunks WHERE document_id = ?')
            .all(id) as Array<Record<string, unknown>>;
          if (chunkRows.length > 0) {
            await supabase.from('document_chunks').upsert(
              chunkRows.map((c) => ({
                id: String(c.id),
                document_id: String(c.document_id),
                chunk_index: Number(c.chunk_index),
                article_or_section: String(c.article_or_section ?? ''),
                page_number: Number(c.page_number ?? 1),
                content: String(c.content ?? ''),
                embedding: String(c.embedding_json ?? '[]'),
              })),
            );
          }
        }
      } catch (err) {
        console.warn('Supabase document update sync skipped:', err instanceof Error ? err.message : err);
      }
    }

    return updated;
  }

  deleteDocument(id: string, actor: UserProfile): void {
    const existing = this.db.prepare('SELECT title, document_number, storage_path FROM documents WHERE id = ?').get(id) as
      | { title: string; document_number: string; storage_path: string | null }
      | undefined;
    if (!existing) throw new Error('Dokumen tidak ditemukan.');

    if (existing.storage_path) {
      const targetFile = path.resolve(UPLOAD_DIR, existing.storage_path);
      if (targetFile.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(targetFile)) {
        fs.unlinkSync(targetFile);
      }
    }

    this.db.prepare('DELETE FROM documents WHERE id = ?').run(id);

    const supabase = getSupabaseAdmin();
    if (supabase) {
      void Promise.resolve(supabase.from('documents').delete().eq('id', id)).catch(() => {});
    }

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'DELETE_DOCUMENT',
      targetType: 'document',
      targetId: id,
      details: `Menghapus dokumen "${existing.title}" (${existing.document_number}).`,
    });
  }

  getDocumentRevisions(documentId: string): DocumentRevision[] {
    const rows = this.db
      .prepare('SELECT * FROM document_revisions WHERE document_id = ? ORDER BY created_at DESC')
      .all(documentId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      documentId: String(r.document_id),
      version: String(r.version),
      status: r.status as DocumentStatus,
      changeNote: String(r.change_note),
      changedBy: String(r.changed_by),
      createdAt: String(r.created_at),
    }));
  }

  getUploadFilePath(storagePath: string): string | null {
    const resolved = path.resolve(UPLOAD_DIR, storagePath);
    if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return null;
    if (!fs.existsSync(resolved)) return null;
    return resolved;
  }

  // ==================== SEMANTIC & HYBRID SEARCH (RAG) ====================

  async searchKnowledgeBase(params: {
    query: string;
    user: UserProfile;
    institutionFilter?: string | null;
    categoryFilter?: string | null;
    statusFilter?: string | null;
    limit?: number;
    includeNonRatified?: boolean;
  }): Promise<RetrievedChunkContext[]> {
    const settings = this.getSettings();
    const { embedding: queryEmbedding } = await generateEmbedding(params.query);

    const rows = this.db
      .prepare(
        `SELECT c.id as chunk_id, c.document_id, c.article_or_section, c.page_number, c.content, c.embedding_json,
                d.title as document_title, d.document_number, d.institution_id, d.category, d.status,
                d.access_level, d.version, d.approved_at, d.effective_at,
                i.name as institution_name
         FROM document_chunks c
         JOIN documents d ON d.id = c.document_id
         LEFT JOIN institutions i ON i.id = d.institution_id`,
      )
      .all() as Array<Record<string, unknown>>;

    const scored: RetrievedChunkContext[] = [];

    for (const r of rows) {
      const docAccess = {
        institutionId: String(r.institution_id),
        accessLevel: r.access_level as AccessLevel,
        status: r.status as DocumentStatus,
      };

      // Penegakan ketat RBAC sebelum hasil masuk ke prompt AI atau UI
      if (!canAccessDocument(params.user, docAccess, { includeNonRatified: params.includeNonRatified })) {
        continue;
      }

      if (params.institutionFilter && params.institutionFilter !== 'all') {
        // Saat filter unit dipilih, sertakan kebijakan pusat Yayasan + unit tersebut
        if (
          docAccess.institutionId !== params.institutionFilter &&
          docAccess.institutionId !== 'yayasan'
        ) {
          continue;
        }
      }

      if (params.categoryFilter && params.categoryFilter !== 'all' && r.category !== params.categoryFilter) {
        continue;
      }

      if (params.statusFilter && params.statusFilter !== 'all' && r.status !== params.statusFilter) {
        continue;
      }

      const chunkVec = JSON.parse(String(r.embedding_json || '[]')) as number[];
      const vecSim = cosineSimilarity(queryEmbedding, chunkVec);
      const lexSim = lexicalScore(
        params.query,
        String(r.content),
        `${r.document_title} ${r.document_number} ${r.institution_name} ${r.article_or_section}`,
      );
      const priorityBoost = settings.prioritizeLatestRatified
        ? (statusPriorityScore(docAccess.status, String(r.version), r.approved_at ? String(r.approved_at) : null) - 1) * 0.12
        : 0;

      const combined = 0.55 * Math.max(0, vecSim) + 0.45 * lexSim + priorityBoost;

      // Pastikan ada kecocokan semantik atau leksikal yang nyata agar pertanyaan di luar dokumen ditolak dengan tepat
      if (combined < settings.similarityThreshold || (lexSim < 0.08 && vecSim < 0.48)) {
        continue;
      }

      scored.push({
        chunkId: String(r.chunk_id),
        documentId: String(r.document_id),
        documentTitle: String(r.document_title),
        documentNumber: String(r.document_number),
        institutionId: String(r.institution_id),
        institutionName: String(r.institution_name ?? r.institution_id),
        category: String(r.category),
        status: String(r.status),
        version: String(r.version),
        accessLevel: docAccess.accessLevel,
        approvedAt: r.approved_at ? String(r.approved_at) : null,
        effectiveAt: r.effective_at ? String(r.effective_at) : null,
        articleOrSection: String(r.article_or_section),
        pageNumber: Number(r.page_number),
        content: String(r.content),
        similarity: combined,
      });
    }

    scored.sort((a, b) => b.similarity - a.similarity);
    return scored.slice(0, params.limit ?? settings.maxChunksPerQuery);
  }

  // ==================== CHAT HISTORY & ANALYTICS ====================

  listChatSessions(userId: string): ChatSession[] {
    const rows = this.db
      .prepare('SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30')
      .all(userId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      institutionFilter: r.institution_filter ? String(r.institution_filter) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  getChatSession(sessionId: string, userId: string): { session: ChatSession; messages: ChatMessage[] } | null {
    const s = this.db
      .prepare('SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?')
      .get(sessionId, userId) as Record<string, unknown> | undefined;
    if (!s) return null;

    const msgs = this.db
      .prepare('SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC')
      .all(sessionId) as Array<Record<string, unknown>>;

    return {
      session: {
        id: String(s.id),
        userId: String(s.user_id),
        title: String(s.title),
        institutionFilter: s.institution_filter ? String(s.institution_filter) : null,
        createdAt: String(s.created_at),
        updatedAt: String(s.updated_at),
      },
      messages: msgs.map((m) => ({
        id: String(m.id),
        sessionId: String(m.session_id),
        role: m.role as 'user' | 'assistant',
        content: String(m.content),
        citations: JSON.parse(String(m.citations_json || '[]')),
        conflictDetected: Boolean(m.conflict_detected),
        conflictSummary: m.conflict_summary ? String(m.conflict_summary) : null,
        distinctionNote: m.distinction_note ? String(m.distinction_note) : null,
        found: Boolean(m.found),
        feedback: m.feedback !== null && m.feedback !== undefined ? (Number(m.feedback) as -1 | 1) : null,
        createdAt: String(m.created_at),
      })),
    };
  }

  ensureChatSession(userId: string, sessionId: string | null, firstQuestion: string, institutionFilter: string | null): ChatSession {
    if (sessionId) {
      const existing = this.db
        .prepare('SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?')
        .get(sessionId, userId) as Record<string, unknown> | undefined;
      if (existing) {
        return {
          id: String(existing.id),
          userId: String(existing.user_id),
          title: String(existing.title),
          institutionFilter: existing.institution_filter ? String(existing.institution_filter) : null,
          createdAt: String(existing.created_at),
          updatedAt: String(existing.updated_at),
        };
      }
    }
    const newId = crypto.randomUUID();
    const title = firstQuestion.trim().slice(0, 68) + (firstQuestion.trim().length > 68 ? '...' : '');
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO chat_sessions (id, user_id, title, institution_filter, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(newId, userId, title, institutionFilter, now, now);

    return {
      id: newId,
      userId,
      title,
      institutionFilter,
      createdAt: now,
      updatedAt: now,
    };
  }

  saveChatMessage(input: Omit<ChatMessage, 'id' | 'createdAt'>): ChatMessage {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO chat_messages (
          id, session_id, role, content, citations_json, conflict_detected, conflict_summary, distinction_note, found, feedback, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sessionId,
        input.role,
        input.content,
        JSON.stringify(input.citations),
        input.conflictDetected ? 1 : 0,
        input.conflictSummary,
        input.distinctionNote,
        input.found ? 1 : 0,
        input.feedback,
        now,
      );
    this.db.prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ?').run(now, input.sessionId);
    return { ...input, id, createdAt: now };
  }

  setMessageFeedback(messageId: string, userId: string, feedback: -1 | 1): void {
    const msg = this.db
      .prepare(
        `SELECT m.id, m.session_id, m.content
         FROM chat_messages m
         JOIN chat_sessions s ON s.id = m.session_id
         WHERE m.id = ? AND s.user_id = ?`,
      )
      .get(messageId, userId) as { id: string; session_id: string; content: string } | undefined;
    if (!msg) throw new Error('Pesan tidak ditemukan.');

    this.db.prepare('UPDATE chat_messages SET feedback = ? WHERE id = ?').run(feedback, messageId);

    // Update latest matching query_analytics row for satisfaction rate
    const latestQa = this.db
      .prepare('SELECT id FROM query_analytics WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(userId) as { id: string } | undefined;
    if (latestQa) {
      this.db.prepare('UPDATE query_analytics SET satisfaction = ? WHERE id = ?').run(feedback, latestQa.id);
    }
  }

  recordQueryAnalytics(input: {
    userId: string;
    userRole: string;
    institutionId: string;
    queryText: string;
    answered: boolean;
    conflictDetected: boolean;
    matchedDocumentIds: string[];
  }): void {
    this.db
      .prepare(
        `INSERT INTO query_analytics (id, user_id, user_role, institution_id, query_text, answered, conflict_detected, matched_document_ids_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        input.userId,
        input.userRole,
        input.institutionId,
        input.queryText,
        input.answered ? 1 : 0,
        input.conflictDetected ? 1 : 0,
        JSON.stringify(input.matchedDocumentIds),
      );
  }

  getAnalyticsSummary(): AnalyticsSummary {
    const docStats = this.db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN status = 'Disahkan' THEN 1 ELSE 0 END) as active,
          SUM(CASE WHEN status IN ('Dicabut', 'Direvisi') OR (expires_at IS NOT NULL AND expires_at < date('now')) THEN 1 ELSE 0 END) as expired_revoked,
          SUM(CASE WHEN status IN ('Draft', 'Review') THEN 1 ELSE 0 END) as draft_review
         FROM documents`,
      )
      .get() as { total: number; active: number; expired_revoked: number; draft_review: number };

    const qaStats = this.db
      .prepare(
        `SELECT
          COUNT(*) as total_q,
          SUM(CASE WHEN answered = 0 THEN 1 ELSE 0 END) as unanswered_q,
          SUM(CASE WHEN satisfaction IS NOT NULL THEN 1 ELSE 0 END) as fb_count,
          SUM(CASE WHEN satisfaction = 1 THEN 1 ELSE 0 END) as positive_fb
         FROM query_analytics`,
      )
      .get() as { total_q: number; unanswered_q: number; fb_count: number; positive_fb: number };

    const popularRows = this.db
      .prepare(
        `SELECT query_text, COUNT(*) as cnt
         FROM query_analytics
         GROUP BY query_text
         ORDER BY cnt DESC, MAX(created_at) DESC
         LIMIT 6`,
      )
      .all() as Array<{ query_text: string; cnt: number }>;

    const unansweredRows = this.db
      .prepare(
        `SELECT id, query_text, user_role, institution_id, created_at
         FROM query_analytics
         WHERE answered = 0
         ORDER BY created_at DESC
         LIMIT 8`,
      )
      .all() as Array<{
      id: string;
      query_text: string;
      user_role: string;
      institution_id: string;
      created_at: string;
    }>;

    const instRows = this.db
      .prepare(
        `SELECT i.id as institution_id, i.name as institution_name,
          (SELECT COUNT(*) FROM documents d WHERE d.institution_id = i.id) as document_count,
          (SELECT COUNT(*) FROM documents d WHERE d.institution_id = i.id AND d.status = 'Disahkan') as active_document_count,
          (SELECT COUNT(*) FROM query_analytics q WHERE q.institution_id = i.id) as question_count
         FROM institutions i
         ORDER BY CASE WHEN i.id = 'yayasan' THEN 0 ELSE 1 END, i.name ASC`,
      )
      .all() as Array<{
      institution_id: string;
      institution_name: string;
      document_count: number;
      active_document_count: number;
      question_count: number;
    }>;

    const fbTotal = qaStats.fb_count || 0;
    const satRate = fbTotal > 0 ? Math.round(((qaStats.positive_fb || 0) / fbTotal) * 100) : 100;

    return {
      totalDocuments: docStats.total || 0,
      activeDocuments: docStats.active || 0,
      expiredOrRevokedDocuments: docStats.expired_revoked || 0,
      draftOrReviewDocuments: docStats.draft_review || 0,
      totalQuestions: qaStats.total_q || 0,
      unansweredQuestionsCount: qaStats.unanswered_q || 0,
      satisfactionRate: satRate,
      totalFeedbackCount: fbTotal,
      popularQuestions: popularRows.map((r) => ({ queryText: r.query_text, count: r.cnt })),
      unansweredQuestions: unansweredRows.map((r) => ({
        id: r.id,
        queryText: r.query_text,
        userRole: r.user_role,
        institutionId: r.institution_id,
        createdAt: r.created_at,
      })),
      institutionStats: instRows.map((r) => ({
        institutionId: r.institution_id,
        institutionName: r.institution_name,
        documentCount: r.document_count,
        activeDocumentCount: r.active_document_count,
        questionCount: r.question_count,
      })),
    };
  }

  // ==================== AUDIT LOG & SETTINGS ====================

  logAudit(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): void {
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, target_type, target_id, details)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        entry.actorId,
        entry.actorName,
        entry.actorRole,
        entry.action,
        entry.targetType,
        entry.targetId,
        entry.details,
      );
  }

  listAuditLogs(limit = 100): AuditLogEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      actorId: String(r.actor_id),
      actorName: String(r.actor_name),
      actorRole: String(r.actor_role),
      action: String(r.action),
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      details: String(r.details),
      createdAt: String(r.created_at),
    }));
  }

  getSettings(): SystemSettings {
    const rows = this.db.prepare('SELECT key, value FROM system_settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const supabaseConfigured = isSupabaseConfigured();
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    return {
      similarityThreshold: Number.parseFloat(map.get('similarityThreshold') ?? '0.22'),
      maxChunksPerQuery: Number.parseInt(map.get('maxChunksPerQuery') ?? '6', 10),
      strictOfficialOnly: (map.get('strictOfficialOnly') ?? 'true') === 'true',
      enableConflictDetection: (map.get('enableConflictDetection') ?? 'true') === 'true',
      prioritizeLatestRatified: (map.get('prioritizeLatestRatified') ?? 'true') === 'true',
      fallbackMessage: map.get('fallbackMessage') ?? MANDATED_NOT_FOUND_RESPONSE,
      databaseMode: supabaseConfigured ? 'supabase' : 'local-sqlite',
      supabaseConfigured,
      geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
    };
  }

  updateSettings(
    updates: Partial<
      Pick<
        SystemSettings,
        | 'similarityThreshold'
        | 'maxChunksPerQuery'
        | 'strictOfficialOnly'
        | 'enableConflictDetection'
        | 'prioritizeLatestRatified'
        | 'fallbackMessage'
      >
    >,
    actor: UserProfile,
  ): SystemSettings {
    const upsert = this.db.prepare(`
      INSERT INTO system_settings (key, value, updated_by, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')
    `);

    if (updates.similarityThreshold !== undefined) {
      upsert.run('similarityThreshold', String(Math.min(0.9, Math.max(0.05, updates.similarityThreshold))), actor.fullName);
    }
    if (updates.maxChunksPerQuery !== undefined) {
      upsert.run('maxChunksPerQuery', String(Math.min(12, Math.max(2, updates.maxChunksPerQuery))), actor.fullName);
    }
    if (updates.strictOfficialOnly !== undefined) {
      upsert.run('strictOfficialOnly', String(Boolean(updates.strictOfficialOnly)), actor.fullName);
    }
    if (updates.enableConflictDetection !== undefined) {
      upsert.run('enableConflictDetection', String(Boolean(updates.enableConflictDetection)), actor.fullName);
    }
    if (updates.prioritizeLatestRatified !== undefined) {
      upsert.run('prioritizeLatestRatified', String(Boolean(updates.prioritizeLatestRatified)), actor.fullName);
    }
    if (updates.fallbackMessage !== undefined && updates.fallbackMessage.trim()) {
      upsert.run('fallbackMessage', updates.fallbackMessage.trim(), actor.fullName);
    }

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'UPDATE_SETTINGS',
      targetType: 'settings',
      targetId: 'rag',
      details: 'Memperbarui konfigurasi parameter RAG & tata kelola AI.',
    });

    return this.getSettings();
  }

  // ==================== SUPABASE SYNCHRONIZATION ENGINE ====================

  private getLocalTableCount(table: string): number {
    switch (table) {
      case 'institutions':
        return (this.db.prepare('SELECT COUNT(*) as c FROM institutions').get() as { c: number }).c;
      case 'documents':
        return (this.db.prepare('SELECT COUNT(*) as c FROM documents').get() as { c: number }).c;
      case 'document_revisions':
        return (this.db.prepare('SELECT COUNT(*) as c FROM document_revisions').get() as { c: number }).c;
      case 'document_chunks':
        return (this.db.prepare('SELECT COUNT(*) as c FROM document_chunks').get() as { c: number }).c;
      case 'profiles':
        return (this.db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
      case 'audit_logs':
        return (this.db.prepare('SELECT COUNT(*) as c FROM audit_logs').get() as { c: number }).c;
      case 'system_settings':
        return (
          this.db
            .prepare("SELECT COUNT(*) as c FROM system_settings WHERE key NOT LIKE 'lastSupabaseSync%'")
            .get() as { c: number }
        ).c;
      case 'account_recovery_requests':
        return (this.db.prepare('SELECT COUNT(*) as c FROM account_recovery_requests').get() as { c: number }).c;
      default:
        return 0;
    }
  }

  private recordSyncMeta(direction: 'push' | 'pull' | 'test', summary: string, actorName: string): string {
    const now = new Date().toISOString();
    const upsert = this.db.prepare(`
      INSERT INTO system_settings (key, value, updated_by, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')
    `);
    upsert.run('lastSupabaseSyncAt', now, actorName);
    upsert.run('lastSupabaseSyncDirection', direction, actorName);
    upsert.run('lastSupabaseSyncSummary', summary, actorName);
    return now;
  }

  async getSupabaseSyncStatus(): Promise<SupabaseSyncStatusResponse> {
    const rawUrl = process.env.SUPABASE_URL?.trim() || '';
    const hasUrl = Boolean(rawUrl && rawUrl.startsWith('http'));
    const hasAnonKey = Boolean(process.env.SUPABASE_ANON_KEY?.trim());
    const hasServiceRoleKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
    const storageBucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'alhasra-documents';

    let projectHost: string | null = null;
    if (hasUrl) {
      try {
        projectHost = new URL(rawUrl).hostname;
      } catch {
        projectHost = null;
      }
    }

    const metaRows = this.db
      .prepare("SELECT key, value FROM system_settings WHERE key LIKE 'lastSupabaseSync%'")
      .all() as Array<{ key: string; value: string }>;
    const metaMap = new Map(metaRows.map((r) => [r.key, r.value]));

    const tableSpecs: Array<{ table: string; label: string }> = [
      { table: 'institutions', label: 'Unit Lembaga (institutions)' },
      { table: 'documents', label: 'Dokumen Resmi (documents)' },
      { table: 'document_revisions', label: 'Riwayat Revisi (document_revisions)' },
      { table: 'document_chunks', label: 'Potongan Vektor pgvector (document_chunks)' },
      { table: 'profiles', label: 'Profil & Hak Akses Pengguna (profiles)' },
      { table: 'audit_logs', label: 'Audit Log Keamanan (audit_logs)' },
      { table: 'system_settings', label: 'Pengaturan Sistem (system_settings)' },
      { table: 'account_recovery_requests', label: 'Tiket Pemulihan Akun (account_recovery_requests)' },
    ];

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return {
        configured: false,
        hasUrl,
        hasAnonKey,
        hasServiceRoleKey,
        projectHost,
        storageBucket,
        storageBucketReady: null,
        schemaReady: false,
        connectionOk: false,
        connectionMessage:
          'Variabel SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum diatur di environment Secrets server.',
        lastSyncAt: metaMap.get('lastSupabaseSyncAt') ?? null,
        lastSyncDirection: (metaMap.get('lastSupabaseSyncDirection') as SupabaseSyncStatusResponse['lastSyncDirection']) ?? null,
        lastSyncSummary: metaMap.get('lastSupabaseSyncSummary') ?? null,
        tables: tableSpecs.map((spec) => ({
          table: spec.table,
          label: spec.label,
          localCount: this.getLocalTableCount(spec.table),
          remoteCount: null,
          status: 'unconfigured',
          detail: 'Menunggu konfigurasi Secrets Supabase di server.',
        })),
      };
    }

    let missingCount = 0;
    let errorCount = 0;
    const tables: SupabaseTableSyncStatus[] = [];

    for (const spec of tableSpecs) {
      const localCount = this.getLocalTableCount(spec.table);
      try {
        const { count, error } = await supabase
          .from(spec.table)
          .select('*', { count: 'exact', head: true });

        if (error) {
          const msg = error.message || 'Gagal membaca tabel.';
          const isMissing = /does not exist|Could not find the table|relation .* does not exist/i.test(msg);
          if (isMissing) missingCount += 1;
          else errorCount += 1;

          tables.push({
            table: spec.table,
            label: spec.label,
            localCount,
            remoteCount: null,
            status: isMissing ? 'missing-table' : 'error',
            detail: isMissing ? 'Tabel belum dibuat di Supabase (jalankan schema.sql).' : msg,
          });
        } else {
          const remoteCount = count ?? 0;
          const syncState: SupabaseTableSyncStatus['status'] =
            localCount === remoteCount
              ? 'synced'
              : localCount > remoteCount
                ? 'ahead-local'
                : 'ahead-remote';
          tables.push({
            table: spec.table,
            label: spec.label,
            localCount,
            remoteCount,
            status: syncState,
            detail:
              syncState === 'synced'
                ? 'Jumlah baris lokal dan Supabase selaras.'
                : syncState === 'ahead-local'
                  ? `${localCount - remoteCount} data lokal belum didorong ke Supabase.`
                  : `${remoteCount - localCount} data baru tersedia di Supabase.`,
          });
        }
      } catch (err) {
        errorCount += 1;
        tables.push({
          table: spec.table,
          label: spec.label,
          localCount,
          remoteCount: null,
          status: 'error',
          detail: err instanceof Error ? err.message : 'Koneksi terputus.',
        });
      }
    }

    let storageBucketReady = false;
    try {
      const { data: buckets, error: bucketErr } = await supabase.storage.listBuckets();
      if (!bucketErr && Array.isArray(buckets)) {
        storageBucketReady = buckets.some((b) => b.id === storageBucket || b.name === storageBucket);
      }
    } catch {
      storageBucketReady = false;
    }

    const schemaReady = missingCount === 0 && errorCount === 0;
    const connectionOk = errorCount === 0;
    const connectionMessage = schemaReady
      ? `Terhubung ke Supabase (${projectHost}) dan seluruh 8 tabel siap disinkronkan.`
      : missingCount > 0
        ? `Terhubung ke proyek Supabase (${projectHost}), namun ${missingCount} tabel skema belum dijalankan di SQL Editor.`
        : `Koneksi ke Supabase (${projectHost}) mengalami kendala. Periksa URL dan Service Role Key di Secrets.`;

    return {
      configured: true,
      hasUrl,
      hasAnonKey,
      hasServiceRoleKey,
      projectHost,
      storageBucket,
      storageBucketReady,
      schemaReady,
      connectionOk,
      connectionMessage,
      lastSyncAt: metaMap.get('lastSupabaseSyncAt') ?? null,
      lastSyncDirection: (metaMap.get('lastSupabaseSyncDirection') as SupabaseSyncStatusResponse['lastSyncDirection']) ?? null,
      lastSyncSummary: metaMap.get('lastSupabaseSyncSummary') ?? null,
      tables,
    };
  }

  async testSupabaseConnection(actor: UserProfile): Promise<SupabaseSyncStatusResponse> {
    const status = await this.getSupabaseSyncStatus();
    if (!status.configured) {
      throw new Error(status.connectionMessage);
    }
    this.recordSyncMeta('test', status.connectionMessage, actor.fullName);
    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'SUPABASE_CONNECTION_TEST',
      targetType: 'supabase',
      targetId: status.projectHost || 'supabase',
      details: status.connectionMessage,
    });
    return await this.getSupabaseSyncStatus();
  }

  async pushAllToSupabase(actor: UserProfile): Promise<SupabaseSyncResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      throw new Error('SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi di Secrets server.');
    }

    const status = await this.getSupabaseSyncStatus();
    if (!status.schemaReady) {
      throw new Error(
        'Skema tabel Supabase belum siap. Jalankan file supabase/schema.sql di Supabase SQL Editor terlebih dahulu.',
      );
    }

    const warnings: string[] = [];
    const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'alhasra-documents';

    // 1. Institutions
    const instRows = this.db.prepare('SELECT * FROM institutions').all() as Array<Record<string, unknown>>;
    if (instRows.length > 0) {
      const { error } = await supabase.from('institutions').upsert(
        instRows.map((i) => ({
          id: String(i.id),
          code: String(i.code),
          name: String(i.name),
          type: String(i.type),
          head_name: String(i.head_name ?? ''),
          head_title: String(i.head_title ?? ''),
          description: String(i.description ?? ''),
          address: String(i.address ?? ''),
          is_active: Boolean(i.is_active),
        })),
      );
      if (error) throw new Error(`Gagal sinkronisasi tabel institutions: ${error.message}`);
    }

    // 2. System settings (hanya konfigurasi RAG, bukan metadata sync)
    const settingRows = this.db
      .prepare("SELECT key, value, updated_by FROM system_settings WHERE key NOT LIKE 'lastSupabaseSync%'")
      .all() as Array<{ key: string; value: string; updated_by: string }>;
    if (settingRows.length > 0) {
      const { error } = await supabase.from('system_settings').upsert(
        settingRows.map((s) => ({
          key: s.key,
          value: s.value,
          updated_by: s.updated_by,
        })),
      );
      if (error) warnings.push(`Pengaturan: ${error.message}`);
    }

    // 3. Documents & Storage files
    const docRows = this.db.prepare('SELECT * FROM documents').all() as Array<Record<string, unknown>>;
    let storageUploaded = 0;
    if (docRows.length > 0) {
      const { error } = await supabase.from('documents').upsert(
        docRows.map((d) => ({
          id: String(d.id),
          title: String(d.title),
          document_number: String(d.document_number),
          institution_id: String(d.institution_id),
          category: String(d.category),
          status: String(d.status),
          access_level: String(d.access_level),
          version: String(d.version),
          approved_at: d.approved_at ? String(d.approved_at) : null,
          effective_at: d.effective_at ? String(d.effective_at) : null,
          expires_at: d.expires_at ? String(d.expires_at) : null,
          summary: String(d.summary ?? ''),
          raw_text: String(d.raw_text ?? ''),
          file_name: d.file_name ? String(d.file_name) : null,
          file_mime: d.file_mime ? String(d.file_mime) : null,
          file_size: d.file_size !== null && d.file_size !== undefined ? Number(d.file_size) : null,
          storage_path: d.storage_path ? String(d.storage_path) : null,
          uploaded_by: String(d.uploaded_by),
        })),
      );
      if (error) throw new Error(`Gagal sinkronisasi tabel documents: ${error.message}`);

      for (const d of docRows) {
        if (d.storage_path) {
          const localFile = this.getUploadFilePath(String(d.storage_path));
          if (localFile) {
            try {
              const buf = fs.readFileSync(localFile);
              const { error: upErr } = await supabase.storage
                .from(bucket)
                .upload(`${String(d.institution_id)}/${String(d.storage_path)}`, buf, {
                  contentType: d.file_mime ? String(d.file_mime) : 'application/octet-stream',
                  upsert: true,
                });
              if (!upErr) storageUploaded += 1;
            } catch {
              warnings.push(`Berkas ${String(d.file_name || d.storage_path)} gagal diunggah ke Storage.`);
            }
          }
        }
      }
    }

    // 4. Document Revisions
    const revRows = this.db.prepare('SELECT * FROM document_revisions').all() as Array<Record<string, unknown>>;
    if (revRows.length > 0) {
      const { error } = await supabase.from('document_revisions').upsert(
        revRows.map((r) => ({
          id: String(r.id),
          document_id: String(r.document_id),
          version: String(r.version),
          status: String(r.status),
          change_note: String(r.change_note),
          changed_by: String(r.changed_by),
        })),
      );
      if (error) warnings.push(`Riwayat revisi: ${error.message}`);
    }

    // 5. Document Chunks & pgvector Embeddings (batch 50)
    const chunkRows = this.db.prepare('SELECT * FROM document_chunks').all() as Array<Record<string, unknown>>;
    for (let i = 0; i < chunkRows.length; i += 50) {
      const batch = chunkRows.slice(i, i + 50).map((c) => ({
        id: String(c.id),
        document_id: String(c.document_id),
        chunk_index: Number(c.chunk_index),
        article_or_section: String(c.article_or_section ?? ''),
        page_number: Number(c.page_number ?? 1),
        content: String(c.content ?? ''),
        embedding: String(c.embedding_json ?? '[]'),
      }));
      const { error } = await supabase.from('document_chunks').upsert(batch);
      if (error) throw new Error(`Gagal sinkronisasi document_chunks: ${error.message}`);
    }

    // 6. Sinkronkan profil untuk akun yang telah terdaftar di Supabase Auth
    let syncedProfiles = 0;
    try {
      const { data: authUsersData } = await supabase.auth.admin.listUsers({ page: 1, perPage: 200 });
      const authByEmail = new Map(
        (authUsersData?.users ?? [])
          .filter((u) => u.email)
          .map((u) => [u.email!.toLowerCase(), u.id]),
      );
      const localUsers = this.listUsers();
      const matchedProfiles = localUsers
        .filter((u) => authByEmail.has(u.email.toLowerCase()))
        .map((u) => ({
          id: authByEmail.get(u.email.toLowerCase())!,
          email: u.email,
          full_name: u.fullName,
          role: u.role,
          institution_id: u.institutionId,
          is_active: u.isActive,
        }));
      if (matchedProfiles.length > 0) {
        const { error: profErr } = await supabase.from('profiles').upsert(matchedProfiles);
        if (profErr) warnings.push(`Profil pengguna: ${profErr.message}`);
        else syncedProfiles = matchedProfiles.length;
      }
    } catch {
      warnings.push('Sinkronisasi tabel profiles membutuhkan pengguna terdaftar di Supabase Auth.');
    }

    // 7. Audit Logs (maks 100 terbaru)
    const auditRows = this.db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100')
      .all() as Array<Record<string, unknown>>;
    if (auditRows.length > 0) {
      const { error } = await supabase.from('audit_logs').upsert(
        auditRows.map((a) => ({
          id: String(a.id),
          actor_id: String(a.actor_id),
          actor_name: String(a.actor_name),
          actor_role: String(a.actor_role),
          action: String(a.action),
          target_type: String(a.target_type),
          target_id: String(a.target_id),
          details: String(a.details),
        })),
      );
      if (error) warnings.push(`Audit log: ${error.message}`);
    }

    const summary = `Dorong selesai: ${instRows.length} lembaga, ${docRows.length} dokumen, ${revRows.length} revisi, ${chunkRows.length} vektor pgvector, ${storageUploaded} berkas Storage.`;
    const syncedAt = this.recordSyncMeta('push', summary, actor.fullName);

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'SUPABASE_SYNC_PUSH',
      targetType: 'supabase',
      targetId: bucket,
      details: summary,
    });

    return {
      direction: 'push',
      syncedAt,
      summary,
      counts: {
        institutions: instRows.length,
        documents: docRows.length,
        revisions: revRows.length,
        chunks: chunkRows.length,
        storageFiles: storageUploaded,
        profiles: syncedProfiles,
        auditLogs: auditRows.length,
        settings: settingRows.length,
      },
      warnings,
    };
  }

  async pullFromSupabase(actor: UserProfile): Promise<SupabaseSyncResult> {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      throw new Error('SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi di Secrets server.');
    }

    const status = await this.getSupabaseSyncStatus();
    if (!status.schemaReady) {
      throw new Error(
        'Skema tabel Supabase belum siap. Jalankan file supabase/schema.sql di Supabase SQL Editor terlebih dahulu.',
      );
    }

    const warnings: string[] = [];

    // 1. Pull institutions
    const { data: remoteInsts, error: instErr } = await supabase.from('institutions').select('*');
    if (instErr) throw new Error(`Gagal menarik institutions: ${instErr.message}`);
    const upsertInst = this.db.prepare(`
      INSERT INTO institutions (id, code, name, type, head_name, head_title, description, address, is_active, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        code = excluded.code,
        name = excluded.name,
        type = excluded.type,
        head_name = excluded.head_name,
        head_title = excluded.head_title,
        description = excluded.description,
        address = excluded.address,
        is_active = excluded.is_active,
        updated_at = datetime('now')
    `);
    for (const i of remoteInsts ?? []) {
      upsertInst.run(
        String(i.id),
        String(i.code),
        String(i.name),
        String(i.type),
        String(i.head_name ?? ''),
        String(i.head_title ?? ''),
        String(i.description ?? ''),
        String(i.address ?? ''),
        i.is_active ? 1 : 0,
      );
    }

    // 2. Pull documents
    const { data: remoteDocs, error: docErr } = await supabase.from('documents').select('*');
    if (docErr) throw new Error(`Gagal menarik documents: ${docErr.message}`);
    const upsertDoc = this.db.prepare(`
      INSERT INTO documents (
        id, title, document_number, institution_id, category, status, access_level,
        version, approved_at, effective_at, expires_at, summary, raw_text,
        file_name, file_mime, file_size, storage_path, uploaded_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        document_number = excluded.document_number,
        institution_id = excluded.institution_id,
        category = excluded.category,
        status = excluded.status,
        access_level = excluded.access_level,
        version = excluded.version,
        approved_at = excluded.approved_at,
        effective_at = excluded.effective_at,
        expires_at = excluded.expires_at,
        summary = excluded.summary,
        raw_text = excluded.raw_text,
        file_name = excluded.file_name,
        file_mime = excluded.file_mime,
        file_size = excluded.file_size,
        storage_path = excluded.storage_path,
        uploaded_by = excluded.uploaded_by,
        updated_at = excluded.updated_at
    `);
    for (const d of remoteDocs ?? []) {
      const now = new Date().toISOString();
      upsertDoc.run(
        String(d.id),
        String(d.title),
        String(d.document_number),
        String(d.institution_id),
        String(d.category),
        String(d.status),
        String(d.access_level),
        String(d.version ?? '1.0'),
        d.approved_at ? String(d.approved_at) : null,
        d.effective_at ? String(d.effective_at) : null,
        d.expires_at ? String(d.expires_at) : null,
        String(d.summary ?? ''),
        String(d.raw_text ?? ''),
        d.file_name ? String(d.file_name) : null,
        d.file_mime ? String(d.file_mime) : null,
        d.file_size !== null && d.file_size !== undefined ? Number(d.file_size) : null,
        d.storage_path ? String(d.storage_path) : null,
        String(d.uploaded_by ?? 'Supabase Sync'),
        String(d.created_at ?? now),
        String(d.updated_at ?? now),
      );
    }

    // 3. Pull revisions
    const { data: remoteRevs, error: revErr } = await supabase.from('document_revisions').select('*');
    if (revErr) warnings.push(`Riwayat revisi: ${revErr.message}`);
    const upsertRev = this.db.prepare(`
      INSERT INTO document_revisions (id, document_id, version, status, change_note, changed_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        version = excluded.version,
        status = excluded.status,
        change_note = excluded.change_note,
        changed_by = excluded.changed_by
    `);
    for (const r of remoteRevs ?? []) {
      upsertRev.run(
        String(r.id),
        String(r.document_id),
        String(r.version),
        String(r.status),
        String(r.change_note),
        String(r.changed_by),
        String(r.created_at ?? new Date().toISOString()),
      );
    }

    // 4. Pull chunks & pgvector embeddings
    const { data: remoteChunks, error: chunkErr } = await supabase.from('document_chunks').select('*');
    if (chunkErr) throw new Error(`Gagal menarik document_chunks: ${chunkErr.message}`);
    const upsertChunk = this.db.prepare(`
      INSERT INTO document_chunks (id, document_id, chunk_index, article_or_section, page_number, content, embedding_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        chunk_index = excluded.chunk_index,
        article_or_section = excluded.article_or_section,
        page_number = excluded.page_number,
        content = excluded.content,
        embedding_json = excluded.embedding_json
    `);
    for (const c of remoteChunks ?? []) {
      const embJson =
        typeof c.embedding === 'string'
          ? c.embedding
          : Array.isArray(c.embedding)
            ? JSON.stringify(c.embedding)
            : '[]';
      upsertChunk.run(
        String(c.id),
        String(c.document_id),
        Number(c.chunk_index),
        String(c.article_or_section ?? ''),
        Number(c.page_number ?? 1),
        String(c.content ?? ''),
        embJson,
      );
    }

    const instCount = remoteInsts?.length ?? 0;
    const docCount = remoteDocs?.length ?? 0;
    const revCount = remoteRevs?.length ?? 0;
    const chunkCount = remoteChunks?.length ?? 0;

    const summary = `Tarik selesai: ${instCount} lembaga, ${docCount} dokumen, ${revCount} revisi, ${chunkCount} vektor dari Supabase.`;
    const syncedAt = this.recordSyncMeta('pull', summary, actor.fullName);

    this.logAudit({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'SUPABASE_SYNC_PULL',
      targetType: 'supabase',
      targetId: status.projectHost || 'supabase',
      details: summary,
    });

    return {
      direction: 'pull',
      syncedAt,
      summary,
      counts: {
        institutions: instCount,
        documents: docCount,
        revisions: revCount,
        chunks: chunkCount,
        storageFiles: 0,
        profiles: 0,
        auditLogs: 0,
        settings: 0,
      },
      warnings,
    };
  }
}

export const dataStore = new AlHasraDataStore();
