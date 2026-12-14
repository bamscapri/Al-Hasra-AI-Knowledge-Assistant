import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessDocument, canEditDocumentInInstitution } from './rbac.ts';

test('Ketua Yayasan and Administrator can access Rahasia documents across all institutions', () => {
  const ketua = { role: 'Ketua Yayasan' as const, institutionId: 'yayasan', isActive: true };
  assert.equal(
    canAccessDocument(ketua, { institutionId: 'smk', accessLevel: 'Rahasia', status: 'Disahkan' }),
    true,
  );
  assert.equal(
    canAccessDocument(ketua, { institutionId: 'yayasan', accessLevel: 'Rahasia', status: 'Draft' }, { includeNonRatified: true }),
    true,
  );
});

test('Guru cannot access Rahasia documents or Draft/Dicabut documents', () => {
  const guruSma = { role: 'Guru' as const, institutionId: 'sma', isActive: true };
  assert.equal(
    canAccessDocument(guruSma, { institutionId: 'yayasan', accessLevel: 'Publik', status: 'Disahkan' }),
    true,
  );
  assert.equal(
    canAccessDocument(guruSma, { institutionId: 'sma', accessLevel: 'Internal', status: 'Disahkan' }),
    true,
  );
  // Guru SMA tidak boleh mengakses dokumen internal SMP
  assert.equal(
    canAccessDocument(guruSma, { institutionId: 'smp', accessLevel: 'Internal', status: 'Disahkan' }),
    false,
  );
  // Guru SMA tidak boleh mengakses dokumen Rahasia bahkan di SMA sendiri
  assert.equal(
    canAccessDocument(guruSma, { institutionId: 'sma', accessLevel: 'Rahasia', status: 'Disahkan' }),
    false,
  );
  // Guru tidak boleh melihat dokumen Draft/Dicabut
  assert.equal(
    canAccessDocument(guruSma, { institutionId: 'sma', accessLevel: 'Publik', status: 'Draft' }, { includeNonRatified: true }),
    false,
  );
});

test('Kepala Sekolah can access Rahasia docs in own unit only, not other units or Yayasan Rahasia', () => {
  const kepsekSmp = { role: 'Kepala Sekolah' as const, institutionId: 'smp', isActive: true };
  assert.equal(
    canAccessDocument(kepsekSmp, { institutionId: 'smp', accessLevel: 'Rahasia', status: 'Disahkan' }),
    true,
  );
  assert.equal(
    canAccessDocument(kepsekSmp, { institutionId: 'yayasan', accessLevel: 'Rahasia', status: 'Disahkan' }),
    false,
  );
  assert.equal(
    canAccessDocument(kepsekSmp, { institutionId: 'sma', accessLevel: 'Rahasia', status: 'Disahkan' }),
    false,
  );
});

test('Document editing permissions follow unit boundaries', () => {
  assert.equal(canEditDocumentInInstitution('Koordinator SPMI', 'yayasan', 'smk'), true);
  assert.equal(canEditDocumentInInstitution('Kepala Sekolah', 'sma', 'sma'), true);
  assert.equal(canEditDocumentInInstitution('Kepala Sekolah', 'sma', 'smk'), false);
  assert.equal(canEditDocumentInInstitution('Guru', 'sma', 'sma'), false);
});
