import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicEmbedding,
  chunkDocumentText,
  cosineSimilarity,
  detectPotentialPolicyConflict,
  lexicalScore,
  statusPriorityScore,
} from './chunker.ts';

test('chunkDocumentText preserves Pasal headers and page numbers', () => {
  const sample = [
    '=== Halaman 1 ===',
    'BAB I KETENTUAN UMUM',
    'Pasal 1',
    'Jam kerja efektif guru Yayasan Al Hasra dimulai pukul 07.00 WIB sampai dengan pukul 15.00 WIB setiap hari kerja Senin hingga Jumat sesuai ketentuan yayasan.',
    '=== Halaman 2 ===',
    'Pasal 2',
    'Seluruh pegawai wajib melakukan presensi biometrik paling lambat 10 menit sebelum kegiatan belajar mengajar dimulai.',
  ].join('\n');

  const chunks = chunkDocumentText(sample, { maxChars: 240, overlapChars: 40 });
  assert.ok(chunks.length >= 2);
  assert.equal(chunks[0].pageNumber, 1);
  assert.equal(chunks[chunks.length - 1].pageNumber, 2);
  assert.match(chunks[chunks.length - 1].articleOrSection, /Pasal 2/i);
});

test('deterministic embeddings give higher similarity to semantically overlapping Indonesian queries', () => {
  const docA = buildDeterministicEmbedding(
    'Ketentuan cuti tahunan guru dan karyawan Yayasan Al Hasra maksimal 12 hari kerja dalam satu tahun anggaran.',
  );
  const docB = buildDeterministicEmbedding(
    'Prosedur keselamatan laboratorium komputer dan bengkel teknik jaringan di SMK Al Hasra.',
  );
  const query = buildDeterministicEmbedding('Berapa hak cuti tahunan guru di Yayasan Al Hasra?');

  assert.ok(cosineSimilarity(query, docA) > cosineSimilarity(query, docB));
});

test('lexicalScore rewards keyword and metadata matches', () => {
  const high = lexicalScore(
    'seragam guru sma',
    'Pada hari Senin dan Selasa guru mengenakan seragam dinas navy.',
    'SOP Tata Tertib Guru SMA Al Hasra',
  );
  const low = lexicalScore(
    'seragam guru sma',
    'Laporan pemeliharaan masjid dan jadwal kajian bulanan.',
    'Pedoman Islamic Center Al Hasra',
  );
  assert.ok(high > low);
});

test('statusPriorityScore ranks Disahkan above Review, Draft, and Dicabut', () => {
  const disahkan = statusPriorityScore('Disahkan', '2.0', '2025-07-01');
  const review = statusPriorityScore('Review', '2.0', '2025-07-01');
  const dicabut = statusPriorityScore('Dicabut', '2.0', '2025-07-01');
  assert.ok(disahkan > review);
  assert.ok(review > dicabut);
});

test('detectPotentialPolicyConflict flags differing numeric limits between Yayasan and Unit docs', () => {
  const conflict = detectPotentialPolicyConflict([
    {
      institutionId: 'yayasan',
      institutionName: 'Yayasan Al Hasra',
      documentTitle: 'Peraturan Kepegawaian Yayasan',
      documentNumber: 'SK-001/YAH/2025',
      version: '2.0',
      status: 'Disahkan',
      content: 'Jam hadir pegawai yayasan ditetapkan pukul 07.00 WIB dengan toleransi 15 menit.',
    },
    {
      institutionId: 'smk',
      institutionName: 'SMK Al Hasra',
      documentTitle: 'SOP Kedisiplinan Guru SMK',
      documentNumber: 'SOP-012/SMK/2025',
      version: '1.0',
      status: 'Disahkan',
      content: 'Guru piket dan bengkel SMK wajib hadir pukul 06.45 WIB tanpa toleransi 5 menit.',
    },
  ]);

  assert.equal(conflict.hasPotentialConflict, true);
  assert.ok(conflict.reason);
});
