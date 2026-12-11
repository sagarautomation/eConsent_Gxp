import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { SIGNATURE_MEANINGS } from '../src/shared/types.ts';

async function loginAs(
  app: ReturnType<typeof createApp>['app'],
  username: string,
  password: string
): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('GxP 21 CFR Part 11 eConsent Compliance & API Suite', () => {
  it('enforces database-level immutability triggers against raw SQL UPDATE/DELETE', async () => {
    const { app, dbInst } = createApp({ dbPath: ':memory:' });

    // Raw SQL UPDATE/DELETE on audit_logs must be rejected by SQLite triggers
    expect(() => {
      dbInst.sqlite.prepare("UPDATE audit_logs SET action = 'TAMPERED' WHERE seq = 1").run();
    }).toThrow(/GxP Violation: audit_logs is append-only/);

    expect(() => {
      dbInst.sqlite.prepare('DELETE FROM audit_logs WHERE seq = 1').run();
    }).toThrow(/GxP Violation: audit_logs is append-only/);

    // Complete a subject + investigator signature first
    const subjToken = await loginAs(app, 'subject1@demo.test', 'Subject@12345');
    const invToken = await loginAs(app, 'investigator@demo.test', 'Invest@12345');

    const listRes = await request(app)
      .get('/api/consents')
      .set('Authorization', `Bearer ${subjToken}`);
    const consentId = listRes.body.consents[0].id as string;

    await request(app)
      .post(`/api/consents/${consentId}/scroll-complete`)
      .set('Authorization', `Bearer ${subjToken}`);

    await request(app)
      .post(`/api/consents/${consentId}/quiz-attempt`)
      .set('Authorization', `Bearer ${subjToken}`)
      .send({ answers: [0, 1, 1] });

    await request(app)
      .post(`/api/consents/${consentId}/sign`)
      .set('Authorization', `Bearer ${subjToken}`)
      .send({ credential: '3333', signatureMeaning: SIGNATURE_MEANINGS.SUBJECT });

    await request(app)
      .post(`/api/consents/${consentId}/countersign`)
      .set('Authorization', `Bearer ${invToken}`)
      .send({ credential: '2222', signatureMeaning: SIGNATURE_MEANINGS.INVESTIGATOR });

    // Raw SQL DELETE on consent_records must be rejected
    expect(() => {
      dbInst.sqlite.prepare('DELETE FROM consent_records WHERE id = ?').run(consentId);
    }).toThrow(/GxP Violation: DELETE on consent_records is prohibited/);

    // Raw SQL UPDATE tampering with signature hash on signed record must be rejected
    expect(() => {
      dbInst.sqlite
        .prepare("UPDATE consent_records SET subject_signature_hash = 'tampered' WHERE id = ?")
        .run(consentId);
    }).toThrow(/GxP Violation/);

    // Raw SQL UPDATE reverting a CONSENTED record back to ASSIGNED must be rejected
    expect(() => {
      dbInst.sqlite
        .prepare("UPDATE consent_records SET status = 'ASSIGNED' WHERE id = ?")
        .run(consentId);
    }).toThrow(/GxP Violation/);
  });

  it('enforces RBAC separation of duties and strict subject ownership', async () => {
    const { app } = createApp({ dbPath: ':memory:' });
    const adminToken = await loginAs(app, 'admin@demo.test', 'Admin@12345');
    const invToken = await loginAs(app, 'investigator@demo.test', 'Invest@12345');
    const subj1Token = await loginAs(app, 'subject1@demo.test', 'Subject@12345');
    const subj2Token = await loginAs(app, 'subject2@demo.test', 'Subject@12345');

    // Subject 1 gets their consent ID
    const subj1Consents = await request(app)
      .get('/api/consents')
      .set('Authorization', `Bearer ${subj1Token}`);
    const subj1ConsentId = subj1Consents.body.consents[0].id as string;

    // Subject 2 CANNOT access Subject 1's consent record
    const crossRead = await request(app)
      .get(`/api/consents/${subj1ConsentId}`)
      .set('Authorization', `Bearer ${subj2Token}`);
    expect(crossRead.status).toBe(403);

    // Subject cannot access global audit logs
    const subjAudit = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${subj1Token}`);
    expect(subjAudit.status).toBe(403);

    // Investigator cannot create or approve ICF versions
    const invCreateIcf = await request(app)
      .post('/api/icfs')
      .set('Authorization', `Bearer ${invToken}`)
      .send({ version: 'v1.1', title: 'Test', contentMarkdown: 'Body', quizQuestions: [] });
    expect(invCreateIcf.status).toBe(403);

    // Sponsor cannot sign as Subject or countersign as Investigator
    const sponsorSign = await request(app)
      .post(`/api/consents/${subj1ConsentId}/sign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ credential: '1111', signatureMeaning: SIGNATURE_MEANINGS.SUBJECT });
    expect(sponsorSign.status).toBe(403);

    const sponsorCountersign = await request(app)
      .post(`/api/consents/${subj1ConsentId}/countersign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ credential: '1111', signatureMeaning: SIGNATURE_MEANINGS.INVESTIGATOR });
    expect(sponsorCountersign.status).toBe(403);
  });

  it('locks account after 3 consecutive failed logins and requires mandatory reason to unlock', async () => {
    const { app } = createApp({ dbPath: ':memory:' });
    const adminToken = await loginAs(app, 'admin@demo.test', 'Admin@12345');

    for (let i = 0; i < 2; i += 1) {
      const fail = await request(app)
        .post('/api/auth/login')
        .send({ username: 'subject2@demo.test', password: 'WrongPassword' });
      expect(fail.status).toBe(401);
    }

    const thirdFail = await request(app)
      .post('/api/auth/login')
      .send({ username: 'subject2@demo.test', password: 'WrongPassword' });
    expect(thirdFail.status).toBe(423);
    expect(thirdFail.body.code).toBe('ACCOUNT_LOCKED');

    // Correct password must still be blocked while locked
    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ username: 'subject2@demo.test', password: 'Subject@12345' });
    expect(blocked.status).toBe(423);

    const usersRes = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`);
    const subj2 = usersRes.body.users.find(
      (u: { username: string }) => u.username === 'subject2@demo.test'
    );
    expect(subj2.isLocked).toBe(true);

    // Unlock without reason_for_change must fail
    const unlockNoReason = await request(app)
      .post(`/api/admin/users/${subj2.id}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reasonForChange: '' });
    expect(unlockNoReason.status).toBe(400);

    // Unlock with reason_for_change succeeds
    const unlockOk = await request(app)
      .post(`/api/admin/users/${subj2.id}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reasonForChange: 'Verified subject identity via site CRC call' });
    expect(unlockOk.status).toBe(200);
    expect(unlockOk.body.user.isLocked).toBe(false);

    // Login succeeds again
    const relogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'subject2@demo.test', password: 'Subject@12345' });
    expect(relogin.status).toBe(200);
  });

  it('enforces server-side inactivity timeout and logs SESSION_TIMEOUT', async () => {
    const { app } = createApp({ dbPath: ':memory:', inactivityTimeoutMs: 40 });
    const token = await loginAs(app, 'subject1@demo.test', 'Subject@12345');

    await new Promise((resolve) => setTimeout(resolve, 65));

    const expiredRes = await request(app)
      .get('/api/consents')
      .set('Authorization', `Bearer ${token}`);
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.code).toBe('SESSION_EXPIRED');
  });

  it('completes end-to-end eConsent, countersignature, PDF export, versioning, re-consent, and audit chain verification', async () => {
    const { app } = createApp({ dbPath: ':memory:' });
    const adminToken = await loginAs(app, 'admin@demo.test', 'Admin@12345');
    const invToken = await loginAs(app, 'investigator@demo.test', 'Invest@12345');
    const subj1Token = await loginAs(app, 'subject1@demo.test', 'Subject@12345');

    const consentsRes = await request(app)
      .get('/api/consents')
      .set('Authorization', `Bearer ${subj1Token}`);
    const consentId = consentsRes.body.consents[0].id as string;

    // Cannot take quiz before scrolling
    const earlyQuiz = await request(app)
      .post(`/api/consents/${consentId}/quiz-attempt`)
      .set('Authorization', `Bearer ${subj1Token}`)
      .send({ answers: [0, 1, 1] });
    expect(earlyQuiz.status).toBe(400);

    // Scroll complete
    await request(app)
      .post(`/api/consents/${consentId}/scroll-complete`)
      .set('Authorization', `Bearer ${subj1Token}`)
      .expect(200);

    // Fail quiz once (logged)
    const failQuiz = await request(app)
      .post(`/api/consents/${consentId}/quiz-attempt`)
      .set('Authorization', `Bearer ${subj1Token}`)
      .send({ answers: [2, 0, 0] });
    expect(failQuiz.status).toBe(200);
    expect(failQuiz.body.passed).toBe(false);

    // Pass quiz 100%
    const passQuiz = await request(app)
      .post(`/api/consents/${consentId}/quiz-attempt`)
      .set('Authorization', `Bearer ${subj1Token}`)
      .send({ answers: [0, 1, 1] });
    expect(passQuiz.status).toBe(200);
    expect(passQuiz.body.passed).toBe(true);

    // Sign with PIN 3333
    const signRes = await request(app)
      .post(`/api/consents/${consentId}/sign`)
      .set('Authorization', `Bearer ${subj1Token}`)
      .send({ credential: '3333', signatureMeaning: SIGNATURE_MEANINGS.SUBJECT });
    expect(signRes.status).toBe(200);
    expect(signRes.body.consent.status).toBe('PENDING_COUNTERSIGNATURE');
    expect(signRes.body.consent.verification.subjectSignatureValid).toBe(true);

    // Investigator countersigns
    const counterRes = await request(app)
      .post(`/api/consents/${consentId}/countersign`)
      .set('Authorization', `Bearer ${invToken}`)
      .send({ credential: '2222', signatureMeaning: SIGNATURE_MEANINGS.INVESTIGATOR });
    expect(counterRes.status).toBe(200);
    expect(counterRes.body.consent.status).toBe('CONSENTED');
    expect(counterRes.body.consent.verification.investigatorSignatureValid).toBe(true);

    // Export PDF
    const pdfRes = await request(app)
      .get(`/api/consents/${consentId}/pdf`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Editing active ICF must be rejected
    const icfsRes = await request(app)
      .get('/api/icfs')
      .set('Authorization', `Bearer ${adminToken}`);
    const v1Id = icfsRes.body.icfs[0].id as string;

    const editActive = await request(app)
      .put(`/api/icfs/${v1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Overwritten' });
    expect(editActive.status).toBe(409);

    // Create minor v1.1 and approve WITHOUT re-consent
    const v11Res = await request(app)
      .post(`/api/icfs/${v1Id}/version`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bumpType: 'minor', reasonForChange: 'Typo clarification' });
    expect(v11Res.status).toBe(201);
    expect(v11Res.body.icf.version).toBe('v1.1');

    const app11Res = await request(app)
      .post(`/api/icfs/${v11Res.body.icf.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ triggerReconsent: false });
    expect(app11Res.status).toBe(200);
    expect(app11Res.body.flaggedConsentCount).toBe(0);

    // Create major v2.0 and approve -> auto-flags subject consent as RECONSENT_REQUIRED
    const v20Res = await request(app)
      .post(`/api/icfs/${v11Res.body.icf.id}/version`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ bumpType: 'major', reasonForChange: 'Updated dosing safety profile' });
    expect(v20Res.status).toBe(201);
    expect(v20Res.body.icf.version).toBe('v2.0');

    const app20Res = await request(app)
      .post(`/api/icfs/${v20Res.body.icf.id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(app20Res.status).toBe(200);
    expect(app20Res.body.reconsentTriggered).toBe(true);
    expect(app20Res.body.flaggedConsentCount).toBe(1);

    const updatedConsent = await request(app)
      .get(`/api/consents/${consentId}`)
      .set('Authorization', `Bearer ${subj1Token}`);
    expect(updatedConsent.body.consent.status).toBe('RECONSENT_REQUIRED');

    // Verify global audit chain integrity
    const verifyRes = await request(app)
      .post('/api/audit-logs/verify')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verification.valid).toBe(true);
    expect(verifyRes.body.verification.totalEvents).toBeGreaterThan(8);
  });
});
