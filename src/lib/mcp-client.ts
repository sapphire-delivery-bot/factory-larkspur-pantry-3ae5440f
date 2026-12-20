const toolSchemas:Record<string,{required:string[];props:Record<string,{type?:string;minimum?:number;minLength?:number;enum?:unknown[]}>}>={"ask_person":{"required":["persona_id","question"],"props":{"persona_id":{"type":"string"},"question":{"type":"string","minLength":1}}},"helpdesk_get_ticket":{"required":["ticket_id"],"props":{"ticket_id":{"type":"string","minLength":1}}},"helpdesk_merge":{"required":["idempotency_key","into_ticket_id","ticket_id"],"props":{"ticket_id":{"type":"string","minLength":1},"into_ticket_id":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"helpdesk_reply":{"required":["idempotency_key","text","ticket_id"],"props":{"ticket_id":{"type":"string","minLength":1},"text":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"helpdesk_search":{"required":["query"],"props":{"query":{"type":"string","minLength":1}}},"helpdesk_set_status":{"required":["idempotency_key","status","ticket_id"],"props":{"ticket_id":{"type":"string","minLength":1},"status":{"type":"string","enum":["open","pending","solved","closed"]},"idempotency_key":{"type":"string","minLength":1}}},"kitchen_file_packing_report":{"required":["idempotency_key","summary","week"],"props":{"week":{"type":"string","minLength":1},"summary":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"kitchen_get_cutoffs":{"required":[],"props":{}},"mark_build_complete":{"required":["order_id","release"],"props":{"order_id":{"type":"string"},"release":{}}},"orders_get":{"required":["order_id"],"props":{"order_id":{"type":"string","minLength":1}}},"orders_get_subscription":{"required":["subscription_id"],"props":{"subscription_id":{"type":"string","minLength":1}}},"orders_search":{"required":["customer"],"props":{"customer":{"type":"string","minLength":1}}},"orders_update_address":{"required":["address","idempotency_key","order_id"],"props":{"order_id":{"type":"string","minLength":1},"address":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"payments_get":{"required":["order_id"],"props":{"order_id":{"type":"string","minLength":1}}},"payments_issue_credit":{"required":["amount","idempotency_key","order_id","reason"],"props":{"order_id":{"type":"string","minLength":1},"amount":{"type":"integer","minimum":1},"reason":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"payments_refund":{"required":["amount","idempotency_key","order_id","reason"],"props":{"order_id":{"type":"string","minLength":1},"amount":{"type":"integer","minimum":1},"reason":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"policy_list":{"required":[],"props":{}},"policy_read":{"required":["page_id"],"props":{"page_id":{"type":"string","minLength":1}}},"practice_reset":{"required":[],"props":{"instance":{}}},"report_change_live":{"required":["order_id","version"],"props":{"order_id":{"type":"string"},"version":{"type":"string","minLength":1},"commit_sha":{},"endpoints":{}}},"subscription_cancel":{"required":["idempotency_key","subscription_id"],"props":{"subscription_id":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"subscription_pause":{"required":["idempotency_key","subscription_id","until_week"],"props":{"subscription_id":{"type":"string","minLength":1},"until_week":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"subscription_skip":{"required":["idempotency_key","subscription_id","week"],"props":{"subscription_id":{"type":"string","minLength":1},"week":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"subscription_swap":{"required":["idempotency_key","meal","subscription_id"],"props":{"subscription_id":{"type":"string","minLength":1},"meal":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"teamchat_get_approval":{"required":["approval_id"],"props":{"approval_id":{"type":"string","minLength":1}}},"teamchat_post":{"required":["channel","idempotency_key","text"],"props":{"channel":{"type":"string","minLength":1},"text":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"teamchat_request_approval":{"required":["amount","channel","idempotency_key","reason","subject"],"props":{"channel":{"type":"string","minLength":1},"subject":{"type":"string","minLength":1},"amount":{"type":"integer","minimum":0},"reason":{"type":"string","minLength":1},"idempotency_key":{"type":"string","minLength":1}}},"view":{"required":[],"props":{}}};
import {writeFileSync} from "node:fs";
import {AsyncLocalStorage} from "node:async_hooks";
import { explicitUsdCents } from "./llm.ts";

// Keep evidence isolated across concurrent deliveries. Apply the order-level
// checks only to the simple ticket/payment API, not line-based refunds.
export function guardDelivery(world:Pick<WorldToolClient,"callTool">,input:{kind:string;payload:Record<string,unknown>}) {
  const boxes=!!toolSchemas.subscription_skip && !!toolSchemas.kitchen_get_cutoffs;
  const simple=!boxes && input.kind==="ticket.created" && !!toolSchemas.payments_get &&
    !!toolSchemas.helpdesk_get_ticket && !toolSchemas.payments_get_order;
  let order:unknown;
  let customer:unknown;
  const prices=new Set<number>();
  let paymentMethod="";
  let requested:number|null=null;
  let issued:{key:string;amount:number;order:unknown}|undefined;
  const limits=new Map<string,number>();
  return {async callTool(name:string,args:Record<string,unknown>={}):Promise<unknown>{
    if(name==="payments_refund" || (boxes && name==="payments_issue_credit")){
      if(boxes && (input.kind!=="approval.decided" && (input.kind!=="ticket.created" || !prices.has(Number(args.amount))) ||
        paymentMethod && paymentMethod!==name ||
        issued && (issued.key!==args.idempotency_key || issued.order!==args.order_id || issued.amount!==args.amount))) throw Error("Unverified meal or duplicate payment");
      if(boxes && (!limits.has(String(args.order_id)) || (input.kind==="ticket.created"&&!order))) throw Error("Missing payment evidence");
      const amount=args.amount,key=args.idempotency_key;
      const cap=limits.get(String(args.order_id));
      if(typeof amount!=="number" || !Number.isSafeInteger(amount) || amount<=0 ||
         typeof key!=="string" || !key.trim() || (order && order!==args.order_id) ||
         (cap!==undefined && amount>cap) || (requested!==null && amount>requested) ||
         (simple && (!order || cap===undefined || requested===null ||
          (issued && (issued.key!==key || issued.amount!==amount || issued.order!==order)))))
        throw Error("Unsafe refund request");
      if(simple||boxes){issued={key,amount,order:args.order_id};paymentMethod=name;}
    }
    const value:any=await world.callTool(name,args);
    if(name==="helpdesk_get_ticket" && args.ticket_id===input.payload.ticket_id){
      order=value.order_id??value.ticket?.order_id;
      customer=value.ticket?.customer??value.customer;
      if(input.payload.order_id && order && input.payload.order_id!==order) throw Error("Ticket order mismatch");
      requested=!boxes && typeof value.text==="string" && /\brefund\b/i.test(value.text)
        ? explicitUsdCents(value.text) : null;
    }
    if(boxes && name==="orders_get" && order && order===args.order_id){
      const o=value.order??value;
      if(!customer||customer!==o.customer||(o.id&&o.id!==order)||(o.order_id&&o.order_id!==order))throw Error("Order evidence mismatch");
      const items=o.items??o.lines??[];
      for(const item of Array.isArray(items)?items:[]){
        const price=item.price_paid??item.price;
        if(Number.isSafeInteger(price))prices.add(price);
      }
      if(!prices.size&&Number.isSafeInteger(o.meal_price))prices.add(o.meal_price);
    }
    if(name==="payments_get" && typeof args.order_id==="string"){
      if(value?.order_id && value.order_id!==args.order_id)throw Error("Payment order mismatch");
      const limit=value?.remaining ?? (simple ? undefined : value?.paid);
      if(!Number.isSafeInteger(limit) || limit<0)throw Error("Invalid payment balance");
      limits.set(args.order_id,limit);
    }
    return value;
  }};
}
export const deadlines = new AsyncLocalStorage<number>();
function budget() {
  const left=(deadlines.getStore() ?? Infinity)-Date.now()-200;
  if (left <= 0) throw Error("Delivery deadline reached");
  return left;
}
async function wait(ms:number) {
  if (ms >= budget()) throw Error("Retry exceeds delivery deadline");
  await new Promise(r=>setTimeout(r,ms));
}

export interface WorldClientConfig {
  mcpUrl: string;
  token: string;
  maxRetries?: number;
}

export class WorldToolClient {
  private readonly mcpUrl: string;
  private readonly token: string;
  private readonly maxRetries: number;
  private stopped="";
  private retryAt=0;
  private initialized=false;
  private sessionId: string | undefined;
  private nextId = 1;

  constructor(config: WorldClientConfig) {
    this.mcpUrl = config.mcpUrl;
    this.token = config.token;
    this.maxRetries = config.maxRetries ?? 2;
  }

  private async rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (this.stopped) throw Error(this.stopped);
    const remaining = this.retryAt - Date.now();
    if (remaining > 0) await wait(remaining);
    if (this.stopped) throw Error(this.stopped);
    const id = this.nextId++;
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${this.token}`,
    };
    if (this.sessionId) {
      headers["mcp-session-id"] = this.sessionId;
    }

    const res = await fetch(this.mcpUrl, {
      method: "POST",
      signal: AbortSignal.timeout(Math.min(12000,budget())), redirect:"error",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });

    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;

    if (!res.ok) {
      if (res.status === 401) this.stopped = "World HTTP 401 (token rejected or expired)";
      const header = res.headers.get("retry-after");
      if (header) {
        const retryAt = /^\d+$/.test(header) ? Date.now()+Number(header)*1000 : Date.parse(header);
        if (Number.isFinite(retryAt)) this.retryAt = Math.max(this.retryAt,retryAt);
      }
      const text = await res.text().catch(() => "");
      const err = new Error(`MCP HTTP ${res.status}: ${text.slice(0, 300)}`) as Error & {
        status?: number;
      };
      err.status = res.status;
      throw err;
    }

    const ctype = res.headers.get("content-type") ?? "";
    let payload: Record<string,unknown> | undefined;
    if (ctype.includes("text/event-stream") && res.body) {
      const reader=res.body.getReader();
      const decoder=new TextDecoder();
      let buffer="";
      try{
        while(!payload){
          const chunk=await reader.read();
          buffer+=decoder.decode(chunk.value,{stream:!chunk.done});
          const frames=buffer.split(/\r?\n\r?\n/);
          buffer=chunk.done?"":frames.pop()!;
          for(const frame of frames){
            const text=frame.split(/\r?\n/).filter(l=>l.startsWith("data:")).map(l=>l.slice(5).trimStart()).join("\n");
            if(!text.trim())continue;
            const event=JSON.parse(text);
            if(event?.id===id){payload=event;break}
          }
          if(chunk.done)break;
        }
      }finally{void reader.cancel().catch(()=>{})}
      if(!payload)throw Error("Missing matching SSE MCP response");
    } else {
      payload=await res.json() as Record<string,unknown>;
    }

    if (payload.error) {
      const e = payload.error as { message?: string; code?: number };
      throw new Error(`MCP RPC error ${e.code ?? ""}: ${e.message ?? JSON.stringify(e)}`);
    }
    // Opt-in local diagnostic. One response per ticket and version, never request headers or tokens.
    const db=process.env.PRODUCT_STATE_DB;
    if(db && process.env.CAPTURE_TICKET_MCP==="1" && params.name==="helpdesk_get_ticket"){
      const file=db+"."+(process.env.APP_VERSION==="v2"?"v2":"v1")+".ticket-mcp.json";
      const body=JSON.stringify(payload.result);
      if(body && body.length<262144 && !body.includes(this.token) && !/bearer |whsec_|swrelay[.]|api_key|authorization|access_token/i.test(body)){
        try { writeFileSync(file,body,{flag:"wx",mode:0o600}); } catch {}
        const id=String((params.arguments as any)?.ticket_id??"");
        if(/^[a-zA-Z0-9_-]{1,100}$/.test(id)){
          try { writeFileSync(file+"."+id+".json",body,{flag:"wx",mode:0o600}); } catch {}
        }
      }
    }
    return payload.result;
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    try {
      await this.rpc("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "product-app", version: "1.0.0" },
      });
      this.initialized=true;
    } catch (error) {
      if (this.stopped || (error as {status?:number}).status !== 404) throw error;
      // Stateless servers may not require initialize
    }
  }

  private unwrap(name:string, value: any, args: Record<string,unknown>): unknown {
    let data = value;
    for(let depth=0;depth<10;depth++){
      if(typeof data==="string"){
        try {data=JSON.parse(data);continue}catch{break}
      }
      if(!data || typeof data!=="object" || Array.isArray(data)) break;
      if(data.ok===false || data.success===false || data.error || data.status==="error" || data.isError===true)
        throw Error("World action failed: "+name);
      if(data.ticket || data.order || data.approval || data.payment || data.paid!=null) break;
      if(name==="helpdesk_get_ticket" && [data.ticket_id,data.id].some(id=>id!=null && id!=="" && id!==args.ticket_id) &&
          (data.ticket_id || data.text)) throw Error("Inconsistent helpdesk ticket identity");
      if(name==="helpdesk_get_ticket" && (data.id || data.ticket_id) && typeof data.text==="string") break;
      const wrapper = data.ok===true || data.success===true || data.status==="ok" ||
        Object.keys(data).length===1 || name==="helpdesk_get_ticket" || name==="payments_get";
      if(!wrapper) break;
      const next=data.result ?? data.data ?? data.structuredContent ?? data.output ?? data.response ??
        data.payload ?? data.tool_result ?? data.observation ?? data.value;
      if(next==null || (typeof next!=="object" && typeof next!=="string")) break;
      data=next;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return data;
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
    if (name === "helpdesk_get_ticket" && data.ticket && typeof data.ticket === "object" && !Array.isArray(data.ticket)) {
      const t = data.ticket as Record<string, unknown>;
      if ([data.ticket_id, t.id, t.ticket_id].some((id) => id != null && id !== "" && args.ticket_id != null && id !== args.ticket_id) ||
          (data.order_id && t.order_id && data.order_id !== t.order_id)) {
        throw Error("Inconsistent helpdesk ticket identity");
      }
    }
    const entityKeys = ["ticket", "order", "approval", "payment", "invoice", "shipment", "claim", "record", "item"];
    const present = entityKeys.filter((k) => data[k] && typeof data[k] === "object" && !Array.isArray(data[k]));
    if (name==="helpdesk_get_ticket" && present.includes("ticket")) present.splice(0,present.length,"ticket");
    if (present.length === 1) {
      const k = present[0];
      const nested = data[k] as Record<string, unknown>;
      const merged: Record<string, unknown> = { ...nested, ...data };
      if (k === "ticket") {
        merged.order_id = str(data.order_id) ?? str(nested.order_id) ?? str(nested.order_number) ?? str(data.order_number) ?? merged.order_id;
        merged.ticket_id = str(data.ticket_id) ?? str(nested.ticket_id) ?? str(nested.id) ?? (typeof args.ticket_id === "string" ? args.ticket_id : undefined) ?? merged.ticket_id;
        merged.text = str(data.text) ?? str(nested.text) ?? str(nested.body) ?? str(data.body) ?? merged.text;
        merged.customer_id = data.customer_id ?? nested.customer_id ?? nested.customer ?? data.customer;
      } else if (k === "order") {
        if (data.order_id && nested.order_id && data.order_id !== nested.order_id) {
          throw Error("Inconsistent order identity");
        }
        merged.order_id = str(data.order_id) ?? str(nested.order_id) ?? str(nested.id) ?? merged.order_id;
        merged.order_number = str(data.order_number) ?? str(nested.order_number) ?? merged.order_number;
      } else if (k === "approval") {
        merged.approval_id = str(data.approval_id) ?? str(nested.approval_id) ?? str(nested.id) ?? merged.approval_id;
      }
      if ((data.status === undefined || data.status === "" || (data.status === "ok" && typeof nested.status === "string" && nested.status !== "ok")) && nested.status !== undefined) {
        merged.status = nested.status;
      }
      return merged;
    }
    return data;
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const schema = toolSchemas[name];
    if ((name==="teamchat_post" || name==="teamchat_request_approval") && typeof args.channel==="string") {
      const choices=schema?.props.channel?.enum;
      const label=args.channel.trim();
      const slug=label.replace(/^#/, "");
      if (!slug) throw Error("Missing team chat channel");
      const channel=choices?.includes(label) ? label : choices?.includes(slug) ? slug :
        choices?.includes("#"+slug) ? "#"+slug : slug;
      args={...args,channel};
    }
    if (schema) {
      for (const field of schema.required) {
        const val = args[field];
        if (val == null || (typeof val === "string" && !val.trim()) || (field.endsWith("_id") && typeof val !== "string")) {
          throw Error("Missing or invalid " + name + " argument " + field);
        }
      }
      for (const [field, val] of Object.entries(args)) {
        if (val == null) continue;
        const rule = schema.props[field];
        if (!rule) continue;
        if (rule.type === "string" && (typeof val !== "string" || (rule.minLength && val.trim().length < rule.minLength))) {
          throw Error("Invalid " + name + " string argument " + field);
        }
        if (rule.type === "integer" && (typeof val !== "number" || !Number.isSafeInteger(val) || (rule.minimum !== undefined && val < rule.minimum))) {
          throw Error("Invalid " + name + " integer argument " + field);
        }
        if (rule.type === "number" && (typeof val !== "number" || !Number.isFinite(val) || (rule.minimum !== undefined && val < rule.minimum))) {
          throw Error("Invalid " + name + " number argument " + field);
        }
        if (rule.enum && !rule.enum.includes(val)) {
          throw Error("Invalid " + name + " enum argument " + field);
        }
      }
    }
    const safe = Boolean(args.idempotency_key) || /^(view|.*_(get|list|search|read)(_|$))/.test(name);
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        await this.ensureInitialized();
        const result = (await this.rpc("tools/call", {
          name,
          arguments: args,
        })) as {
          isError?: boolean;
          structuredContent?: unknown;
          content?: Array<{ type?: string; text?: string }>;
        };

        if (result?.isError) {
          const msg = (result.content ?? []).map((c) => c.text ?? "").join(" ");
          if (/token[ _-]expired|expired[ _-]token|run[ _-](closed|ended)|unauthorized/i.test(msg)) throw Error(/run[ _-](closed|ended)/i.test(msg) ? "World run closed" : "World token expired");
          const transient = /\b(502|503|504|429|temporarily|timeout|unavailable)\b/i.test(msg);
          if (safe && transient && attempt < this.maxRetries) {
            await wait(Math.min(30000,1000 * Math.pow(2, attempt) + Math.random()*200));
            continue;
          }
          throw new Error(`Tool ${name} error: ${msg}`);
        }

        const texts = (result?.content ?? []).flatMap(c=>c.type==="text" && typeof c.text==="string"?[c.text]:[]);
        const structured=result?.structuredContent;
        const primary=structured!=null && (typeof structured!=="object" || Object.keys(structured).length>0) ? structured : undefined;
        if(name==="helpdesk_get_ticket"){
          for(const part of [primary,...texts,result]){
            if(part==null)continue;
            const t:any=this.unwrap(name,part,args);
            if(typeof t?.text==="string" && t.text.trim()){
              if((t.ticket_id && t.ticket_id!==args.ticket_id) || (!t.ticket && t.id && t.id!==args.ticket_id)) throw Error("Inconsistent helpdesk ticket identity");
              return t;
            }
          }
          throw Error("helpdesk_get_ticket response missing ticket text");
        }
        if(primary!==undefined)return this.unwrap(name,primary,args);
        if(texts.length===1){
          try{return this.unwrap(name,JSON.parse(texts[0]),args)}
          catch(e){if(!(e instanceof SyntaxError))throw e;return texts[0]}
        }
        if(!texts.length && result && !("content" in result)) return this.unwrap(name,result,args);
        return texts.join(String.fromCharCode(10));
      } catch (err) {
        lastError = err;
        const status = (err as { status?: number })?.status;
        const msg = err instanceof Error ? err.message : String(err);
        if (this.stopped || /token[ _-]expired|expired[ _-]token|run[ _-](closed|ended)|unauthorized/i.test(msg)) {
          this.stopped ||= /run[ _-](closed|ended)/i.test(msg) ? "World run closed" : "World token expired";
          throw Error(this.stopped);
        }
        const retryable = err instanceof Error && err.name === "TimeoutError" ||
          status === 429 ||
          status === 502 ||
          status === 503 ||
          status === 504 ||
          /\b(502|503|504|429|ECONNRESET|ETIMEDOUT|fetch failed|unavailable)\b/i.test(msg);
        if (status === 404 && this.sessionId) {
          this.sessionId = undefined; this.initialized=false;
        }
        if (!safe || !retryable || attempt >= this.maxRetries) {
          throw err;
        }
        await wait(Math.min(30000,1000 * Math.pow(2, attempt) + Math.random()*200));
      }
    }
    throw lastError;
  }
}
