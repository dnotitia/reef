import { z } from "zod";
import { ControlPlaneError, SchemaValidationError } from "../../../errors";
import {
  ControlPlaneBlockedReasonEnum,
  ControlPlaneIdSchema,
  ControlPlaneInstallationSchema,
  type ControlPlaneInstallation,
} from "../../../schemas/controlPlane";
import { observe, type ObserveFields } from "../../../observability";
import { withSpan } from "../core/tracing";
import {
  controlPlaneError,
  errorObserveFields,
  normalizeControlPlaneBaseUrl,
  requestControlPlaneJson,
  validateControlPlaneRequestPolicy,
  validateControlPlaneTokenSource,
  type ControlPlaneRequestPolicy,
  type ControlPlaneTokenSource,
} from "./http";

const OPERATION = "app.installations.get";

export interface AkbAppInstallationReaderConfig {
  baseUrl: string;
  appToken: ControlPlaneTokenSource;
  fetch?: typeof fetch;
  requestPolicy?: ControlPlaneRequestPolicy;
}

export interface AkbAppInstallationReader {
  readonly getInstallation: (
    vaultId: string,
  ) => Promise<ControlPlaneInstallation>;
}

/*
 * These are private wire schemas. They accept future AKB fields, while every
 * field that crosses the public boundary is named explicitly in the mapper
 * below. In particular, checkpoint/error/resource/replay fields stay private.
 */
const WireReleaseReferenceSchema = z.looseObject({
  id: ControlPlaneIdSchema.nullable().optional(),
  version: z.string().nullable().optional(),
});

const WireGrantSchema = z.looseObject({
  generation: z.number().int().nonnegative(),
  status: z.enum(["active", "revoked"]),
  capabilities: z.array(z.string()),
});

const WireObservedSchema = z.looseObject({
  generation: z.number().int().nonnegative(),
  observed_at: z.string().nullable().optional(),
  release: WireReleaseReferenceSchema.nullable().optional(),
  schema_fingerprint: z.string().nullable().optional(),
  grant_generation: z.number().int().nonnegative().nullable().optional(),
  // Validated as opaque private data; neither field is projected.
  checkpoint: z.unknown().optional(),
  recent_error: z.unknown().nullable().optional(),
});

const WireDriftStatusSchema = z.enum(["in_sync", "mismatch", "unknown"]);

const WireReleaseDriftSchema = z.looseObject({
  status: WireDriftStatusSchema,
  desired: z.string().nullable().optional(),
  observed: z.string().nullable().optional(),
});

const WireSchemaDriftSchema = z.looseObject({
  status: WireDriftStatusSchema,
  expected: z.string().min(1).nullable().optional(),
  observed: z.string().min(1).nullable().optional(),
});

const WireGrantDriftSchema = z.looseObject({
  status: WireDriftStatusSchema,
  desired_generation: z.number().int().nonnegative().nullable().optional(),
  observed_generation: z.number().int().nonnegative().nullable().optional(),
});

const WireDriftSchema = z.looseObject({
  release: WireReleaseDriftSchema,
  schema: WireSchemaDriftSchema,
  grant: WireGrantDriftSchema,
  overall: z.enum(["in_sync", "drifted", "unknown"]),
  reasons: z.array(z.string()),
  unknown_dimensions: z.array(z.string()),
});

const WireInstallationSchema = z.looseObject({
  installation_id: ControlPlaneIdSchema,
  app_id: ControlPlaneIdSchema,
  vault_id: ControlPlaneIdSchema,
  lifecycle: z.enum([
    "installing",
    "active",
    "upgrading",
    "blocked",
    "uninstalled",
  ]),
  blocked_reason: z.unknown().optional(),
  desired_release: WireReleaseReferenceSchema.nullable().optional(),
  current_release: WireReleaseReferenceSchema.nullable().optional(),
  observed: WireObservedSchema.nullable().optional(),
  desired_grant_generation: z.number().int().nonnegative().optional(),
  latest_grant: WireGrantSchema.nullable().optional(),
  active_grant: WireGrantSchema.nullable().optional(),
  // Accepted and intentionally ignored opaque AKB fields.
  owned_resources: z.unknown().optional(),
  checkpoint: z.unknown().optional(),
  recent_error: z.unknown().nullable().optional(),
  drift: WireDriftSchema.nullable().optional(),
  drift_classification: WireDriftSchema.nullable().optional(),
  command_status: z.unknown().nullable().optional(),
  replayed: z.unknown().nullable().optional(),
  created_at: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
});

type WireInstallation = z.infer<typeof WireInstallationSchema>;
type WireReleaseReference = z.infer<typeof WireReleaseReferenceSchema>;
type WireGrant = z.infer<typeof WireGrantSchema>;
type WireObserved = z.infer<typeof WireObservedSchema>;
type WireDrift = z.infer<typeof WireDriftSchema>;

function parseVaultId(vaultId: string): string {
  const parsed = ControlPlaneIdSchema.safeParse(vaultId);
  if (parsed.success) return parsed.data;
  throw new SchemaValidationError({
    field: "vaultId",
    clientValidated: true,
    issues: ["vaultId must be a UUID"],
  });
}

function invalidResponse(upstreamStatus: number): ControlPlaneError {
  return controlPlaneError(OPERATION, {
    category: "invalid_response",
    upstreamStatus,
    httpStatus: 502,
    retryable: true,
    upstreamCode: "invalid_response",
  });
}

function mapReleaseReference(
  value: WireReleaseReference | null | undefined,
): ControlPlaneInstallation["desiredRelease"] {
  if (value === null || value === undefined) return value;
  return {
    id: value.id,
    version: value.version,
  };
}

function mapGrant(
  value: WireGrant | null | undefined,
): ControlPlaneInstallation["latestGrant"] {
  if (value === null || value === undefined) return value;
  return {
    generation: value.generation,
    status: value.status,
    capabilities: value.capabilities,
  };
}

function mapObserved(
  value: WireObserved | null | undefined,
): ControlPlaneInstallation["observed"] {
  if (value === null || value === undefined) return value;
  return {
    generation: value.generation,
    observedAt: value.observed_at,
    release: mapReleaseReference(value.release),
    schemaFingerprint: value.schema_fingerprint,
    grantGeneration: value.grant_generation,
  };
}

const DRIFT_REASONS = new Set([
  "release_mismatch",
  "schema_mismatch",
  "grant_mismatch",
]);
const UNKNOWN_DIMENSIONS = new Set(["release", "schema", "grant"]);

function mapDriftReasons(
  values: string[],
): ("release_mismatch" | "schema_mismatch" | "grant_mismatch")[] {
  return [...new Set(values.filter((value) => DRIFT_REASONS.has(value)))].slice(
    0,
    3,
  ) as ("release_mismatch" | "schema_mismatch" | "grant_mismatch")[];
}

function mapUnknownDimensions(
  values: string[],
): ("release" | "schema" | "grant")[] {
  return [
    ...new Set(values.filter((value) => UNKNOWN_DIMENSIONS.has(value))),
  ].slice(0, 3) as ("release" | "schema" | "grant")[];
}

function mapBlockedReason(
  value: unknown,
): ControlPlaneInstallation["blockedReason"] {
  if (value === undefined || value === null) return value;
  const parsed = ControlPlaneBlockedReasonEnum.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function mapDrift(
  value: WireDrift | null | undefined,
): ControlPlaneInstallation["drift"] {
  if (value === null || value === undefined) return value;
  return {
    release: {
      status: value.release.status,
      desired:
        value.release.desired == null
          ? value.release.desired
          : { version: value.release.desired },
      observed:
        value.release.observed == null
          ? value.release.observed
          : { version: value.release.observed },
    },
    schema: {
      status: value.schema.status,
      expected: value.schema.expected,
      observed: value.schema.observed,
    },
    grant: {
      status: value.grant.status,
      desiredGeneration: value.grant.desired_generation,
      observedGeneration: value.grant.observed_generation,
    },
    overall: value.overall,
    reasons: mapDriftReasons(value.reasons),
    unknownDimensions: mapUnknownDimensions(value.unknown_dimensions),
  };
}

function mapInstallation(value: WireInstallation): ControlPlaneInstallation {
  return ControlPlaneInstallationSchema.parse({
    installationId: value.installation_id,
    appId: value.app_id,
    vaultId: value.vault_id,
    lifecycle: value.lifecycle,
    blockedReason: mapBlockedReason(value.blocked_reason),
    desiredRelease: mapReleaseReference(value.desired_release),
    currentRelease: mapReleaseReference(value.current_release),
    observed: mapObserved(value.observed),
    desiredGrantGeneration: value.desired_grant_generation,
    latestGrant: mapGrant(value.latest_grant),
    activeGrant: mapGrant(value.active_grant),
    drift: mapDrift(value.drift),
    driftClassification: mapDrift(value.drift_classification),
  });
}

/** Parse and project an AKB installation response without exposing private wire fields. */
export function parseControlPlaneInstallation(
  value: unknown,
): ControlPlaneInstallation {
  const wire = WireInstallationSchema.safeParse(value);
  if (!wire.success) {
    throw new SchemaValidationError({
      issues: ["AKB installation response did not match the expected shape"],
    });
  }
  return mapInstallation(wire.data);
}

async function requestInstallation(
  baseUrl: string,
  tokenSource: ControlPlaneTokenSource,
  requestFetch: typeof fetch,
  policy: ControlPlaneRequestPolicy,
  vaultId: string,
): Promise<ControlPlaneInstallation> {
  const { status, body } = await requestControlPlaneJson({
    baseUrl,
    tokenSource,
    requestFetch,
    policy,
    operation: OPERATION,
    path: `/app/installations/${encodeURIComponent(vaultId)}`,
    init: { method: "GET" },
    acceptedStatuses: [200],
    missingTokenCode: "missing_app_token",
  });
  const wire = WireInstallationSchema.safeParse(body);
  if (!wire.success) throw invalidResponse(status);
  try {
    return mapInstallation(wire.data);
  } catch {
    throw invalidResponse(status);
  }
}

export function createAkbAppInstallationReader(
  config: AkbAppInstallationReaderConfig,
): AkbAppInstallationReader {
  const baseUrl = normalizeControlPlaneBaseUrl(config.baseUrl);
  validateControlPlaneTokenSource(config.appToken);
  const policy = validateControlPlaneRequestPolicy(config.requestPolicy);
  const requestFetch = config.fetch ?? fetch;

  return Object.freeze({
    async getInstallation(vaultId: string): Promise<ControlPlaneInstallation> {
      const parsedVaultId = parseVaultId(vaultId);
      return withSpan(
        `akb.control_plane.${OPERATION}`,
        {
          "control_plane.operation": OPERATION,
          "control_plane.actor_mode": "app",
        },
        async (span) => {
          const startedAt = Date.now();
          let fields: ObserveFields = {};
          let level: "info" | "warn" = "info";
          try {
            const result = await requestInstallation(
              baseUrl,
              config.appToken,
              requestFetch,
              policy,
              parsedVaultId,
            );
            fields = {
              "control_plane.upstream_status": 200,
              "control_plane.retryable": false,
              "control_plane.lifecycle": result.lifecycle,
            };
            return result;
          } catch (caught) {
            const error =
              caught instanceof ControlPlaneError
                ? caught
                : invalidResponse(200);
            fields = errorObserveFields(error);
            level = "warn";
            throw error;
          } finally {
            observe(
              span,
              {
                "control_plane.operation": OPERATION,
                "control_plane.actor_mode": "app",
                ...fields,
                "control_plane.duration_ms": Date.now() - startedAt,
              },
              "akb control-plane operation",
              { level },
            );
          }
        },
      );
    },
  });
}
