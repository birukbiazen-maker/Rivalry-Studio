import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test.describe('session expiry', () => {
  test('when the access cookie expires, the feed refreshes the session instead of going signed-out', async ({ page, context }) => {
    await signIn(page, 'yonas@sceneai.local');
    await expect(page.locator('article').first()).toBeVisible();
    // What the browser does 15 minutes after sign-in: the access cookie is gone.
    const cookies = await context.cookies();
    await context.clearCookies();
    await context.addCookies(cookies.filter((c) => c.name !== 'rv_at'));

    // Switching feed tabs makes the feed the only request: it must not come back signed-out.
    const feed: { status: number; signedIn: boolean }[] = [];
    page.on('response', async (r) => {
      if (r.url().includes('/api/feed?tab=following')) feed.push({ status: r.status(), signedIn: /(^|;\s*)rv_at=/.test((await r.request().allHeaders()).cookie ?? '') });
    });
    await page.getByRole('radio', { name: 'Following' }).click();
    await expect.poll(() => feed.length).toBeGreaterThanOrEqual(2);
    expect(feed[0]).toEqual({ status: 401, signedIn: false }); // session_expired: refresh first
    expect(feed[1]).toEqual({ status: 200, signedIn: true }); // retried with the refreshed session
    expect((await context.cookies()).some((c) => c.name === 'rv_at')).toBe(true);
    // The Following tab only has posts for a signed-in fan.
    await expect(page.locator('article').first()).toBeVisible();
  });

  test('signed out on every device: a public page falls back to the signed-out view, not an error', async ({ page, context, request }) => {
    const post = (await (await request.get('/api/feed?tab=latest')).json()).items[0].id as string;
    await signIn(page, 'yonas@sceneai.local');
    // Sign out everywhere from another device; this browser still holds its old cookies.
    const stale = await context.cookies();
    await page.evaluate(async () => fetch('/api/auth/logout-all', { method: 'POST', headers: { 'X-Requested-With': 'sceneai' } }));
    await context.clearCookies();
    await context.addCookies(stale.filter((c) => c.name !== 'rv_at'));
    await page.goto(`/p/${post}`);
    await expect(page.locator('article').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Join free' })).toBeVisible();
    // The failed refresh removed the marker, so later requests are plain signed-out ones.
    expect((await context.cookies()).some((c) => c.name === 'rv_sess')).toBe(false);
  });
});
