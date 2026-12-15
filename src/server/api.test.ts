import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

test('Seluruh endpoint autentikasi, pemulihan akun, pengguna, dokumen, dan tata kelola merespons tanpa 404 tak terduga', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alhasra-api-test-'));
  const tmpDb = path.join(tmpDir, 'test.sqlite');
  process.env.ALHASRA_DB_PATH = tmpDb;
  process.env.ALHASRA_NO_LISTEN = '1';

  const { createApp } = await import('../../server.ts');
  const app = await createApp({ disableVite: true });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    const req = async (
      method: string,
      urlPath: string,
      body?: unknown,
      token?: string,
    ): Promise<{ status: number; json: Record<string, unknown> }> => {
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(`${base}${urlPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = (await res.json()) as Record<string, unknown>;
      return { status: res.status, json };
    };

    // 1. Public endpoints
    const healthRes = await req('GET', '/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json.ok, true);

    const statusRes = await req('GET', '/api/auth/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.bootstrapped, false);

    const pubInst = await req('GET', '/api/public/institutions');
    assert.equal(pubInst.status, 200);
    assert.ok(Array.isArray(pubInst.json.institutions));

    // 2. Bootstrap Administrator
    const boot = await req('POST', '/api/auth/bootstrap', {
      fullName: 'Admin Uji',
      email: 'admin@alhasra.or.id',
      password: 'PasswordKuat123!',
      role: 'Administrator',
    });
    assert.equal(boot.status, 201);
    const adminToken = String(boot.json.token);
    assert.ok(adminToken.length > 10);

    // 3. Create Guru user
    const createGuru = await req(
      'POST',
      '/api/users',
      {
        fullName: 'Guru Uji',
        email: 'guru@alhasra.or.id',
        password: 'GuruPassword123!',
        role: 'Guru',
        institutionId: 'sma',
      },
      adminToken,
    );
    assert.equal(createGuru.status, 201);
    const guruUser = createGuru.json.user as { id: string; email: string };

    // 4. Forgot password -> Admin issue code -> Verify & reset -> Login new password
    const forgotPw = await req('POST', '/api/auth/forgot-password', {
      email: 'guru@alhasra.or.id',
      note: 'Lupa setelah libur',
    });
    assert.equal(forgotPw.status, 200);
    assert.ok(typeof forgotPw.json.ticketRef === 'string');

    const forgotAcc = await req('POST', '/api/auth/forgot-account', {
      fullName: 'Guru Uji',
      institutionId: 'sma',
      note: 'Cek email',
    });
    assert.equal(forgotAcc.status, 200);

    const queue = await req('GET', '/api/recovery-requests', undefined, adminToken);
    assert.equal(queue.status, 200);
    const requests = queue.json.requests as Array<{ id: string; requestType: string }>;
    assert.equal(requests.length, 2);

    const pwReq = requests.find((r) => r.requestType === 'password_reset')!;
    const accReq = requests.find((r) => r.requestType === 'account_lookup')!;

    const issued = await req(
      'POST',
      `/api/recovery-requests/${encodeURIComponent(pwReq.id)}/issue-code`,
      undefined,
      adminToken,
    );
    assert.equal(issued.status, 200);
    const code = String(issued.json.code);
    assert.match(code, /^\d{6}$/);

    const resetDone = await req('POST', '/api/auth/reset-password', {
      email: 'guru@alhasra.or.id',
      code,
      newPassword: 'BaruPassword123!',
    });
    assert.equal(resetDone.status, 200);

    const resolveAcc = await req(
      'PATCH',
      `/api/recovery-requests/${encodeURIComponent(accReq.id)}`,
      { status: 'resolved' },
      adminToken,
    );
    assert.equal(resolveAcc.status, 200);

    const guruLogin = await req('POST', '/api/auth/login', {
      email: 'guru@alhasra.or.id',
      password: 'BaruPassword123!',
    });
    assert.equal(guruLogin.status, 200);
    const guruToken = String(guruLogin.json.token);

    // 5. Self-service Akun Saya (PATCH /api/auth/account)
    const ownAcc = await req(
      'PATCH',
      '/api/auth/account',
      {
        fullName: 'Guru Uji Terverifikasi',
        currentPassword: 'BaruPassword123!',
        newPassword: 'SandiMandiri123!',
      },
      guruToken,
    );
    assert.equal(ownAcc.status, 200);

    // 6. Admin direct password reset (POST /api/users/:id/reset-password)
    const adminReset = await req(
      'POST',
      `/api/users/${encodeURIComponent(guruUser.id)}/reset-password`,
      { newPassword: 'AdminReset123!' },
      adminToken,
    );
    assert.equal(adminReset.status, 200);

    // 7. Governance, documents, analytics, audit, settings, and explicit 404 JSON catch-all
    assert.equal((await req('GET', '/api/auth/me', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/institutions', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/documents', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/users', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/analytics', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/audit-logs', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/settings', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/settings/supabase-schema', undefined, adminToken)).status, 200);
    assert.equal((await req('GET', '/api/chat/sessions', undefined, adminToken)).status, 200);

    const search = await req(
      'POST',
      '/api/knowledge/search',
      { query: 'cuti tahunan', institutionId: 'all', category: 'all', status: 'Disahkan' },
      adminToken,
    );
    assert.equal(search.status, 200);

    // 8. Sinkronisasi Supabase routes & RBAC checks
    const prevSbUrl = process.env.SUPABASE_URL;
    const prevSbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    try {
      // Unauthenticated -> 401
      const unauthSb = await req('GET', '/api/supabase/status');
      assert.equal(unauthSb.status, 401);

      // Guru -> 403 on all Supabase sync endpoints
      const guruTokenLogin = await req('POST', '/api/auth/login', {
        email: 'guru@alhasra.or.id',
        password: 'AdminReset123!',
      });
      assert.equal(guruTokenLogin.status, 200);
      const freshGuruToken = String(guruTokenLogin.json.token);

      assert.equal((await req('GET', '/api/supabase/status', undefined, freshGuruToken)).status, 403);
      assert.equal((await req('POST', '/api/supabase/test', {}, freshGuruToken)).status, 403);
      assert.equal(
        (await req('POST', '/api/supabase/sync', { direction: 'push' }, freshGuruToken)).status,
        403,
      );

      // Administrator -> 200 status with 8 tables & local counts
      const sbStatus = await req('GET', '/api/supabase/status', undefined, adminToken);
      assert.equal(sbStatus.status, 200);
      const statusObj = sbStatus.json.status as {
        configured: boolean;
        tables: Array<{ table: string; localCount: number; status: string }>;
      };
      assert.equal(statusObj.configured, false);
      assert.equal(statusObj.tables.length, 8);
      assert.ok(statusObj.tables.some((t) => t.table === 'documents' && t.localCount > 0));
      assert.ok(statusObj.tables.some((t) => t.table === 'document_chunks' && t.localCount > 0));

      // Test connection & sync when unconfigured -> clean 400 JSON error (never 404/500)
      const sbTest = await req('POST', '/api/supabase/test', {}, adminToken);
      assert.equal(sbTest.status, 400);
      assert.match(String(sbTest.json.error), /SUPABASE_URL/);

      const sbBadDir = await req(
        'POST',
        '/api/supabase/sync',
        { direction: 'invalid' },
        adminToken,
      );
      assert.equal(sbBadDir.status, 400);
      assert.match(String(sbBadDir.json.error), /push.*pull/);

      const sbPushUnconfigured = await req(
        'POST',
        '/api/supabase/sync',
        { direction: 'push' },
        adminToken,
      );
      assert.equal(sbPushUnconfigured.status, 400);
      assert.match(String(sbPushUnconfigured.json.error), /SUPABASE_URL/);
    } finally {
      if (prevSbUrl !== undefined) process.env.SUPABASE_URL = prevSbUrl;
      if (prevSbKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevSbKey;
    }

    const unknownApi = await req('POST', '/api/does-not-exist', {});
    assert.equal(unknownApi.status, 404);
    assert.match(String(unknownApi.json.error), /Endpoint API tidak ditemukan/);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.ALHASRA_DB_PATH;
    delete process.env.ALHASRA_NO_LISTEN;
  }
});
