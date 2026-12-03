import type { ServerProviderModel } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import {
  buildServerProvider,
  providerModelsFromSettings,
  type ProviderProbeResult,
  type ServerProviderDraft,
} from "@t3tools/provider-core/server/snapshotProbe";

import type { MirtSettings } from "../settings.ts";
import type { MirtApi } from "./api.ts";
import type { MirtAgentInfo } from "./protocol.ts";

const MIRT_PRESENTATION = {
  displayName: "Mirt",
  showInteractionModeToggle: false,
  // mirtd runs every task under one permission mode configured on its host.
  supportedRuntimeModes: ["full-access"],
  supportsConversationRollback: false,
} as const;

// mirtd's built-in agent for trying the API without a real agent installed.
const MOCK_AGENT_ID = "mock";

/** One entry per usable agent (its own default model) plus one per model it suggests. */
export const mirtModelsFromAgents = (
  agents: ReadonlyArray<MirtAgentInfo>,
): ReadonlyArray<ServerProviderModel> => {
  const usable = agents.filter(
    (agent) => agent.capabilities.implemented && agent.availability.available,
  );
  const preferred = usable.find((agent) => agent.id !== MOCK_AGENT_ID) ?? usable[0];
  return usable.flatMap((agent): ServerProviderModel[] => [
    {
      slug: agent.id,
      name: agent.displayName,
      subProvider: agent.displayName,
      isCustom: false,
      ...(agent === preferred ? { isDefault: true } : {}),
      // Thread titles and commit messages stay with the app's other providers.
      supportsTextGeneration: false,
      capabilities: null,
    },
    ...agent.capabilities.models
      .filter((model) => model.trim().length > 0)
      .map((model) => ({
        slug: `${agent.id}/${model}`,
        name: model,
        subProvider: agent.displayName,
        isCustom: false,
        supportsTextGeneration: false,
        capabilities: null,
      })),
  ]);
};

const snapshot = (
  settings: MirtSettings,
  checkedAt: string,
  probe: ProviderProbeResult,
  models: ReadonlyArray<ServerProviderModel> = [],
): ServerProviderDraft => ({
  ...buildServerProvider({
    presentation: MIRT_PRESENTATION,
    enabled: settings.enabled,
    checkedAt,
    models: providerModelsFromSettings(models, settings.customModels, null),
    probe,
  }),
  supportsTextGeneration: false,
});

export const makePendingMirtProvider = Effect.fn("makePendingMirtProvider")(function* (
  settings: MirtSettings,
) {
  return snapshot(settings, DateTime.formatIso(yield* DateTime.now), {
    installed: false,
    version: null,
    status: "warning",
    auth: { status: "unknown" },
    message: settings.enabled
      ? "Checking the mirtd daemon..."
      : "Mirt is disabled in this app's settings.",
  });
});

export const checkMirtProviderStatus = Effect.fn("checkMirtProviderStatus")(function* (
  settings: MirtSettings,
  api: MirtApi,
) {
  if (!settings.enabled) return yield* makePendingMirtProvider(settings);
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  return yield* api.listAgents.pipe(
    Effect.map((agents) => {
      const models = mirtModelsFromAgents(agents);
      return snapshot(
        settings,
        checkedAt,
        {
          installed: true,
          version: null,
          auth: { status: "authenticated" },
          ...(models.length > 0
            ? { status: "ready" as const }
            : {
                status: "warning" as const,
                message:
                  "mirtd is running but reports no available agent. Run mirtd agents on this host.",
              }),
        },
        models,
      );
    }),
    Effect.catch((error) =>
      Effect.succeed(
        snapshot(settings, checkedAt, {
          installed: error.status !== undefined,
          version: null,
          status: "error",
          auth: { status: error.status === 401 ? "unauthenticated" : "unknown" },
          message:
            error.status === 401
              ? "mirtd rejected the token. Check the token file in Mirt's provider settings."
              : error.detail,
        }),
      ),
    ),
  );
});
