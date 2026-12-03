import type { AgentAdapter, AgentAvailability, AgentCapabilities } from "./types.ts";

export interface AgentInfo {
  id: string;
  displayName: string;
  capabilities: AgentCapabilities;
  availability: AgentAvailability;
}

export class AgentRegistry {
  private readonly adapters = new Map<string, AgentAdapter>();

  constructor(adapters: AgentAdapter[] = []) {
    for (const a of adapters) this.register(a);
  }

  register(adapter: AgentAdapter): void {
    if (this.adapters.has(adapter.id)) throw new Error(`duplicate agent adapter id: ${adapter.id}`);
    this.adapters.set(adapter.id, adapter);
  }

  get(id: string): AgentAdapter | undefined {
    return this.adapters.get(id);
  }

  has(id: string): boolean {
    return this.adapters.has(id);
  }

  ids(): string[] {
    return [...this.adapters.keys()];
  }

  async list(): Promise<AgentInfo[]> {
    return Promise.all(
      [...this.adapters.values()].map(async (a) => ({
        id: a.id,
        displayName: a.displayName,
        capabilities: a.capabilities,
        availability: await a
          .detect()
          .catch((err: unknown) => ({ available: false, reason: String(err) })),
      })),
    );
  }
}
