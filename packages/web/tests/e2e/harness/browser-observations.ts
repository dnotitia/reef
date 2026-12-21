import {
  type Locator,
  type Page,
  type Request,
  expect,
} from "@playwright/test";

/** Wait for a rendered frame and the following layout/observer delivery. */
export async function waitForPaint(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/**
 * Collect uncaught page errors. The production build reports a hydration
 * mismatch only here, as a minified React error such as #418, and logs nothing
 * to the console.
 */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/** Measure Chromium's real CLS after fonts and rendered layout have settled. */
export async function cumulativeLayoutShift(page: Page): Promise<number> {
  return page.evaluate(async () => {
    await document.fonts.ready;
    let value = 0;
    const collect = (entries: PerformanceEntry[]) => {
      for (const entry of entries) {
        const shift = entry as PerformanceEntry & {
          hadRecentInput: boolean;
          value: number;
        };
        if (!shift.hadRecentInput) value += shift.value;
      }
    };
    const observer = new PerformanceObserver((list) =>
      collect(list.getEntries()),
    );
    observer.observe({ type: "layout-shift", buffered: true });
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    collect(observer.takeRecords());
    observer.disconnect();
    return value;
  });
}

const requestsInFlight = new WeakMap<Page, Set<Request>>();

/** Install the fake clock and track Route Handler calls still waiting for a
 * response, which app timeouts such as `AbortSignal.timeout` could abort on
 * the fake clock. Call it before the first navigation. A response settles a
 * call even if the app never reads the body.
 */
export async function installClock(
  page: Page,
  options?: Parameters<Page["clock"]["install"]>[0],
): Promise<void> {
  const inFlight = new Set<Request>();
  const settle = (request: Request) => inFlight.delete(request);
  page.on("request", (request) => {
    if (
      request.resourceType() === "fetch" &&
      new URL(request.url()).pathname.startsWith("/api/")
    ) {
      inFlight.add(request);
    }
  });
  page.on("response", (response) => settle(response.request()));
  page.on("requestfinished", settle);
  page.on("requestfailed", settle);
  requestsInFlight.set(page, inFlight);
  await page.clock.install(options);
}

/** Advance real query retry callbacks while awaiting the observable error UI.
 * Time moves only while no request is in flight, so a fake timeout never
 * aborts a slow but healthy request.
 */
export async function advanceQueryRetries(
  page: Page,
  error: Locator,
): Promise<void> {
  const inFlight = requestsInFlight.get(page);
  if (!inFlight) {
    throw new Error("Call installClock before advancing query retries");
  }
  await expect
    .poll(
      async () => {
        if (inFlight.size === 0) await page.clock.fastForward(1_000);
        return error.isVisible();
      },
      { message: "query retries reach the error surface", intervals: [0] },
    )
    .toBe(true);
}

/** Include the frame immediately preceding the first contentful paint and all later frames. */
export function framesAtFirstContentfulPaint<T extends { time: number }>(
  frames: T[],
  paintTime: number | undefined,
): T[] {
  if (
    typeof paintTime !== "number" ||
    !Number.isFinite(paintTime) ||
    paintTime <= 0
  ) {
    throw new Error("First contentful paintTime is unavailable or invalid");
  }
  const firstAtOrAfter = frames.findIndex((frame) => frame.time >= paintTime);
  if (firstAtOrAfter < 0) {
    throw new Error(
      "No animation frame was observed at or after first contentful paint",
    );
  }
  return frames.slice(Math.max(0, firstAtOrAfter - 1));
}
