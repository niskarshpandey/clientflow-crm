import { execFileSync } from 'node:child_process'
import { test, expect } from './helpers/isolated-test'

test("Workspace search, notifications and filters", async ({ page, request, fixtures }) => {
  test.setTimeout(120000);

  const api = "http://localhost:5001/api";
  const frontend = "http://localhost:5174";


  const records: { path: string; id: string }[] = [];
  const browserErrors: string[] = [];

  let token = "";
  let workspaceId = ''

  page.on("pageerror", (error) => {
    browserErrors.push(error.message);
  });

  function passed(label: string) {
    console.log(`PASS: ${label}`);
  }

  async function createRecord(path: string, data: Record<string, unknown>) {
    const response = await request.post(`${api}/${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Workspace-Id': workspaceId,
      },
      data,
    });

    expect(response.status(), await response.text()).toBe(201);

    const body = await response.json();

    records.push({
      path,
      id: body.data.id,
    });

    return body.data;
  }

  try {
    const account = await fixtures.createUser(
      'workspace',
      'Workspace Browser User'
    );

    token = account.token;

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

    workspaceId = workspaceItems[0].id

    expect(workspaceId).toBeTruthy()


    expect(token).toBeTruthy();

    passed("Temporary account authenticated");

    await page.addInitScript(
      ({ token }) => {
        sessionStorage.setItem("clientflow_token", token);
      },
      { token },
    );

    await page.goto(`${frontend}/dashboard`);

    const notificationButton = page.getByRole("button", {
      name: "Notifications",
      exact: true,
    });

    const notificationDialog = page.getByRole("dialog", {
      name: "Workspace notifications",
    });

    await notificationButton.click();

    await expect(
      notificationDialog.getByText("No notifications here"),
    ).toBeVisible();

    passed("Empty notification state");

    await page.keyboard.press("Escape");

    await expect(notificationDialog).toHaveCount(0);

    passed("Notifications close with Escape");

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const future = new Date(today);
    future.setUTCDate(future.getUTCDate() + 2);

    const past = new Date(today);
    past.setUTCDate(past.getUTCDate() - 2);

    await createRecord("leads", {
      name: "Workspace Alpha Lead",
      status: "NEW",
      priority: "HIGH",
      value: 10000,
    });

    await createRecord("leads", {
      name: "Workspace Beta Lead",
      status: "QUALIFIED",
      priority: "LOW",
      value: 20000,
    });

    const client = await createRecord("clients", {
      name: "Workspace Alpha Client",
      company: "Workspace Company",
      status: "ACTIVE",
    });

    const projectA = await createRecord("projects", {
      name: "Workspace Alpha Project",
      clientId: client.id,
      status: "IN_PROGRESS",
      dueDate: future.toISOString(),
    });

    const projectB = await createRecord("projects", {
      name: "Workspace Beta Project",
      clientId: client.id,
      status: "IN_PROGRESS",
    });

    const taskA = await createRecord("tasks", {
      title: "Workspace Alpha Task",
      projectId: projectA.id,
      status: "TO_DO",
      priority: "HIGH",
      dueDate: future.toISOString(),
    });

    const taskB = await createRecord("tasks", {
      title: "Workspace Beta Task",
      projectId: projectB.id,
      status: "IN_PROGRESS",
      priority: "LOW",
      dueDate: past.toISOString(),
    });

    execFileSync(process.execPath, ['tests/helpers/scan-deadlines.cjs', workspaceId, account.id], { cwd: '../server' })
    passed("Temporary workspace records created");

    const searchButton = page.getByRole("button", {
      name: "Global search",
      exact: true,
    });

    await searchButton.click();

    const searchDialog = page.getByRole("dialog", {
      name: "Global search",
    });

    await expect(searchDialog).toBeVisible();

    passed("Global search opens");

    const searchInput = searchDialog.getByLabel("Search workspace");

    await searchInput.fill("Workspace Alpha");

    for (const name of [
      "Workspace Alpha Lead",
      "Workspace Alpha Client",
      "Workspace Alpha Project",
      "Workspace Alpha Task",
    ]) {
      await expect(searchDialog.getByText(name, { exact: true })).toBeVisible();

      passed(`Global search finds ${name}`);
    }

    await searchInput.fill("NonexistentWorkspaceRecord");

    await expect(
      searchDialog.getByText("No matching records found."),
    ).toBeVisible();

    passed("Global search empty result");

    await page.keyboard.press("Escape");

    await expect(searchDialog).toHaveCount(0);

    passed("Global search closes with Escape");

    await searchButton.click();

    await searchInput.fill("Workspace Alpha Lead");

    await searchDialog
      .getByText("Workspace Alpha Lead", { exact: true })
      .click();

    await expect(page).toHaveURL(/\/leads$/);
    await expect(searchDialog).toHaveCount(0);

    const editor = page.getByRole('dialog', { name: 'Edit Lead' })
    await expect(editor.getByLabel(/Full Name/)).toHaveValue('Workspace Alpha Lead')
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    passed("Global search opens the matching lead");

    await notificationButton.click();
    const alertFor = (id: string) => notificationDialog.getByRole('button').filter({ hasText: '#' + id.slice(0, 8) })
    await expect(alertFor(projectA.id)).toContainText('Project due soon')
    await expect(alertFor(taskA.id)).toContainText('Task due soon')
    await expect(alertFor(taskB.id)).toContainText('Task overdue')
    await expect(notificationDialog.getByText('Workspace Alpha Task')).toHaveCount(0)
    const refreshed = page.waitForResponse(r => r.url().includes('/notifications?limit=5') && r.ok())
    await notificationDialog.getByText('Refresh inbox').click()
    await refreshed
    await expect(alertFor(taskA.id)).toContainText('Task due soon')
    await alertFor(taskA.id).click()
    await expect(page).toHaveURL(/\/tasks$/)
    await expect(notificationDialog).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'Workspace Alpha Task' })).toBeVisible()
    await page.getByLabel('Close task details').click()
    await expect(page.getByText('Workspace Alpha Task', { exact: true })).toBeVisible()
    await expect(page.getByText('Workspace Beta Task', { exact: true })).toBeVisible()

    const projectFilter = page.getByRole("button", {
      name: "Filter by project",
    });

    await projectFilter.click();

    const projectSearch = page.getByRole("textbox", {
      name: /search projects/i,
    });

    await projectSearch.fill("Workspace Alpha Project");

    await page
      .getByRole("button", {
        name: /^Workspace Alpha Project/,
      })
      .click();

    await expect(projectFilter).toContainText("Workspace Alpha Project");

    await expect(
      page.getByText("Workspace Alpha Task", { exact: true }),
    ).toBeVisible();

    await expect(
      page.getByText("Workspace Beta Task", { exact: true }),
    ).toHaveCount(0);

    passed("Task project filter applies correctly");

    await projectFilter.click();

    await projectSearch.fill("NonexistentProject");

    await expect(
      page.getByText("No matching projects", { exact: true }),
    ).toBeVisible();

    passed("Project search empty result");

    await page.keyboard.press("Escape");

    await expect(projectSearch).toHaveCount(0);

    passed("Project dropdown closes with Escape");

    await page
      .getByRole("button", {
        name: "Clear Filters",
        exact: true,
      })
      .click();

    await expect(projectFilter).toContainText("All Projects");

    await expect(
      page.getByText("Workspace Beta Task", { exact: true }),
    ).toBeVisible();

    passed("Task Clear Filters restores all projects");

    await page.goto(`${frontend}/leads`);

    await expect(
      page.getByText("Workspace Alpha Lead", { exact: true }),
    ).toBeVisible();

    await expect(
      page.getByText("Workspace Beta Lead", { exact: true }),
    ).toBeVisible();

    const leadSearch = page.getByLabel("Search leads");
    const statusFilter = page.getByLabel("Filter by status");
    const priorityFilter = page.getByLabel("Filter by priority");
    const rowsFilter = page.getByLabel("Rows per page");

    await leadSearch.fill("Workspace Alpha");
    await statusFilter.selectOption("NEW");
    await priorityFilter.selectOption("HIGH");

    const alternateRows = await rowsFilter
      .locator("option")
      .evaluateAll((options) =>
        options
          .map((option) => (option as HTMLOptionElement).value)
          .find((value) => value !== "10" && value !== ""),
      );

    expect(alternateRows).toBeTruthy();

    await rowsFilter.selectOption(alternateRows!);

    await expect(
      page.getByText("Workspace Alpha Lead", { exact: true }),
    ).toBeVisible();

    await expect(
      page.getByText("Workspace Beta Lead", { exact: true }),
    ).toHaveCount(0);

    passed("Combined lead filters work");

    await page
      .getByRole("button", {
        name: "Clear Filters",
        exact: true,
      })
      .click();

    await expect(leadSearch).toHaveValue("");
    await expect(statusFilter).toHaveValue("");
    await expect(priorityFilter).toHaveValue("");
    await expect(rowsFilter).toHaveValue("10");

    passed("All lead filter controls reset");

    await expect(
      page.getByText("Workspace Alpha Lead", { exact: true }),
    ).toBeVisible();

    await expect(
      page.getByText("Workspace Beta Lead", { exact: true }),
    ).toBeVisible();

    passed("Lead Clear Filters restores all records");

    await page.screenshot({
      path: "test-results/workspace-verified.png",
      fullPage: true,
    });

    expect(browserErrors).toEqual([]);

    passed("No uncaught browser JavaScript errors");

    console.log("ALL WORKSPACE BROWSER CHECKS PASSED");
  } finally {
    const cleanupErrors: string[] = [];

    for (const record of records.reverse()) {
      try {
        const response = await request.delete(
          `${api}/${record.path}/${record.id}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
        'X-Workspace-Id': workspaceId,
            },
          },
        );

        if (!response.ok()) {
          cleanupErrors.push(`${record.path}/${record.id}`);
        }
      } catch {
        cleanupErrors.push(`${record.path}/${record.id}`);
      }
    }

    console.log(`CLEANUP ERRORS: ${cleanupErrors.length}`);

    expect(cleanupErrors).toEqual([]);
  }
});
