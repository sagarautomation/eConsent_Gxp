import { expect, test } from '@playwright/test';

test.describe('VeriConsent GxP End-to-End Flow', () => {
  test('Subject signs ICF after scrolling & 100% quiz, Investigator countersigns, Sponsor verifies audit chain', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Subject 1 signs in
    await page.getByTestId('demo-fill-subject1').click();
    await page.getByTestId('login-submit-btn').click();
    await expect(page.getByTestId('consents-table')).toBeVisible();

    // Open assigned consent
    const openBtn = page.locator('[data-testid^="open-consent-btn-"]').first();
    await openBtn.click();
    await expect(page.getByTestId('consent-detail-modal')).toBeVisible();

    // Verify Proceed button is initially disabled until scroll
    const proceedBtn = page.getByTestId('proceed-to-quiz-btn');
    await expect(proceedBtn).toBeDisabled();

    // Scroll ICF container to bottom
    const scrollBox = page.getByTestId('icf-scroll-container');
    await scrollBox.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event('scroll'));
    });

    await expect(proceedBtn).toBeEnabled({ timeout: 5000 });
    await proceedBtn.click();

    // Complete 3-question comprehension check (answers: 0, 1, 1)
    await page.getByTestId('quiz-q0-opt0').check();
    await page.getByTestId('quiz-q1-opt1').check();
    await page.getByTestId('quiz-q2-opt1').check();
    await page.getByTestId('quiz-submit-btn').click();

    // Execute 21 CFR Part 11 E-Signature
    await expect(page.getByTestId('subject-esign-form')).toBeVisible();
    await page
      .getByTestId('subject-esign-meaning-select')
      .selectOption('I voluntarily consent to participate');
    await page.getByTestId('subject-esign-credential-input').fill('3333');
    await page.getByTestId('subject-esign-submit-btn').click();

    await expect(page.getByTestId('subject-signature-verified')).toBeVisible();
    await page.getByTestId('close-consent-modal-btn').click();
    await page.getByTestId('logout-btn').click();

    // 2. Investigator countersigns
    await page.getByTestId('demo-fill-investigator').click();
    await page.getByTestId('login-submit-btn').click();

    await page.locator('[data-testid^="open-consent-btn-"]').first().click();
    await expect(page.getByTestId('investigator-countersign-form')).toBeVisible();
    await page
      .getByTestId('investigator-countersign-meaning-select')
      .selectOption('I verify informed consent was obtained prior to study procedures');
    await page.getByTestId('investigator-countersign-credential-input').fill('2222');
    await page.getByTestId('investigator-countersign-submit-btn').click();

    await expect(page.getByTestId('investigator-signature-verified')).toBeVisible();
    await page.getByTestId('close-consent-modal-btn').click();
    await page.getByTestId('logout-btn').click();

    // 3. Sponsor verifies global audit chain integrity
    await page.getByTestId('demo-fill-sponsor').click();
    await page.getByTestId('login-submit-btn').click();
    await page.getByTestId('nav-tab-audit').click();

    await page.getByTestId('verify-audit-chain-btn').click();
    await expect(page.getByTestId('audit-verification-result')).toContainText(
      'INTEGRITY CHECK PASSED'
    );
  });
});
