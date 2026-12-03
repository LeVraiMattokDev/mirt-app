import { ProviderDriverKind } from "@t3tools/contracts";
import { defineProviderClient } from "@t3tools/provider-core/client";

import { MirtSettings } from "./settings.ts";

export const mirtClient = defineProviderClient({
  driverKind: ProviderDriverKind.make("mirt"),
  label: "Mirt",
  settingsSchema: MirtSettings,
});
