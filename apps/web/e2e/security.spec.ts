import { expect, type Page, test } from '@playwright/test';
import { signIn } from './helpers';

/** Collects CSP violations reported by the browser on this page. */
async function watchViolations(page: Page) {
  const seen: string[] = [];
  await page.exposeFunction('__cspViolation', (v: string) => seen.push(v));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __cspViolation: (v: string) => void }).__cspViolation(`${e.violatedDirective} ${e.blockedURI || 'inline'} @ ${location.pathname}`);
    });
  });
  return seen;
}

test.describe('content security policy', () => {
  test('pages get a fresh nonce and no inline-script allowance', async ({ request }) => {
    const a = (await request.get('/login')).headers()['content-security-policy'] ?? '';
    const b = (await request.get('/login')).headers()['content-security-policy'] ?? '';
    const script = (csp: string) => csp.split(';').find((d) => d.trim().startsWith('script-src')) ?? '';
    expect(script(a)).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
    expect(script(a)).toContain("'strict-dynamic'");
    expect(script(a)).not.toContain("'unsafe-inline'");
    expect(a).toContain("object-src 'none'");
    expect(script(a)).not.toBe(script(b));
  });

  test('the signed-in app runs with no CSP violations', async ({ page }) => {
    const violations = await watchViolations(page);
    await signIn(page, 'admin@rivalry.local');
    for (const path of ['/home', '/studio', '/studio/meme', '/battles', '/communities', '/billing', '/settings', '/admin']) {
      await page.goto(path);
      await expect(page.locator('main')).toBeVisible();
      await page.waitForLoadState('networkidle');
    }
    expect(violations).toEqual([]);
  });

  test('every script in the server-rendered HTML carries the response nonce', async ({ request }) => {
    for (const path of ['/', '/login', '/signup', '/terms']) {
      const res = await request.get(path);
      const nonce = /'nonce-([^']+)'/.exec(res.headers()['content-security-policy'] ?? '')?.[1];
      expect(nonce, path).toBeTruthy();
      const tags = (await res.text()).match(/<script\b[^>]*>/g) ?? [];
      expect(tags.length, path).toBeGreaterThan(0);
      expect(tags.filter((t) => !t.includes(`nonce="${nonce}"`)), path).toEqual([]);
    }
  });

  // 'strict-dynamic' lets trusted scripts add scripts through DOM APIs (that is how
  // the app loads its chunks); what it must refuse is injected HTML.
  test('injected HTML cannot run script', async ({ page }) => {
    const violations = await watchViolations(page);
    await page.goto('/login');
    const ran = await page.evaluate(async () => {
      const box = document.createElement('div');
      box.innerHTML = '<img src="data:," onerror="window.__injected = true"><a href="javascript:window.__injected=true" id="x">x</a>';
      document.body.appendChild(box);
      (document.getElementById('x') as HTMLAnchorElement).click();
      await new Promise((r) => setTimeout(r, 200));
      return (window as unknown as { __injected?: boolean }).__injected === true;
    });
    expect(ran).toBe(false);
    await expect.poll(() => violations.filter((v) => v.startsWith('script-src')).length).toBeGreaterThan(0);
  });

  test('a script tag in server-rendered HTML without the nonce is refused', async ({ page }) => {
    const violations = await watchViolations(page);
    // Serve the real page's CSP over HTML containing an attacker-style inline script.
    await page.route('**/login', async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/<body[^>]*>/, (m) => `${m}<script>window.__injected = true</script>`);
      await route.fulfill({ response: res, body: html });
    });
    await page.goto('/login');
    expect(await page.evaluate(() => (window as unknown as { __injected?: boolean }).__injected === true)).toBe(false);
    await expect.poll(() => violations.filter((v) => v.startsWith('script-src')).length).toBeGreaterThan(0);
  });
});
