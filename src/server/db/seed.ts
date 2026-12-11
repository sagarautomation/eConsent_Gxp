import bcrypt from 'bcryptjs';
import { CONSENT_STATUSES, ICF_STATUSES, USER_ROLES, type QuizQuestion } from '../../shared/types.ts';
import type { DbInstance } from './index.ts';
import { computeIcfContentHash } from '../services/crypto.ts';
import { appendAuditLog } from '../services/audit.ts';

const DEFAULT_ICF_MARKDOWN = `# Informed Consent Form — Protocol PROTO-ONCO-01

## 1. Study Title & Purpose
You are invited to participate in a Phase II, open-label clinical research study evaluating the safety, tolerability, and preliminary efficacy of **ONX-204**, an oral targeted kinase inhibitor, in adult participants with advanced solid tumors (**Protocol PROTO-ONCO-01**). The purpose of this research is to understand how the study drug behaves in the body and whether it helps control tumor progression.

## 2. Study Procedures & Duration
If you agree to participate, you will be asked to:
- Complete screening laboratory blood draws, vital signs, and baseline radiographic imaging (CT or MRI) within 28 days before starting study medication.
- Take oral ONX-204 tablets once daily in continuous 28-day treatment cycles as directed by your Study Investigator.
- Attend scheduled clinic visits on Day 1 and Day 15 of Cycle 1, and Day 1 of each subsequent cycle for physical examinations, ECG monitoring, and safety lab assessments.
- Report any new symptoms, side effects, or concomitant medications to the study team promptly.

Your active participation is expected to continue for approximately 12 months, or until disease progression, unacceptable toxicity, or your decision to withdraw consent.

## 3. Potential Risks & Discomforts
All clinical research carries potential risks. Known or anticipated side effects of ONX-204 include:
- **Common (10% or more):** Fatigue, mild-to-moderate nausea, transient elevation of liver enzymes, and temporary decreases in white blood cell or platelet counts.
- **Less Common (1% to 10%):** Mild skin rash, elevated blood pressure, or temporary changes in heart rhythm (QTc prolongation) monitored by ECG.
- **Blood Draw Risks:** Minor bruising, soreness, or lightheadedness at the venipuncture site.

There may also be unforeseen risks that cannot be predicted at this time. The Study Investigator will monitor your laboratory values closely and adjust or pause dosing if needed for your safety.

## 4. Potential Benefits & Alternatives
You may or may not receive direct medical benefit from participating in this study. Information learned from this trial may help future patients with similar conditions. Alternatives to participation include standard-of-care systemic therapy, radiation, palliative care, or participation in another clinical trial, which your Study Doctor will discuss with you.

## 5. Confidentiality & 21 CFR Part 11 Electronic Records
Your study records will be kept strictly confidential in accordance with applicable privacy regulations, Good Clinical Practice (ICH-GCP E6 R3), and FDA 21 CFR Part 11 electronic record standards. Authorized representatives of the Sponsor, Institutional Review Board (IRB), and regulatory authorities (such as the FDA) may inspect your study records to verify trial integrity. All electronic signatures and comprehension records are cryptographically sealed with an immutable audit trail.

## 6. Voluntary Participation & Right to Withdraw
Your participation in Protocol **PROTO-ONCO-01** is completely voluntary. You may refuse to participate or withdraw your consent at any time without penalty or loss of medical benefits to which you are otherwise entitled. If you decide to withdraw, please notify the Site Investigator so a safe discontinuation visit can be arranged.

## 7. Contact Information
For questions about this clinical study or to report a study-related injury, contact **Dr. Marcus Sterling (Principal Investigator, Site 01)** at the Clinical Oncology Research Unit. For questions regarding your rights as a research participant, contact the Institutional Review Board (IRB) Office.`;

const DEFAULT_QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    id: 'q1',
    question: 'What is the primary purpose of Protocol PROTO-ONCO-01?',
    options: [
      'To evaluate the safety, tolerability, and preliminary efficacy of ONX-204 in advanced solid tumors',
      'To test an over-the-counter vitamin supplement for seasonal allergies',
      'To guarantee a complete cure for every enrolled participant',
    ],
    correctIndex: 0,
  },
  {
    id: 'q2',
    question: 'What happens if you choose to withdraw your consent after enrolling in this study?',
    options: [
      'You will be fined and lose access to standard medical care',
      'You may withdraw at any time without penalty or loss of medical benefits to which you are otherwise entitled',
      'You must wait at least 12 months before requesting withdrawal',
    ],
    correctIndex: 1,
  },
  {
    id: 'q3',
    question: 'How are your electronic consent signature and study records protected?',
    options: [
      'They are posted publicly without confidentiality protections',
      'They are kept confidential under ICH-GCP and 21 CFR Part 11 standards with cryptographic manifests and an immutable audit trail',
      'They are deleted automatically 24 hours after signing',
    ],
    correctIndex: 1,
  },
];

export function seedDatabase(dbInst: DbInstance): void {
  const existingUser = dbInst.sqlite
    .prepare('SELECT id FROM users WHERE username = ?')
    .get('admin@demo.test') as { id: string } | undefined;

  if (existingUser) {
    return;
  }

  const now = new Date().toISOString();
  const saltRounds = 10;

  const seedUsers = [
    {
      id: 'usr-sponsor-01',
      username: 'admin@demo.test',
      fullName: 'Dr. Elena Vance',
      role: USER_ROLES.SPONSOR_ADMIN,
      subjectCode: null,
      siteId: 'SPONSOR-HQ',
      passwordHash: bcrypt.hashSync('Admin@12345', saltRounds),
      pinHash: bcrypt.hashSync('1111', saltRounds),
    },
    {
      id: 'usr-investigator-01',
      username: 'investigator@demo.test',
      fullName: 'Dr. Marcus Sterling',
      role: USER_ROLES.INVESTIGATOR,
      subjectCode: null,
      siteId: 'SITE-01',
      passwordHash: bcrypt.hashSync('Invest@12345', saltRounds),
      pinHash: bcrypt.hashSync('2222', saltRounds),
    },
    {
      id: 'usr-subject-01',
      username: 'subject1@demo.test',
      fullName: 'Jordan Rivera',
      role: USER_ROLES.SUBJECT,
      subjectCode: 'SUBJ-001',
      siteId: 'SITE-01',
      passwordHash: bcrypt.hashSync('Subject@12345', saltRounds),
      pinHash: bcrypt.hashSync('3333', saltRounds),
    },
    {
      id: 'usr-subject-02',
      username: 'subject2@demo.test',
      fullName: 'Taylor Chen',
      role: USER_ROLES.SUBJECT,
      subjectCode: 'SUBJ-002',
      siteId: 'SITE-01',
      passwordHash: bcrypt.hashSync('Subject@12345', saltRounds),
      pinHash: bcrypt.hashSync('4444', saltRounds),
    },
  ];

  const insertUser = dbInst.sqlite.prepare(
    `INSERT INTO users (
      id, username, full_name, role, subject_code, site_id,
      password_hash, pin_hash, failed_login_attempts, is_locked, locked_at,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?)`
  );

  for (const u of seedUsers) {
    insertUser.run(
      u.id,
      u.username,
      u.fullName,
      u.role,
      u.subjectCode,
      u.siteId,
      u.passwordHash,
      u.pinHash,
      now,
      now
    );
  }

  const icfId = 'icf-proto-onco-01-v1-0';
  const icfTitle = 'Phase II Targeted Kinase Inhibitor ONX-204 Main Study ICF';
  const protocolCode = 'PROTO-ONCO-01';
  const version = 'v1.0';
  const contentHash = computeIcfContentHash({
    protocolCode,
    version,
    title: icfTitle,
    contentMarkdown: DEFAULT_ICF_MARKDOWN,
    quizQuestions: DEFAULT_QUIZ_QUESTIONS,
  });

  dbInst.sqlite
    .prepare(
      `INSERT INTO icf_versions (
        id, protocol_code, version, major_version, minor_version, title,
        content_markdown, quiz_questions_json, status, content_hash,
        reconsent_required_on_approval, reason_for_change,
        created_by_user_id, approved_by_user_id, approved_at, created_at, updated_at
      ) VALUES (?, ?, ?, 1, 0, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      icfId,
      protocolCode,
      version,
      icfTitle,
      DEFAULT_ICF_MARKDOWN,
      JSON.stringify(DEFAULT_QUIZ_QUESTIONS),
      ICF_STATUSES.ACTIVE,
      contentHash,
      'Initial IRB-approved protocol consent version',
      'usr-sponsor-01',
      'usr-sponsor-01',
      now,
      now,
      now
    );

  const consentId = 'consent-subj-001-v1-0';
  dbInst.sqlite
    .prepare(
      `INSERT INTO consent_records (
        id, protocol_code, subject_user_id, icf_version_id, status,
        assigned_by_user_id, assigned_at, reconsent_required, reason_for_change, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      consentId,
      protocolCode,
      'usr-subject-01',
      icfId,
      CONSENT_STATUSES.ASSIGNED,
      'usr-investigator-01',
      now,
      'Initial subject enrollment into PROTO-ONCO-01',
      now
    );

  appendAuditLog(dbInst, {
    actorUserId: 'usr-sponsor-01',
    actorUsername: 'admin@demo.test',
    actorRole: USER_ROLES.SPONSOR_ADMIN,
    entityType: 'ICF_VERSION',
    entityId: icfId,
    action: 'ICF_APPROVED',
    oldValue: { status: ICF_STATUSES.DRAFT },
    newValue: { protocolCode, version, status: ICF_STATUSES.ACTIVE, contentHash },
    reasonForChange: 'Initial IRB-approved protocol consent version',
    ipAddress: '127.0.0.1',
    sessionId: 'seed-bootstrap',
  });

  appendAuditLog(dbInst, {
    actorUserId: 'usr-investigator-01',
    actorUsername: 'investigator@demo.test',
    actorRole: USER_ROLES.INVESTIGATOR,
    entityType: 'CONSENT_RECORD',
    entityId: consentId,
    subjectId: 'SUBJ-001',
    action: 'ICF_ASSIGNED',
    newValue: { protocolCode, icfVersion: version, subjectCode: 'SUBJ-001', status: CONSENT_STATUSES.ASSIGNED },
    reasonForChange: 'Initial subject enrollment into PROTO-ONCO-01',
    ipAddress: '127.0.0.1',
    sessionId: 'seed-bootstrap',
  });
}
