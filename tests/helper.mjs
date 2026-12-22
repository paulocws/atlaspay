// Woovi simulada e armazenamento local, para testar sem internet.
import { BlobsServer } from "@netlify/blobs/server";
import { setEnvironmentContext } from "@netlify/blobs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function start() {
  const srv = new BlobsServer({ directory: await mkdtemp(join(tmpdir(), "atlas-")), token: "t", logger() {} });
  const { port } = await srv.start();
  const url = `http://localhost:${port}`;
  setEnvironmentContext({ edgeURL: url, uncachedEdgeURL: url, siteID: "s", token: "t" });
  process.env.WOOVI_APP_ID = "chave-secreta-woovi";
  process.env.ATLAS_CODE = "codigo-admin-de-teste";
  const milk = { fazendas: {}, coletas: {}, down: false, calls: [] };
  const payments = new Map(), mode = { pay: "ok" }, charges = new Map(), hooks = [], real = globalThis.fetch;
  let posts = 0;
  globalThis.fetch = async (u, o) => {
    if (String(u).startsWith("https://leite-teste.firebaseio.com/")) {
      milk.calls.push(o?.method || "GET");
      return milk.down ? Response.json({}, { status: 500 }) : Response.json(milk[new URL(u).pathname.slice(1, -5)]);
    }
    if (!String(u).startsWith("https://api.woovi-sandbox.com/")) return real(u, o);
    const p = String(u).split("/api/v1")[1];
    if (p === "/account/") return Response.json({ accounts: [{ accountId: "a", isDefault: true }] });
    if (p === "/account/a") return Response.json({ account: { balance: { available: 1000199 } } });
    if (p === "/webhook") { if (o.method === "POST") hooks.push(JSON.parse(o.body).webhook); return Response.json({ webhooks: hooks }); }
    if (p.startsWith("/payment")) {
      if (o.method === "POST") {
        const b = JSON.parse(o.body);
        if (mode.pay === "refuse") return Response.json({ error: "x" }, { status: 403 });
        if (mode.pay === "down") throw Error("rede");
        payments.set(b.correlationID, { ...b, status: "CONFIRMED" });
        return Response.json({ payment: payments.get(b.correlationID) });
      }
      if (mode.pay === "down") throw Error("rede");
      const x = payments.get(p.split("/").pop());
      return x ? Response.json({ payment: x }) : Response.json({ error: "x" }, { status: 404 });
    }
    if (o.method === "POST") {
      posts++;
      const c = { ...JSON.parse(o.body), status: "ACTIVE", brCode: "00020101021226MOCK", createdAt: new Date().toISOString() };
      charges.set(c.correlationID, c);
      return Response.json({ charge: c });
    }
    const c = charges.get(p.split("/").pop());
    return c ? Response.json({ charge: c }) : Response.json({ error: "x" }, { status: 404 });
  };
  const { default: handler } = await import("../netlify/functions/api.mjs");
  return { milk, handler, payments, mode, charges, hooks, posts: () => posts, stop: () => srv.stop(), pay: (id) => { charges.get(id).status = "COMPLETED"; } };
}
