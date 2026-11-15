import {
  errors,
  expect,
  test,
  type Locator,
  type Page,
} from "@playwright/test";
import { clickMatchControl } from "./match-controls";

async function fixture(page: Page) {
  await page.setContent(`
    <button id="produce">Produce</button><output id="count">0</output>
    <div id="result" hidden style="position:fixed;inset:0;background:white">Complete</div>
    <div id="obstruction" hidden style="position:fixed;inset:0;background:white">Unexpected overlay</div>
    <script>
      document.querySelector('#produce').addEventListener('click', event => {
        const count = document.querySelector('#count');
        count.textContent = String(Number(count.textContent) + 1);
        count.dataset.trusted = String(event.isTrusted);
      });
    </script>
  `);
  return {
    button: page.locator("#produce"),
    result: page.locator("#result"),
    count: page.locator("#count"),
  };
}

/** Reproduce a UI transition after a true availability read, before click(). */
function transitionAfterRead(
  button: Locator,
  transition: () => Promise<void>,
): Pick<Locator, "isEnabled" | "click"> {
  let first = true;
  return {
    async isEnabled() {
      const enabled = await button.isEnabled();
      if (first) {
        first = false;
        expect(enabled).toBe(true);
        await transition();
      }
      return enabled;
    },
    click: (options) => button.click(options),
  };
}

test("autoplay skips a control disabled after the availability read", async ({
  page,
}) => {
  const { button, result, count } = await fixture(page);
  const control = transitionAfterRead(button, async () => {
    await button.evaluate((node) => {
      (node as HTMLButtonElement).disabled = true;
    });
  });
  expect(await clickMatchControl(control, result)).toBe(false);
  await expect(count).toHaveText("0");
  await expect(result).toBeHidden();
});

test("autoplay stops when the result overlay appears before its click", async ({
  page,
}) => {
  const { button, result, count } = await fixture(page);
  const control = transitionAfterRead(button, async () => {
    await result.evaluate((node) => {
      (node as HTMLElement).hidden = false;
    });
  });
  expect(await clickMatchControl(control, result)).toBe(false);
  await expect(button).toBeEnabled();
  await expect(result).toBeVisible();
  await expect(count).toHaveText("0");
});

test("autoplay still fails for an unexpected obstruction", async ({ page }) => {
  const { button, result, count } = await fixture(page);
  const control = transitionAfterRead(button, async () => {
    await page.locator("#obstruction").evaluate((node) => {
      (node as HTMLElement).hidden = false;
    });
  });
  await expect(clickMatchControl(control, result)).rejects.toBeInstanceOf(
    errors.TimeoutError,
  );
  await expect(button).toBeEnabled();
  await expect(result).toBeHidden();
  await expect(count).toHaveText("0");
});

test("autoplay waits for a finite layout transition before one trusted click", async ({
  page,
}) => {
  const { button, result, count } = await fixture(page);
  await button.evaluate((node) => {
    node.animate(
      [{ transform: "translateX(0px)" }, { transform: "translateX(160px)" }],
      { duration: 3000, easing: "linear", fill: "forwards" },
    );
  });
  expect(await clickMatchControl(button, result)).toBe(true);
  await expect(count).toHaveText("1");
  await expect(count).toHaveAttribute("data-trusted", "true");
  await expect(result).toBeHidden();
});
