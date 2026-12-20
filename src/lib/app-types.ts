import type { RuntimeLlmConfig } from "./llm.ts";
import type { AppStateStore } from "./state.ts";

export interface DeliveryInput {
  product_id: string;
  request_id: string;
  kind: string;
  virtual_now: string;
  payload: Record<string, unknown>;
}

export interface DeliveryContext {
  productId: string;
  version: string;
  world: {
    callTool(name: string, args?: Record<string, unknown>): Promise<unknown>;
  };
  state: AppStateStore;
  llmConfig: RuntimeLlmConfig;
}

export interface DeliveryOutput {
  status: "handled" | "deferred" | "rejected";
  summary: string;
}
