import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import { build } from "esbuild";
import { resolve } from "node:path";
await import("./build.mjs");
await mkdir("gas-dist", { recursive: true });
const gasAlias = {
  name: "gas-platform",
  setup(b) {
    b.onResolve({ filter: /node:crypto$/ }, () => ({
      path: "crypto",
      namespace: "gas",
    }));
    b.onLoad({ filter: /.*/, namespace: "gas" }, () => ({
      contents: "export const randomUUID = () => Utilities.getUuid();",
      loader: "js",
    }));
    b.onResolve({ filter: /\.\/seed\.js$/ }, (args) =>
      /\/src\/server\/(commands|push-policy)\.ts$/.test(args.importer)
        ? { path: resolve("src/gas/seed.ts") }
        : undefined,
    );
    b.onLoad({ filter: /src\/server\/commands\.ts$/ }, async (args) => ({
      contents: (await readFile(args.path, "utf8")).replace(
        "const u=new URL(d.url);assert(u.protocol==='https:',",
        "assert(/^https:\\/\\/[^\\s/]+(?:[/?#][^\\s]*)?$/i.test(d.url),",
      ),
      loader: "ts",
    }));
  },
};
const server = await build({
  entryPoints: ["src/gas/entry.ts"],
  bundle: true,
  format: "iife",
  globalName: "FamilyEvent_",
  platform: "neutral",
  target: "es2020",
  write: false,
  plugins: [gasAlias],
  banner: {
    js: "var structuredClone = function(value) { return JSON.parse(JSON.stringify(value)); };",
  },
  minify: true,
  charset: "utf8",
});
const shell = await build({
  entryPoints: ["src/gas/page.ts"], bundle: true, format: "iife",
  globalName: "FamilyPage_", platform: "neutral", target: "es2020",
  write: false, minify: true, charset: "utf8",
});
const wrappers = `\nfunction doGet(e) { return FamilyPage_.page(); }
function familyRpc(request) { return familyRuntime_().rpc(request); }
function setupFamilyEvent_() { return familyRuntime_().setup(); }
function createOwnerInvite_() { return familyRuntime_().ownerInvite(); }
function backupFamilyEvent_() { return familyRuntime_().backup(); }
function restoreFamilyEvent_() { return familyRuntime_().restore(); }
function setupFamilyEvent() { return familyRuntime_().maintenance('setup'); }
function createOwnerInvite() { return familyRuntime_().maintenance('invite'); }
function backupFamilyEvent() { return familyRuntime_().maintenance('backup'); }
function restoreFamilyEvent() { return familyRuntime_().maintenance('restore'); }
function compactFamilyStorage() { return familyRuntime_().maintenance('compact'); }
`;
await writeFile("gas-dist/Code.gs", shell.outputFiles[0].text +
  "\nvar FamilyRuntime_; function familyRuntime_(){ if(!FamilyRuntime_){\n" +
  server.outputFiles[0].text + "\nFamilyRuntime_=FamilyEvent_;} return FamilyRuntime_;}\n" + wrappers);
let adapter = await readFile("src/client/app.js", "utf8");
adapter = adapter.replace(
  "const localKey='family-event-cache-v1';",
  "const localKey='family-event-gas-v1-'+window.FAMILY_GAS.appKey;",
);
adapter = adapter.replace(
  "if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});",
  "",
);
adapter = adapter.replace(
  "setInterval(()=>{if(person&&navigator.onLine)refresh();},30000);",
  "",
);
adapter = adapter.replace(/boot\(\);\s*$/, "");
adapter = adapter.replace("history.replaceState(null,'','#'+id);", "");
const source =
  "import QRCode from 'qrcode/lib/browser.js';\n" +
  (await readFile("dist/generated/views.js", "utf8")) +
  "\n" +
  adapter +
  "\n" +
  (await readFile("src/gas/client.js", "utf8")).replace(/boot\(\);\s*$/, "") +
  "\n" + await readFile("src/client/live.js","utf8") +
  "\n" + await readFile("src/client/training-notices.js","utf8") + "\n" + await readFile("src/client/journal.js","utf8") + "\nboot();";
const browser = await build({
  stdin: {
    contents: source,
    resolveDir: process.cwd(),
    sourcefile: "gas-client.js",
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  write: false,
  minify: true,
  charset: "utf8",
});
await writeFile(
  "gas-dist/Client.html",
  "<script>\n" +
    browser.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") +
    "\n</script>",
);
const css =
  (await readFile("dist/public/app.css", "utf8")) + await readFile("src/client/live.css","utf8") + await readFile("src/client/journal.css","utf8") +
  "\n.invite-code{overflow-wrap:anywhere;user-select:all}.offline-tools{display:grid;gap:10px}";
await writeFile("gas-dist/Styles.html", "<style>" + css + "</style>");
let html = await readFile("public/index.html", "utf8");
html = html
  .replace('<link rel="manifest" href="/manifest.webmanifest">', "")
  .replace('<link rel="icon" href="/icon.svg">', "")
  .replace(
    '<link rel="stylesheet" href="/app.css">',
    () => "<style>" + css + "</style>",
  )
  .replace(
    '<script defer src="/app.js"></script>',
    '<base target="_top"><meta name="referrer" content="no-referrer"><script>window.FAMILY_GAS = __FAMILY_GAS_BOOTSTRAP__;</script>',
  );
html = html.replace(
  "</body>",
  () => "<script>" + browser.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") + "</script></body>",
);
await writeFile("gas-dist/Index.html", html);
const offline = html
  .replace(
    "window.FAMILY_GAS = __FAMILY_GAS_BOOTSTRAP__;",
    "window.FAMILY_OFFLINE = __FAMILY_OFFLINE_PAYLOAD__; window.FAMILY_GAS=window.FAMILY_OFFLINE.gas;",
  );
await writeFile("gas-dist/Offline.html", offline);
await cp("gas/appsscript.json", "gas-dist/appsscript.json");
console.log(
  "GAS build ready: private owner execution, RPC, original UI, offline companion.",
);
