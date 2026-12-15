import type { Page } from "@playwright/test";
export function productionJourney(
  page: Page,
  options?: { capture?: string; onCaptureError?: (error: unknown) => void },
): Promise<void>;
