import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('Populated mobile tables and forms', async ({ page, request }) => {
  test.setTimeout(120000);

  const api = 'http://localhost:5001/api';
  const app = 'http://localhost:5174';
  const email = `mobile-data-${randomUUID()}@example.com`;
  const password = `Test-${randomUUID()}!`;

  const records: { path: string; id: string }[] = [];
  const browserErrors: string[] = [];
  const cleanupErrors: string[] = [];

  page.on('pageerror', error => {
    browserErrors.push(error.message);
  });

  const register = await request.post(`${api}/auth/register`, {
    data: {
      name: 'Mobile Data Test User',
      email,
      password,
    },
  });

  expect(register.status()).toBe(201);

  const login = await request.post(`${api}/auth/login`, {
    data: { email, password },
  });

  expect(login.status()).toBe(200);

  const { data } = await login.json();
  const token = data.token;

    const workspaceResponse = await request.get(
      `${api}/workspaces`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    )

    expect(workspaceResponse.status()).toBe(200)

    const workspaceItems =
      (await workspaceResponse.json()).data.items

    expect(workspaceItems).toHaveLength(1)
    expect(workspaceItems[0].role).toBe('ADMIN')

    const workspaceId = workspaceItems[0].id

    expect(workspaceId).toBeTruthy()


  const headers = {
    Authorization: `Bearer ${token}`,
        'X-Workspace-Id': workspaceId,
  };

  const createRecord = async (
    path: string,
    payload: Record<string, unknown>
  ) => {
    const response = await request.post(`${api}/${path}`, {
      headers,
      data: payload,
    });

    expect(response.status()).toBe(201);

    const result = await response.json();

    records.push({
      path,
      id: result.data.id,
    });

    return result.data;
  };

  const checkPageOverflow = async () => {
    await expect.poll(() =>
      page.evaluate(() =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth + 1
      )
    ).toBe(true);
  };

  try {
    await createRecord('leads', {
      name: 'Mobile Test Lead',
      company: 'Mobile Test Company',
      status: 'NEW',
      priority: 'HIGH',
      value: 25000,
    });

    const client = await createRecord('clients', {
      name: 'Mobile Test Client',
      company: 'Mobile Test Company',
      status: 'ACTIVE',
    });

    const project = await createRecord('projects', {
      name: 'Mobile Test Project',
      clientId: client.id,
      status: 'IN_PROGRESS',
      priority: 'HIGH',
      budget: 50000,
    });

    await createRecord('tasks', {
      title: 'Mobile Test Task',
      projectId: project.id,
      status: 'TO_DO',
      priority: 'HIGH',
    });

    console.log('PASS: Test records created');

    await page.addInitScript(value => {
      sessionStorage.setItem('clientflow_token', value);
    }, token);

    const modules = [
      { path: 'leads', name: 'Mobile Test Lead' },
      { path: 'clients', name: 'Mobile Test Client' },
      { path: 'projects', name: 'Mobile Test Project' },
      { path: 'tasks', name: 'Mobile Test Task' },
    ];

    const sizes = [
      { width: 360, height: 800 },
      { width: 400, height: 544 },
      { width: 768, height: 1024 },
    ];

    for (const size of sizes) {
      await page.setViewportSize(size);

      for (const module of modules) {
        await page.goto(`${app}/${module.path}`);

        const table = page.getByRole('table');

        await expect(table).toBeVisible();

        await expect(
          table.getByText(module.name, { exact: true })
        ).toBeVisible();

        await checkPageOverflow();

        const wrapper = table.locator('..');

        const dimensions = await wrapper.evaluate(element => ({
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          overflowX: getComputedStyle(element).overflowX,
        }));

        expect(dimensions.scrollWidth)
          .toBeGreaterThan(dimensions.clientWidth);

        expect(['auto', 'scroll'])
          .toContain(dimensions.overflowX);

        await wrapper.evaluate(element => {
          element.scrollLeft = element.scrollWidth;
        });

        await expect.poll(() =>
          wrapper.evaluate(element => element.scrollLeft)
        ).toBeGreaterThan(0);

        await checkPageOverflow();

        await wrapper.evaluate(element => {
          element.scrollLeft = 0;
        });

        console.log(
          `PASS: ${module.path} populated table at ` +
          `${size.width}x${size.height}`
        );
      }
    }

    await page.setViewportSize({
      width: 400,
      height: 544,
    });

    await page.goto(`${app}/leads`);

    await page.getByRole('button', {
      name: 'Add Lead',
      exact: true,
    }).click();

    const dialog = page.getByRole('dialog');

    await expect(dialog).toBeVisible();

    console.log('PASS: Mobile lead form opens');

    const bounds = await dialog.boundingBox();

    expect(bounds).not.toBeNull();

    if (!bounds) {
      throw new Error('Lead form bounds unavailable');
    }

    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(401);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(545);

    console.log('PASS: Lead form fits mobile viewport');

    await dialog.getByLabel(/Full Name/).fill('Mobile Draft Lead');

    await dialog.getByLabel('Email', {
      exact: true,
    }).fill('draft@example.com');

    await expect(dialog.getByLabel(/Full Name/))
      .toHaveValue('Mobile Draft Lead');

    console.log('PASS: Mobile form input works');

    const formDimensions = await dialog.evaluate(element => ({
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    }));

    expect(formDimensions.scrollHeight)
      .toBeGreaterThan(formDimensions.clientHeight);

    await dialog.evaluate(element => {
      element.scrollTop = element.scrollHeight;
    });

    await expect.poll(() =>
      dialog.evaluate(element => element.scrollTop)
    ).toBeGreaterThan(0);

    const submit = dialog.getByRole('button', {
      name: 'Create Lead',
      exact: true,
    });

    await expect(submit).toBeInViewport();

    console.log('PASS: Form scroll and submit button visibility');

    await page.screenshot({
      path: 'test-results/mobile-form-verified.png',
    });

    await dialog.getByRole('button', {
      name: 'Cancel',
      exact: true,
    }).click();

    await expect(dialog).not.toBeVisible();

    console.log('PASS: Mobile form cancel');

    await page.getByRole('button', {
      name: 'Add Lead',
      exact: true,
    }).click();

    await expect(dialog).toBeVisible();

    await expect(dialog.getByLabel(/Full Name/))
      .toHaveValue('');

    await dialog.getByRole('button', {
      name: 'Close form',
      exact: true,
    }).click();

    await expect(dialog).not.toBeVisible();

    console.log('PASS: Form reset and close');

    await checkPageOverflow();

    expect(browserErrors).toEqual([]);

    console.log('PASS: No uncaught browser errors');

  } finally {
    for (const record of [...records].reverse()) {
      try {
        const response = await request.delete(
          `${api}/${record.path}/${record.id}`,
          { headers }
        );

        if (![200, 204, 404].includes(response.status())) {
          cleanupErrors.push(
            `${record.path}: ${response.status()}`
          );
        }
      } catch (error) {
        cleanupErrors.push(String(error));
      }
    }

    console.log(`Cleanup errors: ${cleanupErrors.length}`);
    expect(cleanupErrors).toEqual([]);
  }

  console.log('POPULATED MOBILE REGRESSION COMPLETED');
});
