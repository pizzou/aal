import { expect, test, type Page } from "@playwright/test";

async function mockSession(page: Page, role: string) {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        tenantId: "operations-test-tenant",
        userId: "operations-test-user",
        role,
      },
    }),
  );
}

test("operations shows live summary after retry on a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSession(page, "OPERATIONS");
  let requests = 0;
  await page.route("**/api/operations/exceptions/summary", (route) => {
    requests += 1;
    return requests === 1
      ? route.fulfill({ status: 500, json: { message: "Temporary failure" } })
      : route.fulfill({ json: { open: 14, critical: 2, unassigned: 5 } });
  });

  await page.goto("/operations");
  const queue = page.getByRole("region", { name: "Open exceptions" });
  await expect(queue.getByRole("status")).toContainText("temporarily unavailable");
  await expect(page.getByRole("link", { name: /road dispatch/i })).toBeVisible();
  await queue.getByRole("button", { name: "Retry" }).click();
  await expect(queue.getByRole("status")).toContainText("14 open");
  await expect(queue.getByRole("status")).toContainText("2 critical");
  await expect(queue.getByRole("status")).toContainText("5 unassigned");
  await expect(queue.getByRole("link", { name: "Review incidents" })).toHaveAttribute("href", "/exceptions");
});

test("warehouse users see warehouse tools without requesting the exception summary", async ({ page }) => {
  await mockSession(page, "WAREHOUSE");
  const summaryRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/operations/exceptions/summary")) {
      summaryRequests.push(request.url());
    }
  });
  await page.goto("/operations");
  await expect(page.getByRole("link", { name: /warehouses & inventory/i })).toBeVisible();
  await expect(page.getByRole("region", { name: "Open exceptions" })).toHaveCount(0);
  expect(summaryRequests).toEqual([]);
});
