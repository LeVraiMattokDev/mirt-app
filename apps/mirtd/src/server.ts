import { defaultAdapters, MirtCore } from './app.js';
import { createApiServer, listen, type RunningServer } from './api/http.js';
import { ensureToken, loadConfig, type MirtConfig } from './config.js';

export interface StartedMirt {
  core: MirtCore;
  http: RunningServer;
  config: MirtConfig;
  tokenPath: string | null;
  stop(): Promise<void>;
}

/** Start the full backend (core + local HTTP API) from a config. */
export async function startMirt(config: MirtConfig = loadConfig()): Promise<StartedMirt> {
  const { token, path: tokenPath } = ensureToken(config.home);
  const core = new MirtCore({
    dbPath: config.dbPath,
    adapters: defaultAdapters(config),
    maxConcurrency: config.maxConcurrency,
  });
  const server = createApiServer(core, {
    token,
    allowedOrigins: config.allowedOrigins,
    allowedHosts: config.allowedHosts,
  });
  let http: RunningServer;
  try {
    http = await listen(server, config.host, config.port);
  } catch (err) {
    await core.close();
    throw err;
  }
  return {
    core,
    http,
    config,
    tokenPath,
    async stop() {
      await http.close();
      await core.close();
    },
  };
}
