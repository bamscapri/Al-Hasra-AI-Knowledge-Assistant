import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  ACCESS_LEVELS,
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATUSES,
  USER_ROLES,
  type AccessLevel,
  type DocumentCategory,
  type DocumentStatus,
  type UserProfile,
  type UserRole,
} from './src/shared/types.ts';
import {
  canAccessDocument,
  canEditDocumentInInstitution,
  ROLE_CAPABILITIES,
} from './src/shared/rbac.ts';
import { dataStore, verifySessionToken } from './src/server/db/store.ts';
import { detectPotentialPolicyConflict } from './src/server/rag/chunker.ts';
import { extractTextFromBuffer } from './src/server/rag/extractor.ts';
import {
  generateGroundedPolicyAnswer,
  mapContextsToCitations,
} from './src/server/rag/gemini.ts';

dotenv.config();

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const ALLOWED_UPLOAD_EXTS = new Set(['.pdf', '.docx', '.xlsx', '.xls', '.csv', '.txt', '.md']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
      cb(new Error('Format file tidak didukung. Gunakan PDF, DOCX, XLSX, CSV, atau TXT.'));
      return;
    }
    cb(null, true);
  },
});

interface AuthenticatedRequest extends Request {
  realUser?: UserProfile;
  effectiveUser?: UserProfile;
}

async function ensureSeedMiddleware(_req: Request, _res: Response, next: NextFunction) {
  try {
    await dataStore.ensureSeeded();
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk terlebih dahulu.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi kedaluwarsa atau tidak valid. Silakan masuk kembali.' });
    return;
  }

  const realUser = dataStore.getUserById(payload.sub);
  if (!realUser || !realUser.isActive) {
    res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
    return;
  }

  req.realUser = realUser;

  // Simulasi perspektif peran hanya diizinkan untuk Administrator / Ketua Yayasan
  const previewRole = req.headers['x-preview-role'];
  const previewInst = req.headers['x-preview-institution'];
  if (
    typeof previewRole === 'string' &&
    ROLE_CAPABILITIES[realUser.role].canPreviewRoles &&
    (USER_ROLES as readonly string[]).includes(previewRole)
  ) {
    req.effectiveUser = {
      ...realUser,
      role: previewRole as UserRole,
      institutionId:
        typeof previewInst === 'string' && previewInst.trim()
          ? previewInst.trim()
          : realUser.institutionId,
    };
  } else {
    req.effectiveUser = realUser;
  }

  next();
}

export async function createApp(options?: { disableVite?: boolean }) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'alhasra-knowledge-assistant' });
  });

  app.use('/api', ensureSeedMiddleware);

  // ==================== AUTH ROUTES ====================

  app.get('/api/auth/status', (_req, res) => {
    res.json({
      bootstrapped: dataStore.hasBootstrappedAdmin(),
    });
  });

  app.post('/api/auth/bootstrap', async (req, res) => {
    try {
      const { fullName, email, password, role } = req.body as {
        fullName?: string;
        email?: string;
        password?: string;
        role?: UserRole;
      };
      if (!fullName?.trim() || !email?.trim() || !password || password.length < 8) {
        res.status(400).json({
          error: 'Nama lengkap, email, dan kata sandi (minimal 8 karakter) wajib diisi.',
        });
        return;
      }
      const result = await dataStore.bootstrapAdmin({ fullName, email, password, role });
      res.status(201).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal aktivasi akun.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email?.trim() || !password) {
        res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
        return;
      }
      const result = await dataStore.login(email, password);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal masuk.';
      res.status(401).json({ error: message });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      user: req.realUser,
      effectiveUser: req.effectiveUser,
    });
  });

  app.get('/api/public/institutions', (_req, res) => {
    const list = dataStore.listInstitutions().map((i) => ({
      id: i.id,
      name: i.name,
      type: i.type,
    }));
    res.json({ institutions: list });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    try {
      const { email, note } = req.body as { email?: string; note?: string };
      if (!email?.trim() || !email.includes('@')) {
        res.status(400).json({ error: 'Masukkan email institusi yang valid.' });
        return;
      }
      const result = await dataStore.requestPasswordReset(email, note ?? '');
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mencatat permintaan reset sandi.',
      });
    }
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    try {
      const { email, code, newPassword } = req.body as {
        email?: string;
        code?: string;
        newPassword?: string;
      };
      if (!email?.trim() || !code?.trim() || !newPassword) {
        res.status(400).json({ error: 'Email, kode verifikasi 6-digit, dan kata sandi baru wajib diisi.' });
        return;
      }
      await dataStore.verifyAndResetPassword({ email, code, newPassword });
      res.json({
        message: 'Kata sandi berhasil diperbarui. Silakan masuk menggunakan kata sandi baru Anda.',
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menyetel ulang kata sandi.',
      });
    }
  });

  app.post('/api/auth/forgot-account', (req, res) => {
    try {
      const { fullName, institutionId, note } = req.body as {
        fullName?: string;
        institutionId?: string;
        note?: string;
      };
      if (!fullName?.trim() || !institutionId?.trim()) {
        res.status(400).json({ error: 'Nama lengkap dan unit lembaga wajib diisi.' });
        return;
      }
      const result = dataStore.requestAccountRecovery({ fullName, institutionId, note });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim permintaan bantuan akun.',
      });
    }
  });

  app.patch('/api/auth/account', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { fullName, currentPassword, newPassword } = req.body as {
        fullName?: string;
        currentPassword?: string;
        newPassword?: string;
      };
      if (fullName !== undefined && !fullName.trim()) {
        res.status(400).json({ error: 'Nama lengkap tidak boleh kosong.' });
        return;
      }
      const updated = await dataStore.updateOwnAccount(req.realUser!.id, {
        fullName,
        currentPassword,
        newPassword,
      });
      res.json({ user: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui akun.',
      });
    }
  });

  // ==================== INSTITUTIONS ====================

  app.get('/api/institutions', requireAuth, (_req, res) => {
    res.json({ institutions: dataStore.listInstitutions() });
  });

  app.patch('/api/institutions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageInstitutions) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengelola data lembaga.' });
      return;
    }
    try {
      const updated = dataStore.updateInstitution(String(req.params.id), req.body, user);
      res.json({ institution: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui lembaga.' });
    }
  });

  // ==================== DOCUMENTS & UPLOAD ====================

  app.get('/api/documents', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    const { institutionId, category, status, search } = req.query as Record<string, string | undefined>;
    const docs = dataStore.listDocumentsForUser(user, { institutionId, category, status, search });
    // Jangan kirim rawText penuh dalam list table untuk efisiensi payload
    res.json({
      documents: docs.map(({ rawText: _raw, ...rest }) => rest),
    });
  });

  app.get('/api/documents/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    const doc = await dataStore.getDocumentById(String(req.params.id));
    if (!doc) {
      res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
      return;
    }
    if (!canAccessDocument(user, doc, { includeNonRatified: true })) {
      dataStore.logAudit({
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        action: 'ACCESS_DENIED',
        targetType: 'document',
        targetId: doc.id,
        details: `Upaya akses ditolak ke "${doc.title}" (${doc.accessLevel}, ${doc.institutionId}).`,
      });
      res.status(403).json({
        error: 'Akses ditolak. Dokumen ini bersifat terbatas atau di luar kewenangan lembaga Anda.',
      });
      return;
    }
    const revisions = dataStore.getDocumentRevisions(doc.id);
    res.json({ document: doc, revisions });
  });

  app.get('/api/documents/:id/download', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    const doc = await dataStore.getDocumentById(String(req.params.id));
    if (!doc) {
      res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
      return;
    }
    if (!canAccessDocument(user, doc, { includeNonRatified: true })) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses mengunduh dokumen ini.' });
      return;
    }

    if (doc.storagePath) {
      const localFile = dataStore.getUploadFilePath(doc.storagePath);
      if (localFile) {
        res.download(localFile, doc.fileName || `${doc.documentNumber}.pdf`);
        return;
      }
    }

    const safeFileName = `${doc.documentNumber.replace(/[^a-zA-Z0-9._-]/g, '_')}.txt`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.send(`${doc.title}\nNomor: ${doc.documentNumber}\nStatus: ${doc.status}\n\n${doc.rawText}`);
  });

  app.post('/api/documents/upload', requireAuth, upload.single('file'), async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    try {
      const body = req.body as Record<string, string | undefined>;
      const institutionId = body.institutionId || user.institutionId;

      if (!canEditDocumentInInstitution(user.role, user.institutionId, institutionId)) {
        res.status(403).json({
          error: 'Anda tidak memiliki kewenangan mengunggah dokumen untuk lembaga tersebut.',
        });
        return;
      }

      const title = body.title?.trim();
      const documentNumber = body.documentNumber?.trim();
      const category = (body.category as DocumentCategory) || 'Regulasi Umum';
      const status = (body.status as DocumentStatus) || 'Draft';
      const accessLevel = (body.accessLevel as AccessLevel) || 'Internal';
      const version = body.version?.trim() || '1.0';

      if (!title || !documentNumber) {
        res.status(400).json({ error: 'Judul dokumen dan nomor dokumen wajib diisi.' });
        return;
      }
      if (!(DOCUMENT_CATEGORIES as readonly string[]).includes(category)) {
        res.status(400).json({ error: 'Kategori dokumen tidak valid.' });
        return;
      }
      if (!(DOCUMENT_STATUSES as readonly string[]).includes(status)) {
        res.status(400).json({ error: 'Status dokumen tidak valid.' });
        return;
      }
      if (!(ACCESS_LEVELS as readonly string[]).includes(accessLevel)) {
        res.status(400).json({ error: 'Tingkat akses dokumen tidak valid.' });
        return;
      }

      let extractedText = body.rawText?.trim() || '';
      if (req.file) {
        const extracted = await extractTextFromBuffer(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype,
        );
        if (extracted.text.trim()) {
          extractedText = extracted.text.trim();
        }
      }

      if (!extractedText || extractedText.length < 20) {
        res.status(400).json({
          error: 'Teks dokumen kosong atau terlalu pendek (minimal 20 karakter) untuk diindeks ke Knowledge Base.',
        });
        return;
      }

      const doc = await dataStore.createDocument(
        {
          title,
          documentNumber,
          institutionId,
          category,
          status,
          accessLevel,
          version,
          approvedAt: body.approvedAt || null,
          effectiveAt: body.effectiveAt || null,
          expiresAt: body.expiresAt || null,
          summary: body.summary?.trim() || extractedText.slice(0, 220),
          rawText: extractedText,
          fileBuffer: req.file?.buffer ?? null,
          fileName: req.file?.originalname ?? null,
          fileMime: req.file?.mimetype ?? 'text/plain',
          fileSize: req.file?.size ?? Buffer.byteLength(extractedText, 'utf8'),
        },
        user,
      );

      res.status(201).json({ document: doc });
    } catch (err) {
      console.error('Upload document error:', err);
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengunggah dan memproses dokumen.',
      });
    }
  });

  app.patch('/api/documents/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    try {
      const existing = await dataStore.getDocumentById(String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
        return;
      }
      if (!canEditDocumentInInstitution(user.role, user.institutionId, existing.institutionId)) {
        res.status(403).json({ error: 'Anda tidak memiliki izin mengubah dokumen lembaga ini.' });
        return;
      }
      const updated = await dataStore.updateDocumentMetadataAndStatus(existing.id, req.body, user);
      res.json({ document: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui dokumen.' });
    }
  });

  app.delete('/api/documents/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    try {
      const existing = await dataStore.getDocumentById(String(req.params.id));
      if (!existing) {
        res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
        return;
      }
      if (!canEditDocumentInInstitution(user.role, user.institutionId, existing.institutionId)) {
        res.status(403).json({ error: 'Anda tidak memiliki izin menghapus dokumen lembaga ini.' });
        return;
      }
      dataStore.deleteDocument(existing.id, user);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus dokumen.' });
    }
  });

  // ==================== KNOWLEDGE BASE SEMANTIC SEARCH ====================

  app.post('/api/knowledge/search', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    try {
      const { query, institutionId, category, status } = req.body as {
        query?: string;
        institutionId?: string;
        category?: string;
        status?: string;
      };
      if (!query?.trim()) {
        res.status(400).json({ error: 'Kata kunci pencarian wajib diisi.' });
        return;
      }
      const includeNonRatified =
        ROLE_CAPABILITIES[user.role].canViewDraftAndRevoked && status && status !== 'Disahkan';

      const results = await dataStore.searchKnowledgeBase({
        query: query.trim(),
        user,
        institutionFilter: institutionId ?? null,
        categoryFilter: category ?? null,
        statusFilter: status ?? 'Disahkan',
        limit: 12,
        includeNonRatified: Boolean(includeNonRatified),
      });

      res.json({ results });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Pencarian semantik gagal.' });
    }
  });

  // ==================== AI CHATBOT (RAG) ====================

  app.get('/api/chat/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
    const sessions = dataStore.listChatSessions(req.realUser!.id);
    res.json({ sessions });
  });

  app.get('/api/chat/sessions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const data = dataStore.getChatSession(String(req.params.id), req.realUser!.id);
    if (!data) {
      res.status(404).json({ error: 'Riwayat percakapan tidak ditemukan.' });
      return;
    }
    res.json(data);
  });

  app.post('/api/chat/ask', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    const realUser = req.realUser!;
    try {
      const { question, sessionId, institutionFilter } = req.body as {
        question?: string;
        sessionId?: string | null;
        institutionFilter?: string | null;
      };

      if (!question?.trim()) {
        res.status(400).json({ error: 'Pertanyaan tidak boleh kosong.' });
        return;
      }

      const cleanQuestion = question.trim();
      const session = dataStore.ensureChatSession(
        realUser.id,
        sessionId ?? null,
        cleanQuestion,
        institutionFilter ?? null,
      );

      const priorSession = dataStore.getChatSession(session.id, realUser.id);
      const history = (priorSession?.messages ?? []).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const userMessage = dataStore.saveChatMessage({
        sessionId: session.id,
        role: 'user',
        content: cleanQuestion,
        citations: [],
        conflictDetected: false,
        conflictSummary: null,
        distinctionNote: null,
        found: true,
        feedback: null,
      });

      const settings = dataStore.getSettings();
      const contexts = await dataStore.searchKnowledgeBase({
        query: cleanQuestion,
        user,
        institutionFilter: institutionFilter ?? null,
        statusFilter: settings.strictOfficialOnly ? 'Disahkan' : null,
        limit: settings.maxChunksPerQuery,
        includeNonRatified: !settings.strictOfficialOnly,
      });

      const conflictCheck = settings.enableConflictDetection
        ? detectPotentialPolicyConflict(
            contexts.map((c) => ({
              institutionId: c.institutionId,
              institutionName: c.institutionName,
              documentTitle: c.documentTitle,
              documentNumber: c.documentNumber,
              version: c.version,
              status: c.status as DocumentStatus,
              content: c.content,
            })),
          )
        : { hasPotentialConflict: false, reason: null };

      const institutions = dataStore.listInstitutions();
      const userInstName =
        institutions.find((i) => i.id === user.institutionId)?.name ?? user.institutionId;

      const ragResult = await generateGroundedPolicyAnswer({
        question: cleanQuestion,
        user,
        institutionName: userInstName,
        contexts,
        history,
        preliminaryConflictNote: conflictCheck.reason,
      });

      const citations = ragResult.found
        ? mapContextsToCitations(contexts, ragResult.citedChunkIds)
        : [];

      const assistantMessage = dataStore.saveChatMessage({
        sessionId: session.id,
        role: 'assistant',
        content: ragResult.answer,
        citations,
        conflictDetected: ragResult.conflictDetected,
        conflictSummary: ragResult.conflictSummary,
        distinctionNote: ragResult.distinctionNote,
        found: ragResult.found,
        feedback: null,
      });

      dataStore.recordQueryAnalytics({
        userId: realUser.id,
        userRole: user.role,
        institutionId: institutionFilter && institutionFilter !== 'all' ? institutionFilter : user.institutionId,
        queryText: cleanQuestion,
        answered: ragResult.found,
        conflictDetected: ragResult.conflictDetected,
        matchedDocumentIds: Array.from(new Set(citations.map((c) => c.documentId))),
      });

      dataStore.logAudit({
        actorId: realUser.id,
        actorName: realUser.fullName,
        actorRole: user.role,
        action: 'AI_CHAT_QUERY',
        targetType: 'chat_session',
        targetId: session.id,
        details: `Pertanyaan "${cleanQuestion.slice(0, 70)}" -> ${ragResult.found ? `${citations.length} sitasi` : 'Tidak ditemukan'}.`,
      });

      res.json({
        session,
        userMessage,
        assistantMessage,
      });
    } catch (err) {
      console.error('AI chat error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memproses pertanyaan AI.',
      });
    }
  });

  app.post('/api/chat/messages/:id/feedback', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const { feedback } = req.body as { feedback?: -1 | 1 };
      if (feedback !== 1 && feedback !== -1) {
        res.status(400).json({ error: 'Nilai feedback harus 1 atau -1.' });
        return;
      }
      dataStore.setMessageFeedback(String(req.params.id), req.realUser!.id, feedback);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan feedback.' });
    }
  });

  // ==================== USER MANAGEMENT ====================

  app.get('/api/users', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageUsers && user.role !== 'Pengurus Yayasan') {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses melihat daftar pengguna.' });
      return;
    }
    res.json({ users: dataStore.listUsers() });
  });

  app.post('/api/users', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageUsers) {
      res.status(403).json({ error: 'Hanya Administrator atau Ketua Yayasan yang dapat menambah pengguna.' });
      return;
    }
    try {
      const { fullName, email, password, role, institutionId } = req.body as {
        fullName?: string;
        email?: string;
        password?: string;
        role?: UserRole;
        institutionId?: string;
      };
      if (!fullName?.trim() || !email?.trim() || !password || password.length < 8 || !role || !institutionId) {
        res.status(400).json({ error: 'Seluruh data pengguna dan kata sandi (min. 8 karakter) wajib diisi.' });
        return;
      }
      if (!(USER_ROLES as readonly string[]).includes(role)) {
        res.status(400).json({ error: 'Peran pengguna tidak valid.' });
        return;
      }
      const created = await dataStore.createUser(
        { fullName, email, password, role, institutionId },
        user,
      );
      res.status(201).json({ user: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah pengguna.' });
    }
  });

  app.patch('/api/users/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageUsers) {
      res.status(403).json({ error: 'Anda tidak memiliki izin mengubah data pengguna.' });
      return;
    }
    try {
      const updated = dataStore.updateUser(String(req.params.id), req.body, user);
      res.json({ user: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui pengguna.' });
    }
  });

  app.post('/api/users/:id/reset-password', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageUsers || !ROLE_CAPABILITIES[req.realUser!.role].canManageUsers) {
      res.status(403).json({ error: 'Hanya Administrator atau Ketua Yayasan yang dapat menyetel ulang kata sandi.' });
      return;
    }
    try {
      const { newPassword } = req.body as { newPassword?: string };
      if (!newPassword || newPassword.length < 8) {
        res.status(400).json({ error: 'Kata sandi baru wajib minimal 8 karakter.' });
        return;
      }
      await dataStore.adminResetUserPassword(String(req.params.id), newPassword, req.realUser!);
      res.json({ message: 'Kata sandi pengguna berhasil disetel ulang.' });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyetel ulang kata sandi.' });
    }
  });

  app.get('/api/recovery-requests', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageUsers) {
      res.status(403).json({ error: 'Akses daftar pemulihan akun khusus Administrator dan Ketua Yayasan.' });
      return;
    }
    res.json({ requests: dataStore.listRecoveryRequests() });
  });

  app.post('/api/recovery-requests/:id/issue-code', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageUsers || !ROLE_CAPABILITIES[req.realUser!.role].canManageUsers) {
      res.status(403).json({ error: 'Hanya Administrator atau Ketua Yayasan yang dapat menerbitkan kode reset.' });
      return;
    }
    try {
      const issued = dataStore.issueRecoveryCode(String(req.params.id), req.realUser!);
      res.json(issued);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menerbitkan kode reset.' });
    }
  });

  app.patch('/api/recovery-requests/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageUsers || !ROLE_CAPABILITIES[req.realUser!.role].canManageUsers) {
      res.status(403).json({ error: 'Tidak memiliki izin memperbarui status tiket pemulihan.' });
      return;
    }
    try {
      const { status } = req.body as { status?: 'resolved' | 'dismissed' };
      if (status !== 'resolved' && status !== 'dismissed') {
        res.status(400).json({ error: 'Status pemulihan harus resolved atau dismissed.' });
        return;
      }
      dataStore.updateRecoveryRequestStatus(String(req.params.id), status, req.realUser!);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui tiket pemulihan.' });
    }
  });

  // ==================== ANALYTICS, AUDIT LOG & SETTINGS ====================

  app.get('/api/analytics', requireAuth, (_req, res) => {
    res.json({ analytics: dataStore.getAnalyticsSummary() });
  });

  app.get('/api/audit-logs', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canViewAuditLogs) {
      res.status(403).json({ error: 'Audit log hanya dapat diakses oleh manajemen yayasan/SPMI/administrator.' });
      return;
    }
    res.json({ logs: dataStore.listAuditLogs(120) });
  });

  app.get('/api/settings', requireAuth, (_req, res) => {
    res.json({ settings: dataStore.getSettings() });
  });

  app.patch('/api/settings', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageSettings) {
      res.status(403).json({ error: 'Hanya Administrator atau Ketua Yayasan yang dapat mengubah pengaturan sistem.' });
      return;
    }
    res.json({ settings: dataStore.updateSettings(req.body, user) });
  });

  app.get('/api/settings/supabase-schema', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageSettings) {
      res.status(403).json({ error: 'Akses skema SQL terbatas untuk Administrator dan Ketua Yayasan.' });
      return;
    }
    const schemaPath = path.resolve(process.cwd(), 'supabase', 'schema.sql');
    const sql = fs.existsSync(schemaPath) ? fs.readFileSync(schemaPath, 'utf8') : '';
    res.json({ sql });
  });

  // ==================== SUPABASE SYNCHRONIZATION ====================

  app.get('/api/supabase/status', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageSettings || !ROLE_CAPABILITIES[req.realUser!.role].canManageSettings) {
      res.status(403).json({
        error: 'Akses sinkronisasi Supabase terbatas untuk Administrator dan Ketua Yayasan.',
      });
      return;
    }
    try {
      const status = await dataStore.getSupabaseSyncStatus();
      res.json({ status });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal memeriksa status koneksi Supabase.',
      });
    }
  });

  app.post('/api/supabase/test', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageSettings || !ROLE_CAPABILITIES[req.realUser!.role].canManageSettings) {
      res.status(403).json({
        error: 'Hanya Administrator atau Ketua Yayasan yang dapat menguji koneksi Supabase.',
      });
      return;
    }
    try {
      const status = await dataStore.testSupabaseConnection(req.realUser!);
      res.json({ status });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Uji koneksi Supabase gagal.',
      });
    }
  });

  app.post('/api/supabase/sync', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.effectiveUser!;
    if (!ROLE_CAPABILITIES[user.role].canManageSettings || !ROLE_CAPABILITIES[req.realUser!.role].canManageSettings) {
      res.status(403).json({
        error: 'Hanya Administrator atau Ketua Yayasan yang dapat menjalankan sinkronisasi Supabase.',
      });
      return;
    }
    try {
      const { direction } = (req.body ?? {}) as { direction?: string };
      if (direction !== 'push' && direction !== 'pull') {
        res.status(400).json({ error: "Arah sinkronisasi wajib bernilai 'push' atau 'pull'." });
        return;
      }
      const result =
        direction === 'push'
          ? await dataStore.pushAllToSupabase(req.realUser!)
          : await dataStore.pullFromSupabase(req.realUser!);
      const status = await dataStore.getSupabaseSyncStatus();
      res.json({ result, status });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Sinkronisasi data Supabase gagal dijalankan.',
      });
    }
  });

  // Catch-all 404 untuk endpoint /api yang tidak terdaftar (mencegah fallthrough ke Vite/SPA)
  app.use('/api', (req: Request, res: Response) => {
    res.status(404).json({
      error: `Endpoint API tidak ditemukan (${req.method} ${req.originalUrl}). Silakan muat ulang halaman jika aplikasi baru saja diperbarui.`,
    });
  });

  // Error handler multer & API
  app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(400).json({ error: err.message || 'Permintaan API gagal diproses.' });
  });

  // Vite dev middleware or production static assets
  if (!options?.disableVite) {
    if (process.env.NODE_ENV !== 'production') {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}

if (process.env.ALHASRA_NO_LISTEN !== '1') {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`AL HASRA AI KNOWLEDGE ASSISTANT server listening on http://0.0.0.0:${PORT}`);
        void dataStore.ensureSeeded().catch((err) => {
          console.error('Background seed warning:', err);
        });
      });
    })
    .catch((err) => {
      console.error('Fatal server startup error:', err);
      process.exit(1);
    });
}
