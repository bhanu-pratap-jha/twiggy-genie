import { DurableObject } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { profile, tools } from "./schema.js";
import { execute, status } from "./commerce.js";
import { respond } from "./agent.js";
const enc = new TextEncoder();
const hex = (a) =>
  Array.from(new Uint8Array(a), (n) => n.toString(16).padStart(2, "0")).join(
    "",
  );
const hash = async (s) =>
  hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function derive(pass, salt) {
  let key = await crypto.subtle.importKey(
    "raw",
    enc.encode(pass),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: enc.encode(salt),
        iterations: 100000,
        hash: "SHA-256",
      },
      key,
      256,
    ),
  );
}
const json = (x, status = 200) =>
  Response.json(x, { status, headers: { "Cache-Control": "no-store" } });
const error = (e, code = 400) =>
  json(
    { error: e instanceof z.ZodError ? e.issues[0].message : e.message },
    code,
  );
function stream(write) {
  return new Response(
    new ReadableStream({
      start(controller) {
        const send = (data) =>
          controller.enqueue(
            enc.encode("data: " + JSON.stringify(data) + "\n\n"),
          );
        Promise.resolve(write(send))
          .then(() => controller.close())
          .catch((e) => controller.error(e));
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
      },
    },
  );
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pathOf = (req) => new URL(req.url).pathname;
const auth = (req) =>
  req.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})\.([\w-]+)$/i);
export default {
  async fetch(req, env) {
    try {
      const path = pathOf(req),
        origin = req.headers.get("Origin");
      if (
        origin &&
        origin !== new URL(req.url).origin &&
        !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
      )
        return json({ error: "Forbidden origin" }, 403);
      if (Number(req.headers.get("Content-Length")) > 32768)
        return json({ error: "Too large" }, 413);
      let id;
      if (
        req.method === "POST" &&
        ["/api/signup", "/api/login", "/api/eval/token"].includes(path)
      ) {
        if (path === "/api/eval/token") id = env.USERS.newUniqueId();
        else
          id = env.USERS.idFromName(
            z
              .string()
              .trim()
              .toLowerCase()
              .email()
              .parse((await req.clone().json()).email),
          );
      } else {
        let token = auth(req);
        if (!token) return json({ error: "Bearer token required" }, 401);
        try {
          id = env.USERS.idFromString(token[1]);
        } catch {
          return json({ error: "Invalid token" }, 401);
        }
      }
      return await env.USERS.get(id).fetch(req);
    } catch (e) {
      return error(e);
    }
  },
};
export class Account extends DurableObject {
  async fetch(req) {
    try {
      const path = pathOf(req),
        db = this.ctx.storage;
      const read = () => db.kv.get("account"),
        save = (s) => db.kv.put("account", s);
      if (
        req.method === "POST" &&
        ["/api/signup", "/api/login", "/api/eval/token"].includes(path)
      ) {
        let b = await req.json(),
          s = read(),
          salt = s?.salt || crypto.randomUUID();
        const pass =
          path === "/api/eval/token"
            ? null
            : await derive(z.string().min(8).max(128).parse(b.password), salt);
        let secret = crypto.randomUUID(),
          key = await hash(secret);
        s = read();
        if (path === "/api/login") {
          if (!s || s.pass !== pass)
            return json({ error: "Incorrect email or password" }, 401);
        } else {
          if (s) return json({ error: "Account already exists" }, 409);
          s = {
            pass,
            salt,
            profile: profile.parse(b.profile || b),
            lines: [],
            orders: [],
            sessions: [],
          };
        }
        s.sessions = [
          { key, expires: Date.now() + 30 * 86400000 },
          ...s.sessions,
        ].slice(0, 8);
        save(s);
        return json({ token: this.ctx.id.toString() + "." + secret });
      }
      const key = await hash(auth(req)[2]);
      const current = () => {
        let s = read();
        if (!s?.sessions.some((t) => t.key === key && t.expires > Date.now()))
          throw Error("Sign in again");
        return s;
      };
      try {
        current();
      } catch (e) {
        return error(e, 401);
      }
      function run(name, args) {
        let s = current(),
          out = execute(s, name, args);
        if (
          [
            "preview_order",
            "add_to_cart",
            "place_order",
            "cancel_order",
          ].includes(name)
        ) {
          s.options = s.approval = null;
          save(s);
        }
        return out;
      }
      if (path === "/mcp") {
        const server = new McpServer({ name: "twiggy", version: "1.0.0" });
        for (let [
          name,
          [description, inputSchema, outputSchema],
        ] of Object.entries(tools))
          server.registerTool(
            name,
            { description, inputSchema: inputSchema.strict(), outputSchema },
            (args) => {
              try {
                let result = run(name, args);
                return {
                  content: [{ type: "text", text: JSON.stringify(result) }],
                  structuredContent: result,
                };
              } catch (e) {
                return {
                  isError: true,
                  content: [{ type: "text", text: e.message }],
                };
              }
            },
          );
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        await server.connect(transport);
        return transport.handleRequest(req);
      }
      if (path === "/api/state") {
        let s = current();
        return json({
          profile: s.profile,
          cart: execute(s, "view_cart", {}),
          orders: s.orders.map((o) => ({ ...o, status: status(o) })),
        });
      }
      if (path === "/api/events")
        return stream(async (send) => {
          let previous = "";
          for (let i = 0; i < 32; i++) {
            let o = current().orders[0];
            if (!o) return;
            let value = status(o);
            if (value !== previous) {
              send({ order_id: o.order_id, status: value });
              previous = value;
            }
            if (["CANCELLED", "DELIVERED"].includes(value)) return;
            await wait(2000);
          }
        });
      if (req.method !== "POST") return json({ error: "POST required" }, 405);
      let body = await req.json(),
        s = current();
      if (path === "/api/reset") {
        s.approval = s.pending = s.options = null;
        save(s);
        return json({ ok: true });
      }
      if (path === "/api/logout") {
        s.sessions = s.sessions.filter((t) => t.key !== key);
        save(s);
        return json({ ok: true });
      }
      if (path === "/api/profile") {
        s.profile = profile.parse(body);
        s.lines = [];
        s.constraints = {};
        s.options = null;
        s.pending = s.approval = null;
        save(s);
        return json(s.profile);
      }
      if (path.startsWith("/api/tools/"))
        return json(run(path.split("/").pop(), body));
      if (path === "/api/chat") {
        let text = z.string().trim().min(1).max(600).parse(body.text);
        return stream(async (send) => {
          let result;
          if (s.approver !== key) s.approval = null;
          try {
            result = respond(s, text, (name, input) => {
              let x = execute(s, name, input);
              send({
                tool: name,
                summary: x.restaurants
                  ? x.restaurants.length + " restaurants"
                  : x.status || "₹" + x.total,
              });
              return x;
            });
            s.approver = key;
            save(s);
          } catch (e) {
            result = { message: e.message, kind: "error", choices: [] };
          }
          for (let chunk of result.message.match(/.{1,24}(?:\s|$)|.{1,24}/gs)) {
            send({ delta: chunk });
            await wait(15);
          }
          send({ done: result });
        });
      }
      return json({ error: "Not found" }, 404);
    } catch (e) {
      return error(e);
    }
  }
}
