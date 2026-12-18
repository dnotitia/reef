import { vi } from "vitest";

export interface RecordedSpan {
  name: string;
  attributes: Record<string, unknown>;
  setAttribute: ReturnType<typeof vi.fn>;
  recordException: ReturnType<typeof vi.fn>;
  setStatus: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
}

export const spans: RecordedSpan[] = [];

export function recordingOpenTelemetryApi() {
  return {
    SpanStatusCode: { ERROR: 2, OK: 1, UNSET: 0 },
    trace: {
      getTracer: () => ({
        startActiveSpan: vi.fn(
          async (
            name: string,
            callback: (span: RecordedSpan) => Promise<unknown>,
          ) => {
            const span: RecordedSpan = {
              name,
              attributes: {},
              setAttribute: vi.fn((key: string, value: unknown) => {
                span.attributes[key] = value;
              }),
              recordException: vi.fn(),
              setStatus: vi.fn(),
              end: vi.fn(),
            };
            spans.push(span);
            return callback(span);
          },
        ),
      }),
    },
  };
}
