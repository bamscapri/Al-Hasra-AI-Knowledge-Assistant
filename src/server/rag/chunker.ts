import type { DocumentStatus } from '../../shared/types.ts';

export interface ParsedChunk {
  chunkIndex: number;
  articleOrSection: string;
  pageNumber: number;
  content: string;
}

const SECTION_HEADER_REGEX =
  /^(?:BAB\s+[IVXLCDM\d]+[^\n]*|Pasal\s+\d+[^\n]*|BAGIAN\s+[A-Z\d]+[^\n]*|[A-Z]\.\s+[^\n]{3,80}|\d+\.\s+[A-Z][^\n]{3,80}|=== Halaman \d+ ===)/i;

/**
 * Memecah teks dokumen resmi (SK, SOP, Pedoman) menjadi potongan terstruktur
 * sambil mempertahankan informasi Bab/Pasal dan estimasi nomor halaman.
 */
export function chunkDocumentText(
  rawText: string,
  options: { maxChars?: number; overlapChars?: number } = {},
): ParsedChunk[] {
  const maxChars = options.maxChars ?? 950;
  const overlapChars = options.overlapChars ?? 140;

  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized.split('\n');
  let currentSection = 'Ketentuan Umum';
  let currentPage = 1;
  let buffer = '';
  let bufferSection = currentSection;
  let bufferPage = currentPage;
  const rawChunks: Array<{ section: string; page: number; text: string }> = [];

  const flushBuffer = () => {
    const cleaned = buffer.trim();
    if (cleaned.length >= 20) {
      rawChunks.push({
        section: bufferSection,
        page: bufferPage,
        text: cleaned,
      });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      if (buffer.length > 0 && !buffer.endsWith('\n')) {
        buffer += '\n';
      }
      continue;
    }

    const pageMatch = line.match(/^===\s*Halaman\s+(\d+)\s*===$/i);
    if (pageMatch) {
      currentPage = Number.parseInt(pageMatch[1], 10) || currentPage;
      continue;
    }

    if (SECTION_HEADER_REGEX.test(line)) {
      if (buffer.trim().length > 160) {
        flushBuffer();
        const tail = buffer.trim().slice(-overlapChars);
        buffer = tail ? `${tail}\n` : '';
      }
      currentSection = line.slice(0, 90);
      bufferSection = currentSection;
      bufferPage = currentPage;
    }

    if (buffer.length + line.length + 1 > maxChars && buffer.trim().length > 0) {
      flushBuffer();
      const tail = buffer.trim().slice(-overlapChars);
      buffer = tail ? `${tail}\n${line}\n` : `${line}\n`;
      bufferSection = currentSection;
      bufferPage = currentPage;
    } else {
      if (buffer.length === 0) {
        bufferSection = currentSection;
        bufferPage = currentPage;
      }
      buffer += `${line}\n`;
    }

    // Estimasi perpindahan halaman setiap ~2400 karakter apabila tidak ada penanda halaman eksplisit
    if (!rawText.includes('=== Halaman') && i > 0) {
      const approxPage = Math.max(1, Math.floor((i * 45) / 1800) + 1);
      currentPage = approxPage;
    }
  }

  flushBuffer();

  return rawChunks.map((chunk, index) => ({
    chunkIndex: index,
    articleOrSection: chunk.section,
    pageNumber: chunk.page,
    content: chunk.text,
  }));
}

/**
 * Menghitung cosine similarity antara dua vektor embedding.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

const INDONESIAN_STOPWORDS = new Set([
  'yang',
  'dan',
  'di',
  'ke',
  'dari',
  'untuk',
  'pada',
  'dengan',
  'adalah',
  'apa',
  'bagaimana',
  'berapa',
  'kapan',
  'siapa',
  'apakah',
  'dalam',
  'atas',
  'oleh',
  'atau',
  'itu',
  'ini',
  'saja',
  'tentang',
  'mengenai',
  'ketentuan',
  'aturan',
  'peraturan',
  'sesuai',
  'bagi',
  'jika',
  'bila',
  'agar',
  'serta',
  'atau',
]);

export function tokenizeIndonesian(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !INDONESIAN_STOPWORDS.has(w));
}

/**
 * Skor leksikal (keyword overlap + phrase boost) untuk hybrid search bersama embedding vector.
 */
export function lexicalScore(query: string, targetText: string, metadataText = ''): number {
  const queryTokens = tokenizeIndonesian(query);
  if (queryTokens.length === 0) return 0;

  const haystack = `${metadataText} ${targetText}`.toLowerCase();
  let matched = 0;
  let weightedHits = 0;

  for (const token of queryTokens) {
    if (haystack.includes(token)) {
      matched++;
      // Berikan bobot tambahan apabila kecocokan berada pada judul/nomor/lembaga
      weightedHits += metadataText.toLowerCase().includes(token) ? 1.4 : 1.0;
    }
  }

  const coverage = matched / queryTokens.length;
  const density = Math.min(1, weightedHits / (queryTokens.length * 1.2));
  return 0.65 * coverage + 0.35 * density;
}

/**
 * Bobot prioritas versi & status dokumen (Aturan AI #5: utamakan versi terbaru yang telah disahkan).
 */
export function statusPriorityScore(status: DocumentStatus, version: string, approvedAt: string | null): number {
  const statusWeight: Record<DocumentStatus, number> = {
    Disahkan: 1.0,
    Direvisi: 0.72,
    Review: 0.55,
    Draft: 0.35,
    Dicabut: 0.1,
  };
  const versionNum = Number.parseFloat(version) || 1.0;
  const yearScore = approvedAt ? Math.min(0.1, (new Date(approvedAt).getFullYear() - 2020) * 0.015) : 0;
  return statusWeight[status] + Math.min(0.15, versionNum * 0.02) + Math.max(0, yearScore);
}

/**
 * Membuat vektor embedding deterministik 768-dimensi berbasis feature hashing n-gram
 * sebagai fallback apabila API embedding eksternal sedang tidak tersedia.
 */
export function buildDeterministicEmbedding(text: string, dim = 768): number[] {
  const vec = new Array<number>(dim).fill(0);
  const tokens = tokenizeIndonesian(text);
  if (tokens.length === 0) return vec;

  const addFeature = (feature: string, weight: number) => {
    let hash = 2166136261;
    for (let i = 0; i < feature.length; i++) {
      hash ^= feature.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dim;
    const sign = (hash & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    addFeature(tok, 1.0);
    // Character trigrams untuk menangkap kemiripan morfologi Bahasa Indonesia
    for (let c = 0; c <= tok.length - 3; c++) {
      addFeature(`tri:${tok.slice(c, c + 3)}`, 0.35);
    }
    if (i + 1 < tokens.length) {
      addFeature(`bi:${tok}_${tokens[i + 1]}`, 0.7);
    }
  }

  let norm = 0;
  for (let i = 0; i < dim; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < dim; i++) vec[i] /= norm;
  }
  return vec;
}

export interface ConflictCandidate {
  institutionId: string;
  institutionName: string;
  documentTitle: string;
  documentNumber: string;
  version: string;
  status: DocumentStatus;
  content: string;
}

/**
 * Mendeteksi indikasi perbedaan/konflik antara dokumen Yayasan vs Lembaga atau antar dokumen.
 */
export function detectPotentialPolicyConflict(candidates: ConflictCandidate[]): {
  hasPotentialConflict: boolean;
  reason: string | null;
} {
  if (candidates.length < 2) {
    return { hasPotentialConflict: false, reason: null };
  }

  const distinctDocs = new Map<string, ConflictCandidate>();
  for (const c of candidates) {
    if (!distinctDocs.has(c.documentNumber)) {
      distinctDocs.set(c.documentNumber, c);
    }
  }
  const docs = Array.from(distinctDocs.values());
  if (docs.length < 2) return { hasPotentialConflict: false, reason: null };

  const hasYayasan = docs.some((d) => d.institutionId === 'yayasan');
  const unitDocs = docs.filter((d) => d.institutionId !== 'yayasan');
  const hasRevokedOrRevised = docs.some((d) => d.status === 'Dicabut' || d.status === 'Direvisi');

  if (hasRevokedOrRevised) {
    return {
      hasPotentialConflict: true,
      reason: 'Terdapat dokumen versi terdahulu atau berstatus Direvisi/Dicabut yang berkaitan dengan topik ini.',
    };
  }

  if (hasYayasan && unitDocs.length > 0) {
    // Cek perbedaan angka/jam/persentase/batas antara dokumen yayasan dan unit
    const extractNumbers = (txt: string) =>
      Array.from(txt.matchAll(/\b\d{1,2}[:.]\d{2}\b|\b\d+\s*(?:hari|jam|menit|persen|%|bulan|tahun)\b/gi)).map((m) =>
        m[0].toLowerCase(),
      );
    const yayasanNums = new Set(
      docs.filter((d) => d.institutionId === 'yayasan').flatMap((d) => extractNumbers(d.content)),
    );
    const unitNums = unitDocs.flatMap((d) => extractNumbers(d.content));
    const differing = unitNums.some((n) => yayasanNums.size > 0 && !yayasanNums.has(n));
    if (differing) {
      return {
        hasPotentialConflict: true,
        reason: `Terdeteksi perbedaan parameter teknis antara kebijakan pusat Yayasan Al Hasra dan aturan operasional ${unitDocs[0].institutionName}.`,
      };
    }
  }

  return { hasPotentialConflict: false, reason: null };
}
