import type { Page } from "@playwright/test";

type Task = { name: string; startTime: number; duration: number };
type Observation = {
  data: { since: number; longest: number; tasks: Task[] };
  observer: PerformanceObserver;
  record: (entries: PerformanceEntry[]) => void;
};
type ObservedWindow = Window & { selectionObservation?: Observation };

/** Settle startup without selecting, drawing or otherwise warming a portrait. */
export async function beginSelectionObservation(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    const w = window as ObservedWindow;
    w.selectionObservation?.observer.disconnect();
    const since = performance.now();
    const data = { since, longest: 0, tasks: [] as Task[] };
    const record = (entries: PerformanceEntry[]) => {
      for (const entry of entries) {
        if (entry.startTime < since) continue;
        data.longest = Math.max(data.longest, entry.duration);
        if (data.tasks.length < 32)
          data.tasks.push({
            name: entry.name,
            startTime: entry.startTime,
            duration: entry.duration,
          });
      }
    };
    const observer = new PerformanceObserver((list) =>
      record(list.getEntries()),
    );
    w.selectionObservation = { data, observer, record };
    observer.observe({ type: "longtask" });
  });
}

export async function finishSelectionObservation(page: Page) {
  return page.evaluate(() => {
    const observation = (window as ObservedWindow).selectionObservation;
    if (!observation)
      throw new Error("First-selection observation was not started");
    observation.record(observation.observer.takeRecords());
    observation.observer.disconnect();
    return {
      ...observation.data,
      until: performance.now(),
    };
  });
}
