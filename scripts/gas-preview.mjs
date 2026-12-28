import express from "express";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { runtime } from "../tests/gas/runtime.mjs";
const port = Number(process.env.GAS_PREVIEW_PORT) || 4312,
  base = "http://127.0.0.1:" + port;
const directory = resolve(process.env.GAS_PREVIEW_DATA || ".local/gas-preview");
const rt = runtime(directory, { url: base + "/exec", appKey: "gas-preview" });
rt.setup();
if (process.env.GAS_PREVIEW_TRAINING === "1") rt.setMode("training");
const app = express();
app.use(express.json({ limit: "3mb" }));
app.post("/rpc", (req, res) => {
  if (req.get("origin") !== base) return res.sendStatus(403);
  res.json(rt.call(req.body));
});
app.get("/health", (_req, res) =>
  res.json({ ok: true, localGasHarness: true }),
);
const shim = `<script>window.google={script:{url:{getLocation:cb=>cb({hash:parent.location.hash.slice(1)})},history:{replace:()=>parent.history.replaceState(null,'',parent.location.pathname)},run:{withSuccessHandler(success){return {withFailureHandler(failure){return {familyRpc:request=>fetch('/rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)}).then(r=>r.json()).then(success).catch(failure)};}};}}}};</script>`;
app.get("/frame", (_req, res) => {
  let html = readFileSync("gas-dist/Index.html", "utf8")
    .replace(
      "__FAMILY_GAS_BOOTSTRAP__",
      () => JSON.stringify({ appKey: "gas-preview", url: base + "/exec", gas: true, configured: true }),
    )
    .replace(
      "<head>",
      () => "<head>" + shim,
    );
  res.type("html").send(html);
});
app.get("/exec", (_req, res) =>
  res
    .type("html")
    .send(
      '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><iframe title="家宴工作台" src="/frame" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-modals allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation" style="border:0;width:100%;height:100dvh"></iframe></body></html>',
    ),
);
// Explicitly local-only fixture routes; never included in Code.gs.
app.get("/__test/invite/:name", (req, res) => {
  const env = rt.head(),
    cred = "1".repeat(64);
  env.sessions[createHash("sha256").update(cred).digest("hex")] = {
    person: "小綠",
    csrf: cred,
    expires: Date.now() + 3600000,
    source: "test",
  };
  rt.replace(env);
  res.json(
    rt.call({
      path: "/api/invites",
      method: "POST",
      token: cred,
      body: { name: req.params.name },
    }),
  );
});
app.post("/__test/reset", (_req, res) => {
  rt.setMode("training");
  res.json({ ok: true });
});
app.post("/__test/capacity", (_req,res) => {
  const fixture=JSON.parse(readFileSync('tests/gas/full-performance-fixture.json','utf8'));
  fixture.appId=rt.head().appId;
  // Distinct people can share a name; each rendered row must retain its own ID.
  Object.assign(fixture.state.guests[100],{name:'同名賓客',count:2});
  Object.assign(fixture.state.guests[102],{name:'同名賓客',count:5});
  rt.replace(fixture);
  res.json({ok:true});
});
app.listen(port, "127.0.0.1", () =>
  console.log(
    "Local GAS execution harness " + base + "/exec (not a Google deployment)",
  ),
);
