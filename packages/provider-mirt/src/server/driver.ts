import { ProviderDriverKind, TextGenerationError } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";

import {
  defaultProviderContinuationIdentity,
  type ProviderDriver,
  type ProviderInstance,
} from "@t3tools/provider-core/server/driver";
import { ProviderDriverError } from "@t3tools/provider-core/server/errors";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import { withInstanceIdentity } from "@t3tools/provider-core/server/instanceIdentity";
import { makeManualOnlyProviderMaintenanceCapabilities } from "@t3tools/provider-core/server/maintenanceResolver";
import { makeManagedServerProvider } from "@t3tools/provider-core/server/managedProvider";
import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";
import {
  haveProviderSnapshotSettingsChanged,
  makeProviderSnapshotSettingsSource,
  type ProviderSnapshotSettings,
} from "@t3tools/provider-core/server/snapshotSettings";
import type { ProviderTextGeneration } from "@t3tools/provider-core/server/textGeneration";

import { MIRT_DEFAULT_BASE_URL, MIRT_DEFAULT_TOKEN_PATH, MirtSettings } from "../settings.ts";
import { makeMirtAdapterV2 } from "./adapter.ts";
import { makeMirtApi } from "./api.ts";
import { checkMirtProviderStatus, makePendingMirtProvider } from "./status.ts";

const DRIVER_KIND = ProviderDriverKind.make("mirt");
const decodeMirtSettings = Schema.decodeSync(MirtSettings);
// mirtd is installed and updated on its own; the app only talks to it.
const MAINTENANCE = makeManualOnlyProviderMaintenanceCapabilities({
  provider: DRIVER_KIND,
  packageName: null,
});

const unsupportedTextGeneration: ProviderTextGeneration = (() => {
  const unsupported = (operation: string) =>
    Effect.fail(
      new TextGenerationError({
        operation,
        detail: "Mirt does not provide application text generation.",
      }),
    );
  return {
    generateCommitMessage: () => unsupported("generateCommitMessage"),
    generatePrContent: () => unsupported("generatePrContent"),
    generateBranchName: () => unsupported("generateBranchName"),
    generateThreadTitle: () => unsupported("generateThreadTitle"),
    generateReviewGuide: () => unsupported("generateReviewGuide"),
    generateTranscriptionPostProcessing: () => unsupported("generateTranscriptionPostProcessing"),
  };
})();

export type MirtDriverEnv =
  | IdAllocator.IdAllocatorV2
  | ProviderHost.ProviderHost
  | FileSystem.FileSystem
  | HttpClient.HttpClient;

export const MirtDriver: ProviderDriver<MirtSettings, MirtDriverEnv> = {
  driverKind: DRIVER_KIND,
  metadata: { displayName: "Mirt", supportsMultipleInstances: true },
  configSchema: MirtSettings,
  defaultConfig: (): MirtSettings => decodeMirtSettings({}),
  create: Effect.fn("MirtDriver.create")(function* ({
    instanceId,
    displayName,
    accentColor,
    enabled,
    config,
  }) {
    const effectiveConfig = { ...config, enabled } satisfies MirtSettings;
    // The token is read here, server-side, on each request; it never enters a snapshot or event.
    const api = yield* makeMirtApi({
      baseUrl: config.baseUrl || MIRT_DEFAULT_BASE_URL,
      tokenPath: expandHomePath(
        config.tokenPath || MIRT_DEFAULT_TOKEN_PATH,
        yield* HostProcess.HomeDirectory,
      ),
    });
    const continuationIdentity = defaultProviderContinuationIdentity({
      driverKind: DRIVER_KIND,
      instanceId,
    });
    const stampIdentity = withInstanceIdentity({
      instanceId,
      driverKind: DRIVER_KIND,
      displayName,
      accentColor,
      continuationGroupKey: continuationIdentity.continuationKey,
    });
    const snapshotSettings = yield* makeProviderSnapshotSettingsSource(effectiveConfig);
    const snapshot = yield* makeManagedServerProvider<ProviderSnapshotSettings<MirtSettings>>({
      resolveMaintenance: () => Effect.succeed(MAINTENANCE),
      getSettings: snapshotSettings.getSettings,
      streamSettings: snapshotSettings.streamSettings,
      haveSettingsChanged: haveProviderSnapshotSettingsChanged,
      initialSnapshot: (settings) =>
        makePendingMirtProvider(settings.provider).pipe(Effect.map(stampIdentity)),
      checkProvider: checkMirtProviderStatus(effectiveConfig, api).pipe(Effect.map(stampIdentity)),
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ProviderDriverError({
            driver: DRIVER_KIND,
            instanceId,
            detail: "Failed to build Mirt snapshot.",
            cause,
          }),
      ),
    );
    const orchestrationAdapter = yield* makeMirtAdapterV2({ instanceId, api });
    return {
      instanceId,
      driverKind: DRIVER_KIND,
      continuationIdentity,
      displayName,
      accentColor,
      enabled,
      snapshot,
      orchestrationAdapter,
      textGeneration: unsupportedTextGeneration,
    } satisfies ProviderInstance;
  }),
};
