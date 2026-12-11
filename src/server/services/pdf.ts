import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { AuditLogDto, ConsentRecordDto } from '../../shared/types.ts';

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const sanitized = text.replace(/[^\x20-\x7E\n]/g, ' ');
  const paragraphs = sanitized.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trimEnd();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
          current = word;
        } else {
          let slice = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(slice + ch, fontSize) <= maxWidth) {
              slice += ch;
            } else {
              lines.push(slice);
              slice = ch;
            }
          }
          current = slice;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function generateConsentPdf(
  consent: ConsentRecordDto,
  auditTrail: AuditLogDto[]
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`eConsent Record ${consent.id} - ${consent.protocolCode}`);
  pdfDoc.setSubject('21 CFR Part 11 Electronic Informed Consent Summary');
  pdfDoc.setCreator('VeriConsent GxP Compliance Engine');

  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const monoFont = await pdfDoc.embedFont(StandardFonts.Courier);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 48;
  const contentWidth = pageWidth - margin * 2;

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin + 24) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  const drawHeading = (text: string) => {
    ensureSpace(28);
    y -= 6;
    page.drawText(text, {
      x: margin,
      y,
      size: 12,
      font: boldFont,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 6;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.75,
      color: rgb(0.82, 0.85, 0.9),
    });
    y -= 14;
  };

  const drawKeyValue = (label: string, value: string, useMono = false) => {
    const font = useMono ? monoFont : regularFont;
    const size = useMono ? 8.5 : 9.5;
    const wrapped = wrapText(`${label}: ${value}`, font, size, contentWidth);
    for (const line of wrapped) {
      ensureSpace(14);
      page.drawText(line, {
        x: margin,
        y,
        size,
        font,
        color: rgb(0.15, 0.2, 0.28),
      });
      y -= 13;
    }
  };

  // Document Banner
  page.drawText('21 CFR PART 11 AUDIT-READY ELECTRONIC INFORMED CONSENT', {
    x: margin,
    y,
    size: 13,
    font: boldFont,
    color: rgb(0.11, 0.31, 0.85),
  });
  y -= 18;
  page.drawText(`Generated UTC: ${new Date().toISOString()}   |   Record ID: ${consent.id}`, {
    x: margin,
    y,
    size: 8.5,
    font: monoFont,
    color: rgb(0.35, 0.42, 0.52),
  });
  y -= 20;

  // Section 1: Consent & Protocol Metadata
  drawHeading('1. Protocol & Subject Summary');
  drawKeyValue('Protocol Code', consent.protocolCode);
  drawKeyValue('ICF Title', consent.icfTitle);
  drawKeyValue('ICF Version', `${consent.icfVersion} (${consent.icfStatus})`);
  drawKeyValue('ICF Version SHA-256 Hash', consent.icfContentHash, true);
  drawKeyValue('Subject', `${consent.subjectName} (${consent.subjectCode} / ${consent.subjectUsername})`);
  drawKeyValue('Consent Status', consent.status);
  drawKeyValue('Assigned By', `${consent.assignedByName} at ${consent.assignedAt}`);
  if (consent.reasonForChange) {
    drawKeyValue('Reason For Change', consent.reasonForChange);
  }
  y -= 8;

  // Section 2: Cryptographic E-Signature Blocks
  drawHeading('2. Electronic Signature Manifests (21 CFR Part 11)');

  const subjectVerifLabel =
    consent.verification?.subjectSignatureValid === true
      ? 'VERIFIED (SHA-256 Match)'
      : consent.verification?.subjectSignatureValid === false
      ? 'FAILED VERIFICATION'
      : 'NOT SIGNED';

  drawKeyValue('Subject Signer', consent.subjectName);
  drawKeyValue('Subject Meaning', consent.subjectSignatureMeaning ?? 'Pending');
  drawKeyValue('Subject Signed UTC', consent.subjectSignedAt ?? 'Pending', true);
  drawKeyValue('Subject Manifest Hash', consent.subjectSignatureHash ?? 'Pending', true);
  drawKeyValue('Subject Integrity Check', subjectVerifLabel);
  y -= 6;

  const invVerifLabel =
    consent.verification?.investigatorSignatureValid === true
      ? 'VERIFIED (SHA-256 Match)'
      : consent.verification?.investigatorSignatureValid === false
      ? 'FAILED VERIFICATION'
      : 'NOT COUNTERSIGNED';

  drawKeyValue('Investigator Signer', consent.investigatorName ?? 'Pending');
  drawKeyValue('Investigator Meaning', consent.investigatorSignatureMeaning ?? 'Pending');
  drawKeyValue('Investigator Signed UTC', consent.investigatorSignedAt ?? 'Pending', true);
  drawKeyValue('Investigator Manifest Hash', consent.investigatorSignatureHash ?? 'Pending', true);
  drawKeyValue('Investigator Integrity Check', invVerifLabel);
  y -= 8;

  // Section 3: Comprehension Assessment
  drawHeading('3. Mandatory Comprehension Check Attempts');
  if (consent.quizAttempts.length === 0) {
    drawKeyValue('Attempts', 'No quiz attempts recorded.');
  } else {
    for (const attempt of consent.quizAttempts) {
      drawKeyValue(
        `Attempt #${attempt.attemptNumber}`,
        `Score ${attempt.score}/${attempt.totalQuestions} (${attempt.passed ? 'PASSED 100%' : 'FAILED'}) at ${attempt.submittedAt}`,
        true
      );
    }
  }
  y -= 8;

  // Section 4: Signed Informed Consent Document Content
  drawHeading('4. Informed Consent Form Text');
  const icfLines = wrapText(consent.icfContentMarkdown, regularFont, 9.5, contentWidth);
  for (const line of icfLines) {
    ensureSpace(14);
    if (line.startsWith('#')) {
      page.drawText(line.replace(/^#+\s*/, ''), {
        x: margin,
        y,
        size: 10.5,
        font: boldFont,
        color: rgb(0.06, 0.09, 0.16),
      });
      y -= 15;
    } else {
      page.drawText(line, {
        x: margin,
        y,
        size: 9.5,
        font: regularFont,
        color: rgb(0.18, 0.23, 0.3),
      });
      y -= 13;
    }
  }
  y -= 10;

  // Section 5: Complete Record Audit Trail
  drawHeading('5. Immutable Record Audit Trail (ALCOA+)');
  if (auditTrail.length === 0) {
    drawKeyValue('Audit Events', 'No audit events recorded.');
  } else {
    for (const evt of auditTrail) {
      const headerLine = `#${evt.seq} | ${evt.timestampUtc} | ${evt.action} | Actor: ${evt.actorUsername ?? 'system'} (${evt.actorRole ?? 'N/A'})`;
      const wrappedHeader = wrapText(headerLine, monoFont, 8, contentWidth);
      for (const l of wrappedHeader) {
        ensureSpace(12);
        page.drawText(l, {
          x: margin,
          y,
          size: 8,
          font: monoFont,
          color: rgb(0.08, 0.12, 0.2),
        });
        y -= 11;
      }

      const detailParts = [`Event: ${evt.eventId}`, `Hash: ${evt.rowHash.slice(0, 24)}...`];
      if (evt.reasonForChange) detailParts.push(`Reason: ${evt.reasonForChange}`);
      const wrappedDetail = wrapText(`   ${detailParts.join(' | ')}`, monoFont, 7.5, contentWidth);
      for (const l of wrappedDetail) {
        ensureSpace(11);
        page.drawText(l, {
          x: margin,
          y,
          size: 7.5,
          font: monoFont,
          color: rgb(0.38, 0.44, 0.54),
        });
        y -= 10;
      }
      y -= 3;
    }
  }

  // Footer page numbering
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    p.drawText(
      `VeriConsent GxP | ${consent.protocolCode} ${consent.icfVersion} | Page ${idx + 1} of ${pages.length}`,
      {
        x: margin,
        y: 24,
        size: 8,
        font: regularFont,
        color: rgb(0.45, 0.5, 0.58),
      }
    );
  });

  return pdfDoc.save();
}
