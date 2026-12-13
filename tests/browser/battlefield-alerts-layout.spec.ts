import { expect, test } from "@playwright/test";

// #675: the supply, attack and Base Blast alerts sat in the sidebar's minimap
// panel and joined its layout once they showed text, so each one made the
// panel ~24px taller, squeezed the production grid and moved "Select combat
// units". The alerts now overlay the battlefield: showing any of them leaves
// the command panel exactly where it was, and they stay readable without
// covering another control. Only the attack alert's own button takes the
// pointer (#752); the rest of the stack stays click-through.

/** Realistic, long texts for each alert (see the alert modules for formats). */
const TEXT = {
  "supply-alert": "Healing crate contested · expires 0:42",
  "attack-alert": "Troop Transport under attack · north-east of HQ",
  "base-blast-alert":
    "Enemy Base Blast in 9 s: leave the zone, 7 tiles around its headquarters.",
} as const;
type AlertId = keyof typeof TEXT;
const CASES: AlertId[][] = [
  ["supply-alert"],
  ["supply-alert", "attack-alert"],
  ["supply-alert", "attack-alert", "base-blast-alert"],
];
/** Command panel parts that must not move or resize when an alert shows. */
const PANEL = [
  ".minimap-panel",
  "#minimap",
  "#select-army",
  "#select-idle-combat",
  "#queue",
  "#production-group-body-buildings",
];
/** Battlefield controls an alert must never cover. */
const CONTROLS = [
  "#home",
  ".battlefield-info",
  ...Array.from({ length: 9 }, (_, i) => `#control-group-${i + 1}`),
];
const MIN_ALERT_FONT_PX = 12;

test("battlefield alerts overlay without moving the command panel (#675)", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  for (const id of Object.keys(TEXT)) {
    await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
    await expect(page.locator(`.battlefield-alerts > #${id}`)).toHaveCount(1);
  }
  await page.locator("#production-group-toggle-buildings").click();
  await expect(page.locator("#build-iron-dome")).toBeVisible();

  const results = await page.evaluate(
    ({ CASES, TEXT, PANEL, CONTROLS }) => {
      type Box = { left: number; top: number; right: number; bottom: number };
      const box = (element: Element): Box => {
        const r = element.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      };
      // Every control group on show, as with nine groups bound.
      const bar = document.getElementById("control-groups")!;
      bar.hidden = false;
      for (const button of bar.querySelectorAll<HTMLElement>("button")) {
        button.hidden = false;
        button.querySelector("strong")!.textContent = "12";
      }
      const ids = Object.keys(TEXT) as (keyof typeof TEXT)[];
      // Measured synchronously, so no game frame rewrites the texts between.
      const show = (shown: string[]) => {
        for (const id of ids) {
          const element = document.getElementById(id)!;
          element.textContent = shown.includes(id) ? TEXT[id] : "";
          // The attack alert's text is the button that jumps there (#752).
          if (id !== "attack-alert" || !element.textContent) continue;
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = element.textContent;
          element.replaceChildren(button);
        }
      };
      const panel = () =>
        Object.fromEntries(
          PANEL.map((selector) => {
            const element = document.querySelector<HTMLElement>(selector)!;
            return [
              selector,
              { ...box(element), clientHeight: element.clientHeight },
            ];
          }),
        );
      show([]);
      const before = panel();
      const battlefield = box(document.querySelector(".battlefield")!);
      const sidebar = box(document.querySelector(".sidebar")!);
      const controls = CONTROLS.map((selector) => ({
        selector,
        box: box(document.querySelector(selector)!),
      }));
      const out = CASES.map((shown) => {
        show(shown);
        const alerts = shown.map((id) => {
          const element = document.getElementById(id)!;
          const b = box(element);
          // What is painted under the alert: only the battlefield canvas.
          const under = new Set<string>();
          for (const fx of [0.05, 0.5, 0.95])
            for (const fy of [0.15, 0.85]) {
              const x = b.left + (b.right - b.left) * fx;
              const y = b.top + (b.bottom - b.top) * fy;
              for (const node of document.elementsFromPoint(x, y)) {
                if (element.contains(node) || node.contains(element)) continue;
                if (node.closest("#game")) continue;
                under.add(
                  node.id ? `#${node.id}` : `${node.tagName}.${node.className}`,
                );
              }
            }
          const style = getComputedStyle(element);
          return {
            id,
            box: b,
            fontPx: parseFloat(style.fontSize),
            pointerEvents: style.pointerEvents,
            buttonPointerEvents: element.firstElementChild
              ? getComputedStyle(element.firstElementChild).pointerEvents
              : null,
            under: [...under],
          };
        });
        const after = panel();
        show([]);
        return { shown, after, alerts };
      });
      return { before, battlefield, sidebar, controls, out };
    },
    { CASES, TEXT, PANEL, CONTROLS },
  );

  const intersects = (
    a: { left: number; top: number; right: number; bottom: number },
    b: { left: number; top: number; right: number; bottom: number },
  ) =>
    a.left < b.right &&
    b.left < a.right &&
    a.top < b.bottom &&
    b.top < a.bottom;

  for (const { shown, after, alerts } of results.out) {
    const label = shown.join(" + ");
    // The command panel keeps every box exactly where it was.
    for (const selector of PANEL) {
      const was = results.before[selector]!,
        now = after[selector]!;
      for (const key of [
        "left",
        "top",
        "right",
        "bottom",
        "clientHeight",
      ] as const)
        expect(now[key], `${label}: ${selector} ${key}`).toBeCloseTo(
          was[key],
          0,
        );
    }
    for (const alert of alerts) {
      const name = `${label}: #${alert.id}`;
      // On the battlefield, clear of the command panel and readable.
      expect(alert.box.left, name).toBeGreaterThanOrEqual(
        results.battlefield.left,
      );
      expect(alert.box.top, name).toBeGreaterThanOrEqual(
        results.battlefield.top,
      );
      expect(alert.box.right, name).toBeLessThanOrEqual(
        Math.min(results.battlefield.right, results.sidebar.left),
      );
      expect(alert.box.bottom, name).toBeLessThanOrEqual(
        results.battlefield.bottom,
      );
      expect(alert.fontPx, name).toBeGreaterThanOrEqual(MIN_ALERT_FONT_PX);
      expect(alert.pointerEvents, name).toBe("none");
      expect(alert.buttonPointerEvents, name).toBe(
        alert.id === "attack-alert" ? "auto" : null,
      );
      expect(alert.under, name).toEqual([]);
      for (const control of results.controls)
        expect(
          intersects(alert.box, control.box),
          `${name} covers ${control.selector}`,
        ).toBe(false);
      for (const other of alerts)
        if (other.id !== alert.id)
          expect(
            intersects(alert.box, other.box),
            `${name} overlaps #${other.id}`,
          ).toBe(false);
    }
  }
});
