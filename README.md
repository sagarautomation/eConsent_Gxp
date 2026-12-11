# VeriConsent GxP — 21 CFR Part 11 Electronic Informed Consent (eConsent)

A GxP-compliant Electronic Informed Consent platform designed around 21 CFR Part 11, ICH-GCP E6 (R3), and ALCOA+ data-integrity controls.

## Tech Stack

- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS
- **Backend**: Node.js + Express in TypeScript (`server.ts`)
- **Database**: SQLite via `better-sqlite3` + Drizzle ORM for zero-config local portability, paired with a companion PostgreSQL 15+ schema migration (`drizzle/0001_postgres_gxp_schema.sql`)
- **Security & Cryptography**: `bcryptjs` password/PIN hashing, HMAC-SHA256 server-verified sessions (15-minute inactivity enforcement), SHA-256 canonical JSON signature manifests, and SHA-256 hash-chained `audit_logs`
- **PDF Export**: `pdf-lib` flattened audit-ready PDF generator
- **Testing**: Vitest + Supertest (API & DB trigger tests) and Playwright (E2E)

---

## Quick Start

1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Start development server (port 3000)**
   ```bash
   npm run dev
   ```
3. **Run API & Database Immutability Tests**
   ```bash
   npm test
   ```
4. **Build & Run Production Server**
   ```bash
   npm run build
   npm start
   ```

---

## Demo-Only Seed Credentials

On first startup, the database seeds Protocol `PROTO-ONCO-01` with ICF `v1.0` (`ACTIVE`), a 3-question comprehension quiz, and four **demo-only** accounts (do not use these credentials in production):

| Role | Username | Password | Signing PIN |
| :--- | :--- | :--- | :--- |
| **Sponsor / Admin** | `admin@demo.test` | `Admin@12345` | `1111` |
| **Investigator (CRC)** | `investigator@demo.test` | `Invest@12345` | `2222` |
| **Subject 1 (`SUBJ-001`)** | `subject1@demo.test` | `Subject@12345` | `3333` |
| **Subject 2 (`SUBJ-002`)** | `subject2@demo.test` | `Subject@12345` | `4444` |

---

## Role & Permission Matrix (Separation of Duties)

| Capability | Sponsor / Regulatory Admin | Site Investigator (CRC) | Trial Subject |
| :--- | :---: | :---: | :---: |
| Create / Edit Draft ICFs | Yes | No (`403`) | No (`403`) |
| Create Minor / Major ICF Versions | Yes | No (`403`) | No (`403`) |
| Approve / Activate ICFs & Trigger Re-Consent | Yes | No (`403`) | No (`403`) |
| Enroll Subjects & Assign Active ICF | No (`403`) | Yes | No (`403`) |
| Review ICF, Scroll, Take 3-Question Quiz | No (`403`) | No (`403`) | Own Records Only |
| Execute Subject E-Signature | No (`403`) | No (`403`) | Own Records Only |
| Execute Investigator Countersignature | No (`403`) | Yes (cannot self-sign) | No (`403`) |
| Flag Subject Re-Consent / Withdraw | Oversight Only | Yes (mandatory reason) | Withdraw Own Only |
| Export Audit-Ready PDF | Yes | Yes | Own Records Only |
| View Global Audit Trail & Verify Chain | Yes | No (`403`) | No (`403`) |
| Unlock Locked User Accounts | Yes (mandatory reason) | No (`403`) | No (`403`) |

---

## GxP & 21 CFR Part 11 Controls Implemented

1. **Database-Level Immutability Triggers**:
   - SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers (`src/server/db/triggers.ts`) and PostgreSQL triggers (`drizzle/0001_postgres_gxp_schema.sql`) abort any raw SQL `UPDATE` or `DELETE` on `audit_logs`, any `DELETE` on `consent_records` / `icf_versions`, any modification to signed manifest/hash fields, and any status regression out of `CONSENTED`.
2. **Cryptographic Hash Chain (`audit_logs`)**:
   - Every mutating request and PDF export flows through the automatic Express audit interceptor (`src/server/services/audit.ts`). Each entry stores `prev_hash` and `row_hash = SHA-256(canonicalRow | prev_hash)`.
3. **21 CFR Part 11 E-Signature Manifests**:
   - Subject and Investigator signatures require re-entering Password or Signing PIN and selecting the exact signature meaning. The server seals a canonical JSON manifest (`consentRecordId`, `userId`, `fullName`, `role`, `timestampUtc`, `sessionId`, `ipAddress`, `icfVersionId`, `icfVersion`, `icfVersionHash`, `signatureMeaning`) with SHA-256.
4. **Session Timeout & Account Lockout**:
   - Server-enforced 15-minute inactivity expiration (`401 SESSION_EXPIRED`) with a 14-minute warning modal in the UI.
   - Automatic account lock after 3 consecutive failed logins (`423 ACCOUNT_LOCKED`); only Sponsor Admin can unlock with a mandatory `reason_for_change`.

---

## `data-testid` Naming Conventions

All interactive controls, inputs, modals, status badges, and error alerts expose deterministic `data-testid` and `aria-label` attributes:

- **Auth & Session**: `login-username-input`, `login-password-input`, `login-submit-btn`, `login-error-alert`, `demo-fill-sponsor`, `demo-fill-investigator`, `demo-fill-subject1`, `demo-fill-subject2`, `logout-btn`, `session-timeout-modal`, `session-keepalive-btn`, `session-logout-btn`
- **Navigation Tabs**: `nav-tab-icfs`, `nav-tab-consents`, `nav-tab-audit`, `nav-tab-users`
- **ICF Versioning**: `icf-row-<version>`, `icf-status-<version>`, `icf-edit-btn-<version>`, `icf-approve-btn-<version>`, `icf-new-version-btn-<version>`, `create-version-modal`, `version-bump-select`, `version-reason-input`, `confirm-create-version-btn`, `approve-icf-modal`, `approve-trigger-reconsent-checkbox`, `approve-reason-input`, `confirm-approve-icf-btn`
- **Subject Consent & E-Sign**: `consents-table`, `open-consent-btn-<id>`, `consent-detail-modal`, `icf-scroll-container`, `proceed-to-quiz-btn`, `quiz-form`, `quiz-q<idx>-opt<optIdx>`, `quiz-submit-btn`, `subject-esign-form`, `subject-esign-meaning-select`, `subject-esign-credential-input`, `subject-esign-submit-btn`, `subject-signature-verified`
- **Investigator Countersign & Assignment**: `investigator-countersign-form`, `investigator-countersign-meaning-select`, `investigator-countersign-credential-input`, `investigator-countersign-submit-btn`, `investigator-signature-verified`, `assign-icf-btn-<subjectCode>`, `reassign-active-icf-btn-<id>`, `toggle-enroll-subject-btn`, `enroll-subject-form`
- **Withdrawal & Re-Consent**: `toggle-withdraw-btn`, `withdraw-reason-input`, `withdraw-submit-btn`, `toggle-flag-reconsent-btn`, `flag-reconsent-reason-input`, `flag-reconsent-submit-btn`
- **Audit Trail & PDF Export**: `export-pdf-btn`, `audit-filter-subject`, `audit-filter-action`, `audit-refresh-btn`, `verify-audit-chain-btn`, `audit-verification-result`, `audit-logs-table`
- **Account Unlock**: `unlock-user-btn-<username>`, `unlock-user-modal`, `unlock-reason-input`, `unlock-confirm-btn`
