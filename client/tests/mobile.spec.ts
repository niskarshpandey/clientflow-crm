import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('Mobile responsiveness and navigation', async ({ page, request }) => {
  test.setTimeout(120000);

  const api = 'http://localhost:5001/api';
  const app = 'http://localhost:5174';
  const email = `mobile-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;
  const browserErrors: string[] = [];

  page.on('pageerror', error => {
    browserErrors.push(error.message);
  });

  const register = await request.post(`${api}/auth/register`, {
    data: { name: 'Mobile Test User', email, password },
  });

  expect(register.status()).toBe(201);

  const login = await request.post(`${api}/auth/login`, {
    data: { email, password },
  });

  expect(login.status()).toBe(200);

  const { data } = await login.json();

  await page.addInitScript(token => {
    sessionStorage.setItem('clientflow_token', token);
  }, data.token);

  await page.setViewportSize({ width: 400, height: 800 });
  await page.goto(`${app}/dashboard`);

  const menu = page.getByRole('button', {
    name: 'Open navigation',
    exact: true,
  });

  const drawer = page.getByRole('dialog', {
    name: 'Mobile navigation',
  });

  const checkOverflow = async () => {
    await expect.poll(async () => {
      return page.evaluate(() =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth + 1
      );
    }).toBe(true);
  };

  await expect(menu).toBeVisible();
  await expect(drawer).not.toBeVisible();
  await checkOverflow();

  console.log('PASS: Mobile dashboard layout');

  await menu.click();
  await expect(drawer).toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');

  console.log('PASS: Hamburger opens navigation');

  await drawer.getByRole('button', {
    name: 'Close navigation',
  }).click();

  await expect(drawer).not.toBeVisible();
  await expect(menu).toBeFocused();

  console.log('PASS: Close button and focus restoration');

  await menu.click();
  await page.keyboard.press('Escape');
  await expect(drawer).not.toBeVisible();

  console.log('PASS: Escape closes navigation');

  await menu.click();
  await page.mouse.click(390, 400);
  await expect(drawer).not.toBeVisible();

  console.log('PASS: Outside click closes navigation');

  const routes = [
    ['Leads', '/leads'],
    ['Clients', '/clients'],
    ['Projects', '/projects'],
    ['Tasks', '/tasks'],
    ['Settings', '/settings'],
    ['Dashboard', '/dashboard'],
  ];

  for (const [label, path] of routes) {
    await menu.click();

    await drawer.getByRole('link', {
      name: label,
      exact: true,
    }).click();

    await expect(page).toHaveURL(`${app}${path}`);
    await expect(drawer).not.toBeVisible();
    await checkOverflow();

    console.log(`PASS: Mobile navigation - ${label}`);
  }

  await page.getByRole('button', {
    name: 'Global search',
    exact: true,
  }).click();

  const search = page.getByRole('dialog', {
    name: 'Global search',
  });

  await expect(search).toBeVisible();
  await expect(page.getByRole('textbox', {
    name: 'Search workspace',
  })).toBeVisible();

  await checkOverflow();
  await page.keyboard.press('Escape');
  await expect(search).not.toBeVisible();

  console.log('PASS: Mobile global search');

  await page.getByRole('button', {
    name: 'Notifications',
    exact: true,
  }).click();

  const notifications = page.getByRole('dialog', {
    name: 'Workspace notifications',
  });

  await expect(notifications).toBeVisible();
  await checkOverflow();
  await page.keyboard.press('Escape');
  await expect(notifications).not.toBeVisible();

  console.log('PASS: Mobile notifications');

  const sizes = [
    { width: 360, height: 800 },
    { width: 400, height: 544 },
    { width: 768, height: 1024 },
  ];

  for (const size of sizes) {
    await page.setViewportSize(size);
    await expect(menu).toBeVisible();

    for (const [label, path] of routes) {
      await page.goto(`${app}${path}`);
      await expect(menu).toBeVisible();
      await checkOverflow();

      console.log(
        `PASS: ${label} at ${size.width}x${size.height}`
      );
    }
  }

  await menu.click();
  await expect(drawer).toBeVisible();

  await page.setViewportSize({
    width: 1440,
    height: 900,
  });

  await expect(drawer).not.toBeVisible();
  await expect(menu).not.toBeVisible();

  await expect(page.getByRole('navigation', {
    name: 'Main navigation',
  })).toBeVisible();

  await checkOverflow();

  console.log('PASS: Desktop layout restoration');

  await page.setViewportSize({
    width: 400,
    height: 800,
  });

  await page.goto(`${app}/dashboard`);
  await expect(menu).toBeVisible();

  await page.screenshot({
    path: 'test-results/mobile-verified.png',
    fullPage: true,
  });

  expect(browserErrors).toEqual([]);

  console.log('PASS: No uncaught browser errors');
  console.log('MOBILE REGRESSION COMPLETED');
});