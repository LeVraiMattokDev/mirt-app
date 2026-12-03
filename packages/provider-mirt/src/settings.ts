// Shared with the client settings form; keep schema code browser-safe.
import { CustomModelSetting, makeProviderSettingsSchema, TrimmedString } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const MIRT_DEFAULT_BASE_URL = "http://127.0.0.1:4317";
export const MIRT_DEFAULT_TOKEN_PATH = "~/.mirt/token";

export const MirtSettings = makeProviderSettingsSchema(
  {
    // Mirt is this app's default provider, so it starts enabled.
    enabled: Schema.Boolean.pipe(
      Schema.withDecodingDefault(Effect.succeed(true)),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
    baseUrl: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Server URL",
        description: "Loopback address of the mirtd daemon on this host.",
        providerSettingsForm: { placeholder: MIRT_DEFAULT_BASE_URL, clearWhenEmpty: "omit" },
      }),
    ),
    tokenPath: TrimmedString.pipe(
      Schema.withDecodingDefault(Effect.succeed("")),
      Schema.annotateKey({
        title: "Token file",
        description: "File holding the mirtd API token. Print it with mirtd token.",
        providerSettingsForm: { placeholder: MIRT_DEFAULT_TOKEN_PATH, clearWhenEmpty: "omit" },
      }),
    ),
    customModels: Schema.Array(CustomModelSetting).pipe(
      Schema.withDecodingDefault(Effect.succeed([])),
      Schema.annotateKey({ providerSettingsForm: { hidden: true } }),
    ),
  },
  { order: ["baseUrl", "tokenPath"] },
);
export type MirtSettings = typeof MirtSettings.Type;
