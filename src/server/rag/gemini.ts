import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Citation, UserProfile } from '../../shared/types.ts';
import { buildDeterministicEmbedding } from './chunker.ts';

export const MANDATED_NOT_FOUND_RESPONSE =
  'Maaf, informasi tersebut belum ditemukan dalam dokumen resmi yang tersedia di Knowledge Base Yayasan Al Hasra. Silakan menghubungi pejabat atau unit yang berwenang.';

function getGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  return getGeminiApiKey() !== null;
}

/**
 * Menghasilkan vektor embedding 768-dimensi menggunakan `gemini-embedding-2`.
 * Jika API key belum disetel atau terjadi gangguan kuota saat indeks dokumen,
 * otomatis menggunakan fallback deterministic embedding agar pencacahan dokumen tetap berjalan.
 */
export async function generateEmbedding(text: string): Promise<{
  embedding: number[];
  provider: 'gemini-embedding-2' | 'local-fallback';
}> {
  const ai = createGeminiClient();
  if (!ai) {
    return {
      embedding: buildDeterministicEmbedding(text, 768),
      provider: 'local-fallback',
    };
  }

  try {
    const result = await Promise.race([
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: text.slice(0, 8000),
        config: {
          outputDimensionality: 768,
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Embedding timeout')), 4000),
      ),
    ]);
    const values = result.embeddings?.[0]?.values;
    if (Array.isArray(values) && values.length > 0) {
      return {
        embedding: values,
        provider: 'gemini-embedding-2',
      };
    }
  } catch (error) {
    console.warn('Gemini embedding fallback activated:', error instanceof Error ? error.message : error);
  }

  return {
    embedding: buildDeterministicEmbedding(text, 768),
    provider: 'local-fallback',
  };
}

export interface RetrievedChunkContext {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  documentNumber: string;
  institutionId: string;
  institutionName: string;
  category: string;
  status: string;
  version: string;
  accessLevel: 'Publik' | 'Internal' | 'Rahasia';
  approvedAt: string | null;
  effectiveAt: string | null;
  articleOrSection: string;
  pageNumber: number;
  content: string;
  similarity: number;
}

export interface RagGenerationResult {
  found: boolean;
  answer: string;
  citedChunkIds: string[];
  conflictDetected: boolean;
  conflictSummary: string | null;
  distinctionNote: string | null;
}

/**
 * Menghasilkan jawaban RAG menggunakan `gemini-4-hydrogen` dengan penegakan ketat
 * 10 Aturan Wajib AI Yayasan Al Hasra dan output JSON terstruktur.
 */
export async function generateGroundedPolicyAnswer(params: {
  question: string;
  user: Pick<UserProfile, 'fullName' | 'role' | 'institutionId'>;
  institutionName: string;
  contexts: RetrievedChunkContext[];
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  preliminaryConflictNote: string | null;
}): Promise<RagGenerationResult> {
  const { question, user, institutionName, contexts, history, preliminaryConflictNote } = params;

  if (contexts.length === 0) {
    return {
      found: false,
      answer: MANDATED_NOT_FOUND_RESPONSE,
      citedChunkIds: [],
      conflictDetected: false,
      conflictSummary: null,
      distinctionNote: null,
    };
  }

  const ai = createGeminiClient();
  if (!ai) {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi pada Secrets server. Silakan atur GEMINI_API_KEY di panel Settings > Secrets.',
    );
  }

  const contextBlock = contexts
    .map(
      (c, idx) =>
        `[SUMBER_${idx + 1}]
chunkId: ${c.chunkId}
Dokumen: ${c.documentTitle}
Nomor Dokumen/SK: ${c.documentNumber}
Lembaga: ${c.institutionName} (${c.institutionId})
Kategori: ${c.category}
Status: ${c.status} | Versi: ${c.version} | Pengesahan: ${c.approvedAt ?? '-'} | Berlaku: ${c.effectiveAt ?? '-'}
Pasal/Bagian: ${c.articleOrSection} | Halaman: ${c.pageNumber}
Isi Potongan:
${c.content}`,
    )
    .join('\n\n---\n\n');

  const recentHistory = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Pengguna' : 'Asisten'}: ${m.content}`)
    .join('\n');

  const systemInstruction = `Anda adalah AL HASRA AI KNOWLEDGE ASSISTANT, asisten resmi kebijakan dan tata kelola Yayasan Al Hasra (Pusat Kebijakan) beserta 4 unit di bawahnya: SMP Al Hasra, SMA Al Hasra, SMK Al Hasra, dan Islamic Center Al Hasra.

ATURAN WAJIB (TIDAK BOLEH DILANGGAR):
1. Gunakan HANYA dokumen resmi pada bagian KONTEKS DOKUMEN di bawah sebagai sumber kebenaran.
2. DILARANG mengarang kebijakan, angka, pasal, syarat, atau prosedur yang tidak tertulis secara eksplisit di KONTEKS DOKUMEN.
3. Setiap pernyataan kebijakan wajib merujuk chunkId sumber yang relevan pada field citedChunkIds.
4. Bedakan secara jelas mana yang merupakan Kebijakan Yayasan (berlaku lintas unit) dan mana yang merupakan Kebijakan/SOP Lembaga tertentu (SMP, SMA, SMK, atau Islamic Center) pada field distinctionNote dan dalam jawaban.
5. Utamakan dokumen versi terbaru yang berstatus "Disahkan".
6. Jika bukti dalam KONTEKS DOKUMEN tidak cukup atau pertanyaan berada di luar cakupan dokumen resmi yang diberikan, set found = false dan gunakan TEPAT kalimat berikut pada answer:
"${MANDATED_NOT_FOUND_RESPONSE}"
7. Jika terdapat perbedaan atau ketidakselarasan aturan antar dokumen (misalnya antara peraturan Yayasan dan SOP Lembaga, atau antara versi lama dan baru), set conflictDetected = true dan jelaskan perbedaannya secara objektif pada conflictSummary serta soroti aturan yang paling mutakhir/berlaku.
8. Pengguna saat ini adalah ${user.fullName} dengan jabatan "${user.role}" pada unit "${institutionName}". Seluruh konteks di bawah sudah disaring sesuai hak aksesnya—jangan berspekulasi tentang dokumen di luar konteks.
9. Jawab dalam Bahasa Indonesia yang ringkas, sistematis (gunakan poin bernomor bila perlu), jelas, dan profesional.`;

  const userPrompt = `${recentHistory ? `RIWAYAT PERCAKAPAN TERKINI:\n${recentHistory}\n\n` : ''}PERTANYAAN PENGGUNA:\n${question}

${preliminaryConflictNote ? `CATATAN DETEKSI AWAL SISTEM:\n${preliminaryConflictNote}\n\n` : ''}KONTEKS DOKUMEN RESMI (SUDAH DISARING HAK AKSES):\n${contextBlock}`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: userPrompt,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            found: {
              type: Type.BOOLEAN,
              description: 'True jika jawaban didukung bukti eksplisit dalam konteks dokumen; False jika tidak ditemukan.',
            },
            answer: {
              type: Type.STRING,
              description:
                'Jawaban resmi Bahasa Indonesia yang ringkas, sistematis, dan profesional. Jika found=false, wajib menggunakan kalimat penolakan resmi.',
            },
            citedChunkIds: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Daftar chunkId dari KONTEKS DOKUMEN yang benar-benar dijadikan dasar jawaban.',
            },
            conflictDetected: {
              type: Type.BOOLEAN,
              description: 'True jika ditemukan konflik atau perbedaan ketentuan antarperaturan/lembaga/versi.',
            },
            conflictSummary: {
              type: Type.STRING,
              description: 'Penjelasan ringkas konflik peraturan jika conflictDetected=true, atau string kosong.',
            },
            distinctionNote: {
              type: Type.STRING,
              description: 'Catatan pemisahan antara Kebijakan Yayasan Al Hasra dan kebijakan unit/lembaga terkait.',
            },
          },
          required: ['found', 'answer', 'citedChunkIds', 'conflictDetected', 'conflictSummary', 'distinctionNote'],
        },
      },
    });

    const rawJson = (response.text ?? '').trim();
    if (!rawJson) {
      throw new Error('Respons model Gemini kosong.');
    }
    const parsed = JSON.parse(rawJson) as {
      found: boolean;
      answer: string;
      citedChunkIds: string[];
      conflictDetected: boolean;
      conflictSummary: string;
      distinctionNote: string;
    };

    if (!parsed.found) {
      return {
        found: false,
        answer: MANDATED_NOT_FOUND_RESPONSE,
        citedChunkIds: [],
        conflictDetected: false,
        conflictSummary: null,
        distinctionNote: null,
      };
    }

    return {
      found: true,
      answer: parsed.answer?.trim() || MANDATED_NOT_FOUND_RESPONSE,
      citedChunkIds: Array.isArray(parsed.citedChunkIds) ? parsed.citedChunkIds : [],
      conflictDetected: Boolean(parsed.conflictDetected),
      conflictSummary: parsed.conflictSummary?.trim() ? parsed.conflictSummary.trim() : null,
      distinctionNote: parsed.distinctionNote?.trim() ? parsed.distinctionNote.trim() : null,
    };
  } catch (error) {
    console.error('Gemini generateGroundedPolicyAnswer failed:', error);
    const msg = error instanceof Error ? error.message : 'Gagal menghubungi layanan Gemini AI.';
    throw new Error(`Layanan AI gagal memproses jawaban: ${msg}`);
  }
}

export function mapContextsToCitations(
  contexts: RetrievedChunkContext[],
  citedChunkIds: string[],
): Citation[] {
  const chosen =
    citedChunkIds.length > 0
      ? contexts.filter((c) => citedChunkIds.includes(c.chunkId))
      : contexts.slice(0, 3);

  const unique = chosen.length > 0 ? chosen : contexts.slice(0, 2);

  return unique.map((c) => ({
    documentId: c.documentId,
    documentTitle: c.documentTitle,
    documentNumber: c.documentNumber,
    institutionId: c.institutionId,
    institutionName: c.institutionName,
    category: c.category,
    status: c.status,
    version: c.version,
    accessLevel: c.accessLevel,
    articleOrSection: c.articleOrSection,
    pageNumber: c.pageNumber,
    excerpt: c.content.slice(0, 320),
    similarity: Number(c.similarity.toFixed(3)),
  }));
}
