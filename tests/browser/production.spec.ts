import { expect, test } from "@playwright/test";
import { productionJourney } from "../../scripts/maintainer/production-journey.mjs";

test("the built game renders and accepts native selection, orders and production", async ({
  page,
  request,
}, info) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await request.get("/build-info.json", { timeout: 60000 });
  expect(response.ok()).toBe(true);
  const build = await response.json();
  expect(build.revision).toMatch(/^[a-f0-9]{40}$/);
  if (process.env.BAC_EXPECTED_REVISION)
    expect(build.revision).toBe(process.env.BAC_EXPECTED_REVISION);
  await page.goto("/");
  await productionJourney(page);
  await page.screenshot({ path: info.outputPath("production-controls.png") });
  expect(errors).toEqual([]);
});
