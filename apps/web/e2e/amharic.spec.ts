import { expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, signIn } from './helpers';

/**
 * Interface labels in <main> that are not in Ethiopic script. People's content (posts,
 * names, battle and community titles, club codes) is left out: it is written in
 * whatever language its author chose.
 */
async function latinLabels(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) return [];
    const skip = 'article, a[href^="/u/"], a[href^="/c/"], a[href^="/battles/"], a[href^="/p/"], [lang="en"], [data-content]';
    const out: string[] = [];
    for (const el of main.querySelectorAll<HTMLElement>('h1, h2, h3, label, button, [role="tab"], [role="radio"], th, summary, dt, .eyebrow')) {
      if (el.closest(skip) || !el.offsetParent) continue;
      const text = (el.innerText || el.getAttribute('aria-label') || '').trim();
      // Codes, numbers, sizes and language names are the same in both languages.
      if (!text || /[\u1200-\u137F]/.test(text) || /^[\p{Lu}\d\s·:+\-–%./()×#]+$/u.test(text) || /^(English|EN)$/.test(text)) continue;
      out.push(text.slice(0, 60));
    }
    return out;
  });
}

test.describe('Amharic interface', () => {
  test('switch on the landing page, remembered across visits', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', /en/);
    await page.getByRole('button', { name: /Switch the interface to Amharic/ }).first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'am');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('የእርስዎ ፉክክር');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'am');
    await expect(page).toHaveTitle(/SceneAi/);
    await page.getByRole('button', { name: /መገናኛውን ወደ እንግሊዝኛ ቀይር/ }).first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Your rivalry');
  });

  test('follows the browser language until a choice is made', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'am-ET' });
    const page = await context.newPage();
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'am');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('እንኳን ደህና መጡ።');
    await context.close();
  });

  test('API errors and form validation are shown in Amharic', async ({ page }) => {
    await chooseLanguage(page, 'am');
    await page.goto('/login');
    await page.getByRole('button', { name: 'ግባ' }).click();
    await expect(page.getByText('ትክክለኛ ኢሜይል ያስገቡ')).toBeVisible();
    await page.getByLabel('ኢሜይል').fill('nobody@example.test');
    await page.getByLabel('የይለፍ ቃል').fill('not-the-password-1');
    await page.getByRole('button', { name: 'ግባ' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'ኢሜይሉ እና የይለፍ ቃሉ አይዛመዱም' })).toBeVisible();
  });

  test('every main screen renders in Amharic, accessibly', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await signIn(page, 'admin@sceneai.local', undefined, 'am');
    const me = (await page.evaluate(async () => (await fetch('/api/me')).json())) as { username: string };
    for (const path of ['/home', '/explore', '/studio', '/studio/meme', '/studio/video/new', '/creations', '/battles', '/shootout', '/shootout?new=1', '/communities', `/u/${me.username}`, '/notifications', '/settings', '/billing']) {
      await page.goto(path);
      await expect(page.locator('html'), path).toHaveAttribute('lang', 'am');
      await expect(page.locator('main'), path).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await latinLabels(page), `${path}: interface labels left in English`).toEqual([]);
      await audit(page, `${path} (Amharic)`);
    }
    expect(errors).toEqual([]);
  });
});
