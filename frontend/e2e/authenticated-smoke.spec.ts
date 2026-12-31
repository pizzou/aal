import { readFile, stat } from "node:fs/promises";
import { test, expect } from "@playwright/test";

type PlaywrightRuntimeGlobal = typeof globalThis & {
  process?: {
    env?: Record<string, string | undefined>;
  };
};

const env = (globalThis as PlaywrightRuntimeGlobal).process?.env ?? {};
const email = env.E2E_USER_EMAIL;
const password = env.E2E_USER_PASSWORD;

test.describe("AAL authenticated smoke", () => {
  test.skip(
    !email || !password,
    "Set E2E_USER_EMAIL and E2E_USER_PASSWORD for authenticated acceptance tests",
  );

  test("login, dashboard and core modules", async ({ page }) => {
    test.setTimeout(180_000);
    const malformedShipmentRequests: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (/\/api\/shipments\/(?:undefined|null)(?:\/|\?|$)/i.test(url)) {
        malformedShipmentRequests.push(url);
      }
    });

    await page.goto("/login");
    await page.getByLabel(/email/i).fill(email!);
    await page.getByLabel(/password/i).fill(password!);
    const started = Date.now();
    await page.getByRole("button", { name: "Continue" }).click();

    // Wait for the asynchronous challenge or redirect before deciding which flow to test.
    const code = page.getByLabel("Email verification code");
    await expect.poll(async () =>
      (await code.isVisible()) || page.url().includes("/aal-control-tower"),
      { timeout: 70000 },
    ).toBe(true);
    if (await code.isVisible()) {
      let otp = env.E2E_OTP;
      const file = env.E2E_OTP_FILE;
      test.skip(!otp && !file, "Provide a test OTP or a local test mailbox file");
      if (file) {
        await expect(page.getByText(/Verification email accepted for sending/i)).toBeVisible({ timeout: 40000 });
        await expect.poll(async () => {
          try {
            if ((await stat(file)).mtimeMs < started) return false;
            otp = (await readFile(file, "utf8")).trim();
            return /^\d{6}$/.test(otp);
          } catch {
            return false;
          }
        }, { timeout: 40000 }).toBe(true);
      }
      await code.fill(otp!);
      await page.getByRole("button", { name: /Verify & Enter/i }).click();
    }

    await page.waitForURL(/\/aal-control-tower/);
    await expect(page.locator("body")).not.toContainText(
      "Request failed with status 403",
    );
    await expect(page.locator("body")).not.toContainText(
      "Request failed with status 401",
    );

    for (const route of [
      "/aal-control-tower",
      "/commercial?tab=customers",
      "/shipments",
      "/deliveries",
      "/payments",
      "/billing/setup",
      "/billing/hardening",
      "/finance/supplier-bills",
      "/finance/income-allocation",
      "/finance/profit-allocation",
      "/finance/ledger-export",
      "/legacy-import",
      "/operations",
      "/mobile-ops",
      "/documents",
      "/customers",
      "/commercial",
      "/billing",
      "/reports",
      "/audit",
      "/dispatch",
      "/trips",
      "/fleet",
      "/warehouse-ops",
      "/warehouses",
      "/inventory/invalid-e2e-id",
      "/exceptions",
      "/settings",
      "/users",
      "/air-cargo",
      "/air-cargo/bookings",
      "/air-cargo/integrations",
      "/multimodal",
      "/ocean",
      "/road",
      "/rail",
      "/new-shipment",
    ]) {
      const response = await page.goto(route);
      expect(response?.ok(), route).toBe(true);
      await expect(page.getByRole("main").first()).toBeVisible();
      await expect(page).not.toHaveURL(/\/login/);
      if (route === "/settings") {
        const toggle = page.locator(".nav-tools button").first();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
      }
      await expect(page.locator("body")).not.toContainText(
        "Request failed with status 403",
      );
      await expect(page.locator("body")).not.toContainText(
        "Request failed with status 401",
      );
    }

    expect(
      malformedShipmentRequests,
      "A dashboard page must never request a shipment using an undefined/null ID",
    ).toEqual([]);
  });
});
