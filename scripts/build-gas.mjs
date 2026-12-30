import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import { build } from "esbuild";
import { resolve } from "node:path";
import { buildLive } from "./build-ui.mjs";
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
const wrappers = `\nfunction doGet(e) { return e && e.parameter && e.parameter.view==="guess" ? HtmlService.createHtmlOutputFromFile("Guess").setTitle("饅頭王抓周記").addMetaTag("viewport","width=device-width,initial-scale=1,viewport-fit=cover") : FamilyPage_.page(); }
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
await buildLive();
await cp("src/prediction/Guess.html","gas-dist/Guess.html");
await cp("gas/appsscript.json", "gas-dist/appsscript.json");
console.log(
  "GAS 建置完成：gas-dist/Code.gs、Index.html、appsscript.json",
);
