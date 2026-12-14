-- ============================================================================
-- AL HASRA AI KNOWLEDGE ASSISTANT — SUPABASE POSTGRESQL + PGVECTOR + RLS SCHEMA
-- ============================================================================
-- Jalankan skrip ini pada Supabase SQL Editor untuk menginisialisasi:
-- 1. Ekstensi pgvector & pgcrypto
-- 2. Tabel organisasi, profil pengguna, dokumen, revisi, chunks (vector 768),
--    riwayat percakapan, analitik pertanyaan, audit log, dan pengaturan
-- 3. Fungsi pencarian semantik match_document_chunks dengan filter RBAC
-- 4. Bucket Supabase Storage & Row Level Security (RLS) pada seluruh tabel
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Tabel Lembaga / Organisasi
CREATE TABLE IF NOT EXISTS public.institutions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('Pusat Kebijakan', 'Unit Pendidikan', 'Unit Keagamaan')),
  head_name TEXT NOT NULL DEFAULT '',
  head_title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Tabel Profil Pengguna (terhubung ke auth.users Supabase)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN (
    'Ketua Yayasan',
    'Pengurus Yayasan',
    'Koordinator SPMI',
    'Kepala Sekolah',
    'Pengelola Islamic Center',
    'Guru',
    'Karyawan',
    'Administrator'
  )),
  institution_id TEXT NOT NULL REFERENCES public.institutions(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tabel Dokumen Kebijakan, SK, SOP, & Pedoman
CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  document_number TEXT NOT NULL,
  institution_id TEXT NOT NULL REFERENCES public.institutions(id),
  category TEXT NOT NULL CHECK (category IN (
    'Kebijakan Yayasan',
    'Surat Keputusan (SK)',
    'SOP Operasional',
    'Pedoman Akademik',
    'Peraturan Kepegawaian',
    'Kebijakan Keuangan',
    'Pedoman SPMI',
    'Regulasi Umum'
  )),
  status TEXT NOT NULL CHECK (status IN ('Draft', 'Review', 'Disahkan', 'Direvisi', 'Dicabut')),
  access_level TEXT NOT NULL CHECK (access_level IN ('Publik', 'Internal', 'Rahasia')),
  version TEXT NOT NULL DEFAULT '1.0',
  approved_at DATE,
  effective_at DATE,
  expires_at DATE,
  summary TEXT NOT NULL DEFAULT '',
  raw_text TEXT NOT NULL DEFAULT '',
  file_name TEXT,
  file_mime TEXT,
  file_size INTEGER,
  storage_path TEXT,
  uploaded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tabel Riwayat Revisi Dokumen
CREATE TABLE IF NOT EXISTS public.document_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  status TEXT NOT NULL,
  change_note TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Tabel Potongan Teks & Embedding (pgvector 768 dimensi)
CREATE TABLE IF NOT EXISTS public.document_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  article_or_section TEXT NOT NULL DEFAULT '',
  page_number INTEGER NOT NULL DEFAULT 1,
  content TEXT NOT NULL,
  embedding VECTOR(768),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_chunks_doc_id ON public.document_chunks(document_id);
CREATE INDEX IF NOT EXISTS idx_document_chunks_embedding ON public.document_chunks
  USING hnsw (embedding vector_cosine_ops);

-- 6. Tabel Sesi & Pesan Percakapan AI Chatbot
CREATE TABLE IF NOT EXISTS public.chat_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  institution_filter TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  conflict_detected BOOLEAN NOT NULL DEFAULT FALSE,
  conflict_summary TEXT,
  distinction_note TEXT,
  found BOOLEAN NOT NULL DEFAULT TRUE,
  feedback INTEGER CHECK (feedback IN (-1, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Tabel Analitik Pertanyaan
CREATE TABLE IF NOT EXISTS public.query_analytics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  user_role TEXT NOT NULL,
  institution_id TEXT NOT NULL,
  query_text TEXT NOT NULL,
  answered BOOLEAN NOT NULL DEFAULT TRUE,
  conflict_detected BOOLEAN NOT NULL DEFAULT FALSE,
  matched_document_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  satisfaction INTEGER CHECK (satisfaction IN (-1, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Tabel Audit Log Aktivitas
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Tabel Pengaturan Sistem
CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Tabel Permintaan Pemulihan Akun & Reset Kata Sandi
CREATE TABLE IF NOT EXISTS public.account_recovery_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type TEXT NOT NULL CHECK (request_type IN ('password_reset', 'account_lookup')),
  requested_email TEXT,
  requested_full_name TEXT,
  institution_id TEXT REFERENCES public.institutions(id),
  note TEXT NOT NULL DEFAULT '',
  matched_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  code_hash TEXT,
  code_expires_at TIMESTAMPTZ,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
  resolved_by TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- FUNGSI HELPER & PENCARIAN VEKTOR (PGVECTOR + RBAC)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_user_profile()
RETURNS TABLE (role TEXT, institution_id TEXT, is_active BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT p.role, p.institution_id, p.is_active
  FROM public.profiles p
  WHERE p.id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.match_document_chunks(
  query_embedding VECTOR(768),
  match_count INT DEFAULT 8,
  filter_institution_id TEXT DEFAULT NULL,
  filter_category TEXT DEFAULT NULL,
  filter_status TEXT DEFAULT 'Disahkan',
  caller_role TEXT DEFAULT 'Karyawan',
  caller_institution_id TEXT DEFAULT 'yayasan'
)
RETURNS TABLE (
  chunk_id UUID,
  document_id UUID,
  document_title TEXT,
  document_number TEXT,
  institution_id TEXT,
  category TEXT,
  status TEXT,
  access_level TEXT,
  version TEXT,
  approved_at DATE,
  effective_at DATE,
  article_or_section TEXT,
  page_number INTEGER,
  content TEXT,
  similarity FLOAT
)
LANGUAGE sql STABLE
AS $$
  SELECT
    c.id AS chunk_id,
    d.id AS document_id,
    d.title AS document_title,
    d.document_number,
    d.institution_id,
    d.category,
    d.status,
    d.access_level,
    d.version,
    d.approved_at,
    d.effective_at,
    c.article_or_section,
    c.page_number,
    c.content,
    1 - (c.embedding <=> query_embedding) AS similarity
  FROM public.document_chunks c
  JOIN public.documents d ON d.id = c.document_id
  WHERE c.embedding IS NOT NULL
    AND (filter_institution_id IS NULL OR d.institution_id = filter_institution_id)
    AND (filter_category IS NULL OR d.category = filter_category)
    AND (filter_status IS NULL OR d.status = filter_status)
    AND (
      -- Aturan RBAC tingkat dokumen
      caller_role IN ('Ketua Yayasan', 'Pengurus Yayasan', 'Koordinator SPMI', 'Administrator')
      OR (
        d.access_level = 'Publik'
        AND (d.institution_id = 'yayasan' OR d.institution_id = caller_institution_id)
      )
      OR (
        d.access_level = 'Internal'
        AND caller_role IN ('Kepala Sekolah', 'Pengelola Islamic Center', 'Guru', 'Karyawan')
        AND (d.institution_id = 'yayasan' OR d.institution_id = caller_institution_id)
      )
      OR (
        d.access_level = 'Rahasia'
        AND caller_role IN ('Kepala Sekolah', 'Pengelola Islamic Center')
        AND d.institution_id = caller_institution_id
      )
    )
  ORDER BY c.embedding <=> query_embedding
  LIMIT match_count;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================

ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.query_analytics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_recovery_requests ENABLE ROW LEVEL SECURITY;

-- Institutions: seluruh pengguna terautentikasi dapat membaca; Admin/Ketua mengelola
CREATE POLICY "institutions_read_authenticated" ON public.institutions
  FOR SELECT TO authenticated USING (TRUE);

CREATE POLICY "institutions_manage_admin" ON public.institutions
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan') AND p.is_active))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan') AND p.is_active));

-- Profiles: pengguna membaca profil sendiri; Admin/Ketua mengelola semua profil
CREATE POLICY "profiles_read_self_or_admin" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan', 'Pengurus Yayasan') AND p.is_active)
  );

CREATE POLICY "profiles_manage_admin" ON public.profiles
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan') AND p.is_active))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan') AND p.is_active));

-- Documents: akses ketat sesuai role, lembaga, status, dan access_level
CREATE POLICY "documents_select_rbac" ON public.documents
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active AND (
        p.role IN ('Ketua Yayasan', 'Pengurus Yayasan', 'Koordinator SPMI', 'Administrator')
        OR (
          documents.status = 'Disahkan' AND (
            (documents.access_level = 'Publik' AND (documents.institution_id = 'yayasan' OR documents.institution_id = p.institution_id))
            OR (documents.access_level = 'Internal' AND (documents.institution_id = 'yayasan' OR documents.institution_id = p.institution_id))
            OR (documents.access_level = 'Rahasia' AND p.role IN ('Kepala Sekolah', 'Pengelola Islamic Center') AND documents.institution_id = p.institution_id)
          )
        )
      )
    )
  );

CREATE POLICY "documents_write_managers" ON public.documents
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active AND (
        p.role IN ('Administrator', 'Ketua Yayasan', 'Pengurus Yayasan', 'Koordinator SPMI')
        OR (p.role IN ('Kepala Sekolah', 'Pengelola Islamic Center') AND documents.institution_id = p.institution_id)
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.is_active AND (
        p.role IN ('Administrator', 'Ketua Yayasan', 'Pengurus Yayasan', 'Koordinator SPMI')
        OR (p.role IN ('Kepala Sekolah', 'Pengelola Islamic Center') AND documents.institution_id = p.institution_id)
      )
    )
  );

-- Document Chunks & Revisions mewarisi akses dokumen induk
CREATE POLICY "chunks_select_via_document" ON public.document_chunks
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_chunks.document_id));

CREATE POLICY "revisions_select_via_document" ON public.document_revisions
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_revisions.document_id));

-- Chat Sessions & Messages: milik masing-masing pengguna
CREATE POLICY "chat_sessions_owner" ON public.chat_sessions
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "chat_messages_owner" ON public.chat_messages
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.chat_sessions s WHERE s.id = chat_messages.session_id AND s.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.chat_sessions s WHERE s.id = chat_messages.session_id AND s.user_id = auth.uid()));

-- Audit Logs & Analytics: hanya manajemen yayasan/SPMI/admin
CREATE POLICY "audit_logs_read_privileged" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan', 'Pengurus Yayasan', 'Koordinator SPMI') AND p.is_active));

CREATE POLICY "analytics_read_privileged" ON public.query_analytics
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan', 'Pengurus Yayasan', 'Koordinator SPMI', 'Kepala Sekolah', 'Pengelola Islamic Center') AND p.is_active));

CREATE POLICY "settings_admin" ON public.system_settings
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan') AND p.is_active))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan') AND p.is_active));

CREATE POLICY "recovery_requests_admin" ON public.account_recovery_requests
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan') AND p.is_active))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('Administrator', 'Ketua Yayasan') AND p.is_active));

-- Storage Bucket untuk berkas PDF/DOCX/XLSX resmi Al Hasra
INSERT INTO storage.buckets (id, name, public)
VALUES ('alhasra-documents', 'alhasra-documents', FALSE)
ON CONFLICT (id) DO NOTHING;
