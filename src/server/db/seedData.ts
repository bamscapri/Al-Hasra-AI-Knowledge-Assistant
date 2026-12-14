import type { AccessLevel, DocumentCategory, DocumentStatus, Institution } from '../../shared/types.ts';

export const SEED_INSTITUTIONS: Institution[] = [
  {
    id: 'yayasan',
    code: 'YAH-PUSAT',
    name: 'Yayasan Al Hasra',
    type: 'Pusat Kebijakan',
    headName: 'H. Ahmad Fauzan, M.Pd.',
    headTitle: 'Ketua Yayasan Al Hasra',
    description:
      'Pusat tata kelola, penetapan kebijakan strategis, regulasi kepegawaian, sistem penjaminan mutu internal (SPMI), dan supervisi keuangan seluruh unit di bawah naungan Yayasan Al Hasra.',
    address: 'Jl. Raya Ciputat–Parung Km. 24, Bojongsari, Kota Depok, Jawa Barat',
    isActive: true,
  },
  {
    id: 'smp',
    code: 'UNIT-SMP',
    name: 'SMP Al Hasra',
    type: 'Unit Pendidikan',
    headName: 'Dra. Siti Rahmawati, M.M.',
    headTitle: 'Kepala SMP Al Hasra',
    description:
      'Unit pendidikan menengah pertama terakreditasi A dengan kurikulum nasional terpadu pembinaan karakter Islami dan literasi digital.',
    address: 'Kompleks Pendidikan Al Hasra Gedung B, Bojongsari, Depok',
    isActive: true,
  },
  {
    id: 'sma',
    code: 'UNIT-SMA',
    name: 'SMA Al Hasra',
    type: 'Unit Pendidikan',
    headName: 'Drs. Hendra Kusuma, M.Pd.',
    headTitle: 'Kepala SMA Al Hasra',
    description:
      'Unit pendidikan menengah atas berfokus pada keunggulan akademik, riset siswa, pembinaan olimpiade, dan kesiapan perguruan tinggi negeri.',
    address: 'Kompleks Pendidikan Al Hasra Gedung C, Bojongsari, Depok',
    isActive: true,
  },
  {
    id: 'smk',
    code: 'UNIT-SMK',
    name: 'SMK Al Hasra',
    type: 'Unit Pendidikan',
    headName: 'Ir. Budi Santoso, M.T.',
    headTitle: 'Kepala SMK Al Hasra',
    description:
      'Unit pendidikan kejuruan bidang Teknik Komputer & Jaringan, Akuntansi Keuangan Lembaga, serta Bisnis Digital berbasis Teaching Factory.',
    address: 'Kompleks Pendidikan Al Hasra Gedung D, Bojongsari, Depok',
    isActive: true,
  },
  {
    id: 'islamic-center',
    code: 'UNIT-IC',
    name: 'Islamic Center Al Hasra',
    type: 'Unit Keagamaan',
    headName: 'Ust. Muhammad Ridwan, Lc., M.Ag.',
    headTitle: 'Pengelola Islamic Center Al Hasra',
    description:
      'Pusat dakwah, tahfidz Al-Qur’an, pembinaan keislaman guru dan siswa, pengelolaan masjid yayasan, serta program sosial keumatan.',
    address: 'Kompleks Masjid & Islamic Center Al Hasra, Bojongsari, Depok',
    isActive: true,
  },
];

export interface SeedDocumentInput {
  id: string;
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
  uploadedBy: string;
}

export const SEED_DOCUMENTS: SeedDocumentInput[] = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    title: 'Peraturan Pokok Kepegawaian dan Disiplin Kerja Yayasan Al Hasra',
    documentNumber: 'SK-014/YAH-KEP/I/2025',
    institutionId: 'yayasan',
    category: 'Peraturan Kepegawaian',
    status: 'Disahkan',
    accessLevel: 'Publik',
    version: '2.1',
    approvedAt: '2025-01-15',
    effectiveAt: '2025-02-01',
    expiresAt: '2028-01-31',
    summary:
      'Mengatur jam kerja umum pegawai dan guru yayasan, cuti tahunan, cuti melahirkan, keterlambatan, serta kode etik berpakaian di lingkungan Yayasan Al Hasra.',
    uploadedBy: 'Ketua Yayasan Al Hasra',
    rawText: `=== Halaman 1 ===
SURAT KEPUTUSAN KETUA YAYASAN AL HASRA
Nomor: SK-014/YAH-KEP/I/2025
Tentang: Peraturan Pokok Kepegawaian dan Disiplin Kerja Yayasan Al Hasra (Versi 2.1)

BAB I KETENTUAN JAM KERJA DAN PRESENSI
Pasal 1
1. Hari kerja resmi bagi seluruh guru dan karyawan di lingkungan Yayasan Al Hasra adalah Senin sampai dengan Jumat.
2. Jam kerja standar Yayasan ditetapkan mulai pukul 07.00 WIB sampai dengan pukul 15.30 WIB dengan waktu istirahat pukul 12.00–13.00 WIB.
3. Toleransi keterlambatan umum Yayasan adalah 15 menit (maksimal pukul 07.15 WIB), kecuali unit pendidikan menetapkan jadwal piket lebih awal melalui SOP unit yang disahkan.

Pasal 2
1. Presensi kehadiran wajib dilakukan dua kali sehari melalui mesin biometrik unit masing-masing pada saat kedatangan dan kepulangan.
2. Keterlambatan lebih dari 3 kali dalam satu bulan tanpa surat tugas resmi dikenakan pembinaan tertulis oleh atasan langsung.

=== Halaman 2 ===
BAB II HAK CUTI DAN IZIN PEGAWAI
Pasal 3
1. Pegawai tetap yayasan yang telah bekerja sekurang-kurangnya 12 bulan berturut-turut berhak atas cuti tahunan selama 12 hari kerja dalam satu tahun takwim.
2. Pengajuan cuti tahunan wajib diajukan paling lambat 7 hari kerja sebelum pelaksanaan melalui formulir resmi yang disetujui Kepala Unit dan ditembuskan ke Bagian SDM Yayasan.
3. Bagi guru, pengambilan cuti tahunan diprioritaskan pada masa jeda antarsemester agar tidak mengganggu kalender akademik.

Pasal 4
1. Pegawai wanita berhak atas cuti melahirkan selama 90 hari kalender dengan tetap menerima gaji pokok dan tunjangan tetap.
2. Pegawai yang melangsungkan pernikahan diberikan izin khusus selama 3 hari kerja.
3. Izin duka cita keluarga inti diberikan selama 3 hari kerja tanpa memotong kuota cuti tahunan.

=== Halaman 3 ===
BAB III KODE ETIK DAN SERAGAM DINAS
Pasal 5
1. Seluruh pegawai wajib mengenakan pakaian dinas yang sopan, rapi, dan menutup aurat sesuai ketentuan syariat dan budaya Yayasan Al Hasra.
2. Standar seragam umum Yayasan: Senin–Selasa seragam dinas biru dongker (navy), Rabu kemeja putih rapi, Kamis batik Al Hasra, dan Jumat busana muslim/muslimah rapi.
3. Unit pendidikan dapat mengatur teknis pakaian olahraga atau jas laboratorium melalui SOP operasional unit.`,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    title: 'SOP Penerimaan Peserta Didik Baru (PPDB) Terpadu Unit Pendidikan Al Hasra',
    documentNumber: 'SOP-003/YAH-PPDB/XI/2025',
    institutionId: 'yayasan',
    category: 'SOP Operasional',
    status: 'Disahkan',
    accessLevel: 'Publik',
    version: '3.0',
    approvedAt: '2025-11-10',
    effectiveAt: '2025-11-15',
    expiresAt: '2027-11-15',
    summary:
      'Prosedur operasional standar PPDB untuk SMP, SMA, dan SMK Al Hasra mencakup jalur prestasi, reguler, tes pemetaan, dan daftar ulang.',
    uploadedBy: 'Koordinator SPMI',
    rawText: `=== Halaman 1 ===
STANDAR OPERASIONAL PROSEDUR (SOP)
Nomor: SOP-003/YAH-PPDB/XI/2025
Judul: Penerimaan Peserta Didik Baru (PPDB) Terpadu SMP, SMA, dan SMK Al Hasra

BAB I JALUR DAN PERSYARATAN PENDAFTARAN
Pasal 1
1. Pendaftaran PPDB dibuka dalam 3 gelombang: Gelombang Prestasi (November–Desember), Gelombang Reguler I (Januari–Maret), dan Gelombang Reguler II (April–Juni).
2. Calon peserta didik wajib mengisi formulir daring, mengunggah akta kelahiran, Kartu Keluarga, pas foto terbaru, dan rapor 2 semester terakhir.
3. Jalur Prestasi Akademik/Tahfidz memperoleh potongan uang pangkal sebesar 25% hingga 50% sesuai hasil verifikasi Panitia PPDB Yayasan.

=== Halaman 2 ===
BAB II SELEKSI DAN DAFTAR ULANG
Pasal 2
1. Seleksi terdiri dari tes potensi akademik, wawancara orang tua, serta tes kemampuan membaca Al-Qur’an yang difasilitasi oleh tim Islamic Center Al Hasra.
2. Pengumuman kelulusan diterbitkan maksimal 5 hari kerja setelah tes seleksi.
3. Calon siswa yang dinyatakan lulus wajib melakukan daftar ulang maksimal 7 hari kerja setelah pengumuman dengan melunasi biaya administrasi tahap pertama.`,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    title: 'Pedoman Tata Tertib Akademik dan Kesiswaan SMA Al Hasra',
    documentNumber: 'PED-008/SMA-AH/VII/2025',
    institutionId: 'sma',
    category: 'Pedoman Akademik',
    status: 'Disahkan',
    accessLevel: 'Internal',
    version: '2.0',
    approvedAt: '2025-07-02',
    effectiveAt: '2025-07-14',
    expiresAt: '2027-07-14',
    summary:
      'Mengatur kehadiran siswa SMA, bobot penilaian kurikulum, remedial, syarat kenaikan kelas, dan aturan penggunaan gawai di lingkungan SMA Al Hasra.',
    uploadedBy: 'Kepala SMA Al Hasra',
    rawText: `=== Halaman 1 ===
PEDOMAN AKADEMIK DAN KESISWAAN SMA AL HASRA
Nomor: PED-008/SMA-AH/VII/2025

BAB I KEHADIRAN DAN KEGIATAN BELAJAR MENGAJAR
Pasal 1
1. Kegiatan pembelajaran di SMA Al Hasra dimulai pukul 06.50 WIB dengan tadarus pagi dan pembiasaan shalat Dhuha sebelum jam pelajaran pertama pukul 07.15 WIB.
2. Syarat minimal kehadiran peserta didik untuk mengikuti Asesmen Sumatif Akhir Semester (ASAS) adalah 85% dari total hari efektif belajar.
3. Siswa yang izin sakit lebih dari 2 hari berturut-turut wajib melampirkan surat keterangan dokter.

=== Halaman 2 ===
BAB II PENILAIAN DAN PENGGUNAAN GAWAI
Pasal 2
1. Penilaian hasil belajar terdiri atas asesmen formatif (bobot 40%), asesmen sumatif lingkup materi (bobot 30%), dan asesmen sumatif akhir semester (bobot 30%).
2. Siswa yang belum mencapai Kriteria Ketercapaian Tujuan Pembelajaran (KKTP) wajib mengikuti program remedial maksimal 2 kali sebelum rapor diterbitkan.
3. Penggunaan telepon genggam (smartphone) selama jam pelajaran di kelas dilarang kecuali atas instruksi tertulis guru mata pelajaran untuk keperluan pembelajaran digital.`,
  },
  {
    id: '11111111-1111-4111-8111-111111111104',
    title: 'SOP Keselamatan Laboratorium, Bengkel K3, dan Jadwal Piket SMK Al Hasra',
    documentNumber: 'SOP-012/SMK-AH/VIII/2025',
    institutionId: 'smk',
    category: 'SOP Operasional',
    status: 'Disahkan',
    accessLevel: 'Internal',
    version: '1.4',
    approvedAt: '2025-08-05',
    effectiveAt: '2025-08-10',
    expiresAt: '2027-08-10',
    summary:
      'Mengatur standar K3 praktik bengkel TKJ dan laboratorium akuntansi, kewajiban APD, serta jadwal kehadiran guru piket dan instruktur praktik SMK.',
    uploadedBy: 'Kepala SMK Al Hasra',
    rawText: `=== Halaman 1 ===
STANDAR OPERASIONAL PROSEDUR SMK AL HASRA
Nomor: SOP-012/SMK-AH/VIII/2025
Judul: Keselamatan Laboratorium, Bengkel K3, dan Jadwal Piket SMK Al Hasra

BAB I KEDISIPLINAN INSTRUKTUR DAN GURU PIKET
Pasal 1
1. Khusus guru piket dan instruktur laboratorium/bengkel SMK Al Hasra wajib hadir di sekolah paling lambat pukul 06.45 WIB dengan toleransi keterlambatan maksimal 5 menit guna memastikan kesiapan alat praktik.
2. Guru mata pelajaran non-piket tetap mengacu pada ketentuan jam hadir umum Yayasan Al Hasra.

=== Halaman 2 ===
BAB II KESELAMATAN DAN KESEHATAN KERJA (K3) PRAKTIK
Pasal 2
1. Setiap siswa dan instruktur wajib memakai jas laboratorium atau wearpack resmi serta alas kaki tertutup saat berada di ruang praktik bengkel TKJ maupun Teaching Factory.
2. Dilarang membawa makanan, minuman, atau menyalakan peralatan bertegangan tinggi tanpa pendampingan teknisi laboratorium.
3. Setiap insiden kerusakan alat atau kecelakaan kerja ringan wajib dicatat pada Buku Log K3 dan dilaporkan ke Kepala Program Keahlian dalam waktu maksimal 1x24 jam.`,
  },
  {
    id: '11111111-1111-4111-8111-111111111105',
    title: 'Pedoman Pembinaan Karakter Islami dan Program Tahfidz SMP Al Hasra',
    documentNumber: 'PED-005/SMP-AH/VII/2025',
    institutionId: 'smp',
    category: 'Pedoman Akademik',
    status: 'Disahkan',
    accessLevel: 'Publik',
    version: '1.2',
    approvedAt: '2025-07-04',
    effectiveAt: '2025-07-14',
    expiresAt: '2027-07-14',
    summary:
      'Target hafalan juz 30 dan juz 29 untuk siswa SMP Al Hasra, program mabit bulanan, serta pembinaan adab harian.',
    uploadedBy: 'Kepala SMP Al Hasra',
    rawText: `=== Halaman 1 ===
PEDOMAN PEMBINAAN KARAKTER DAN TAHFIDZ SMP AL HASRA
Nomor: PED-005/SMP-AH/VII/2025

BAB I TARGET HAFALAN DAN TALAQQI
Pasal 1
1. Setiap lulusan SMP Al Hasra ditargetkan menyelesaikan hafalan Al-Qur’an minimal 2 Juz (Juz 30 dan Juz 29) dengan standar tajwid yang diuji oleh tim Islamic Center Al Hasra.
2. Sesi talaqqi dan setoran hafalan dilaksanakan setiap hari Selasa hingga Jumat pukul 07.00–07.45 WIB di kelompok halaqah masing-masing.

Pasal 2
1. Kegiatan Malam Bina Iman dan Taqwa (MABIT) dilaksanakan minimal 1 kali setiap semester untuk seluruh siswa kelas VII dan VIII dengan pendampingan wali kelas dan pembina keagamaan.`,
  },
  {
    id: '11111111-1111-4111-8111-111111111106',
    title: 'Pedoman Pengelolaan Masjid, Kajian, dan ZISWAF Islamic Center Al Hasra',
    documentNumber: 'PED-002/IC-AH/III/2025',
    institutionId: 'islamic-center',
    category: 'Regulasi Umum',
    status: 'Disahkan',
    accessLevel: 'Publik',
    version: '1.1',
    approvedAt: '2025-03-10',
    effectiveAt: '2025-03-15',
    expiresAt: '2028-03-15',
    summary:
      'Tata tertib penggunaan masjid yayasan, jadwal kajian keislaman pegawai, peminjaman aula dakwah, serta penyaluran dana ZISWAF.',
    uploadedBy: 'Pengelola Islamic Center Al Hasra',
    rawText: `=== Halaman 1 ===
PEDOMAN OPERASIONAL ISLAMIC CENTER AL HASRA
Nomor: PED-002/IC-AH/III/2025

BAB I PENGGUNAAN MASJID DAN KAJIAN PEKANAN
Pasal 1
1. Masjid Al Hasra terbuka untuk jamaah internal civitas akademika dan masyarakat umum pada waktu shalat fardhu berjamaah.
2. Kajian rutin pembinaan keislaman guru dan karyawan Yayasan Al Hasra dilaksanakan setiap hari Jumat pekan ke-2 dan ke-4 pukul 13.15–14.30 WIB.
3. Peminjaman ruang serbaguna Islamic Center untuk kegiatan unit sekolah atau eksternal wajib mengajukan surat permohonan maksimal 10 hari kerja sebelumnya kepada Pengelola Islamic Center.

BAB II TATA KELOLA ZISWAF
Pasal 2
1. Dana Zakat, Infak, Sedekah, dan Wakaf (ZISWAF) yang dihimpun Unit Pengumpul Zakat Al Hasra diaudit secara berkala setiap triwulan dan dilaporkan kepada Ketua Yayasan.`,
  },
  {
    id: '11111111-1111-4111-8111-111111111107',
    title: 'SK Kebijakan Struktur Remunerasi, Tunjangan Jabatan, dan Dana Taktis Yayasan (RAHASIA)',
    documentNumber: 'SK-099/YAH-KEU/I/2025',
    institutionId: 'yayasan',
    category: 'Kebijakan Keuangan',
    status: 'Disahkan',
    accessLevel: 'Rahasia',
    version: '2.0',
    approvedAt: '2025-01-20',
    effectiveAt: '2025-02-01',
    expiresAt: '2026-12-31',
    summary:
      'Dokumen rahasia pimpinan yayasan mengenai skema tunjangan struktural Ketua Yayasan, Pengurus, Kepala Sekolah, dan alokasi dana cadangan strategis.',
    uploadedBy: 'Ketua Yayasan Al Hasra',
    rawText: `=== Halaman 1 ===
SURAT KEPUTUSAN KHUSUS KETUA YAYASAN AL HASRA (BERSIFAT RAHASIA)
Nomor: SK-099/YAH-KEU/I/2025

BAB I TUNJANGAN STRUKTURAL PIMPINAN YAYASAN
Pasal 1
1. Dokumen ini hanya boleh diakses oleh Ketua Yayasan, Pengurus Yayasan, Koordinator SPMI, dan Administrator Sistem yang berwenang.
2. Tunjangan jabatan struktural pimpinan unit dievaluasi setiap tahun anggaran berdasarkan indeks kinerja SPMI dan pencapaian surplus operasional unit.
3. Dana cadangan strategis Yayasan ditetapkan minimal 15% dari total penerimaan tahunan dan pencairannya wajib memperoleh persetujuan tertulis Ketua Yayasan dan Bendahara Yayasan.`,
  },
  {
    id: '11111111-1111-4111-8111-111111111108',
    title: 'Peraturan Kepegawaian Yayasan Al Hasra Tahun 2022 (DICABUT)',
    documentNumber: 'SK-004/YAH-KEP/I/2022',
    institutionId: 'yayasan',
    category: 'Peraturan Kepegawaian',
    status: 'Dicabut',
    accessLevel: 'Publik',
    version: '1.0',
    approvedAt: '2022-01-10',
    effectiveAt: '2022-01-15',
    expiresAt: '2025-01-31',
    summary:
      'Peraturan kepegawaian lama (6 hari kerja termasuk Sabtu) yang telah resmi dicabut dan digantikan oleh SK-014/YAH-KEP/I/2025.',
    uploadedBy: 'Administrator',
    rawText: `=== Halaman 1 ===
SURAT KEPUTUSAN YAYASAN AL HASRA (STATUS: DICABUT)
Nomor: SK-004/YAH-KEP/I/2022
Pasal 1
Ketentuan lama ini memberlakukan 6 hari kerja (Senin s.d. Sabtu) dengan cuti tahunan 10 hari kerja. Peraturan ini telah DICABUT sejak berlakunya SK-014/YAH-KEP/I/2025.`,
  },
];
