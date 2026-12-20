import http from "node:http";
import { handleDelivery } from "../app.ts";
import type { RuntimeLlmConfig } from "./llm.ts";
import { WorldToolClient, deadlines, guardDelivery } from "./mcp-client.ts";
import { AppStateStore } from "./state.ts";

const port = Number(process.env.PORT ?? "0");
const productId = process.env.PRODUCT_ID ?? "unknown-product";
const appVersion = process.env.APP_VERSION ?? "v1";
const worldMcpUrl = process.env.WORLD_MCP_URL ?? "";
const worldToken = process.env.WORLD_APP_TOKEN ?? "";
const stateDbPath = process.env.PRODUCT_STATE_DB ?? "./product-state.db";

const llmConfig: RuntimeLlmConfig = {
  openaiBaseUrl: process.env.SIMHOURS_MODEL_OPENAI_BASE_URL ?? process.env.OPENAI_BASE_URL,
  anthropicBaseUrl: process.env.SIMHOURS_MODEL_ANTHROPIC_BASE_URL ?? process.env.ANTHROPIC_BASE_URL,
  apiKey: process.env.SIMHOURS_MODEL_API_KEY ?? process.env.OPENAI_API_KEY,
  model: process.env.RUNTIME_NLU_MODEL ?? "gpt-4.1-mini",
};

const state = new AppStateStore(stateDbPath);
const world = new WorldToolClient({ mcpUrl: worldMcpUrl, token: worldToken });

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && urlPath === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, product_id: productId, version: appVersion }));
      return;
    }

    if (req.method === "POST" && urlPath === "/deliver") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const input = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        product_id: string;
        request_id: string;
        kind: string;
        virtual_now: string;
        payload: Record<string, unknown>;
      };

      const end=Number(req.headers["x-delivery-end"]) || Date.now()+50000;
      const checkedWorld = guardDelivery(world,input);
      const result = await deadlines.run(end,()=>handleDelivery(input, {
        productId,
        version: appVersion,
        world:checkedWorld,
        state,
        llmConfig,
      }));

      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          request_id: input.request_id,
          status: result.status,
          served_by_version: appVersion,
          summary: result.summary,
        }),
      );
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  } catch (error) {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(
      JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
    );
  }
});

server.listen(port, "127.0.0.1", () => {
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  console.log(`READY port=${actualPort} version=${appVersion}`);
});
