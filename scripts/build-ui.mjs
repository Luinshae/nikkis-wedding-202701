// 組出正式站網頁（gas-dist/Index.html）與可直接打開的示範檔（不進版本庫）。
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { build } from "esbuild";
import { resolve, dirname } from "node:path";
const read = (n) => readFile("src/ui/" + n, "utf8");
const FILES = ["core.js", "motion.js", "sync.js", "now.js", "rehearsal.js", "local-clock.js", "views.js", "shell.js", "dialogs.js", "admin.js"];
const IMPORTS = `
import {guestLabel} from "./src/prediction/label.ts";
import QRCode from "qrcode";
import {seed} from "./src/ui/seed.js";
import {applyCommand,requiredVersions} from "./src/server/commands.ts";
import {nowMinute,planDelay,fmt,canWriteGuests,canMoveGuests,fstart as sharedStart,fend as sharedEnd} from "./src/shared/rules.ts";
import {earlyAllowed,unitsOf,isExtra,extraDone,here,namesIn as namesOf,canTick as sharedCanTick} from "./src/shared/units.ts";
import {SEATS,COUPLE_SEAT,seatPos} from "./src/shared/seats.ts";
const namesIn=s=>namesOf(people,s);
`;
const alias = { name: "browser-platform", setup(b) {
  b.onResolve({ filter: /node:crypto$/ }, () => ({ path: "crypto", namespace: "web" }));
  b.onLoad({ filter: /.*/, namespace: "web" }, () => ({ contents: "export const randomUUID=()=>crypto.randomUUID();", loader: "js" }));
  // zod 內含四十多種語言的錯誤訊息，用不到，拿掉可省一半大小
  b.onResolve({ filter: /locales\/index\.js$/ }, () => ({ path: "locales", namespace: "empty" }));
  b.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "export {};", loader: "js" }));
  // 網頁本身不能帶出流程資料，改用登入後才填入的空殼
  b.onResolve({ filter: /\.\/seed\.js$/ }, (a) => /\/src\/server\/commands\.ts$/.test(a.importer) ? { path: resolve("src/ui/seed.js") } : undefined);
} };
const HEAD = '<!doctype html>\n<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>王周府・家宴｜工作台</title>';
const BODY = '<div class="app">\n<header class="mast" id="mast"></header>\n<div id="strip"></div>\n<main id="main"></main>\n<nav class="mobile-nav" id="mobile" aria-label="主選單"></nav>\n</div>\n<dialog id="modal"><div id="dialogbody"></div></dialog>\n<div class="toast hide" id="toast" role="status"></div>';
async function bundle(transport, extra = "") {
  // UI_TEST=1 只給本機自動測試用，正式建置不會帶入
  const test = process.env.UI_TEST === "1", minify = !test;
  const parts = await Promise.all([...FILES, transport, "actions.js"].map(read));
  const r = await build({ stdin: { contents: IMPORTS + "const V16_CLOCK="+(process.env.V16_CLOCK==="1")+";\n" + extra + parts.join("\n") + (test ? "\nwindow.T=s=>eval(s);" : ""), resolveDir: process.cwd(), sourcefile: "ui.js" },
    bundle: true, format: "iife", platform: "browser", target: "es2020", write: false, minify, charset: "utf8", plugins: [alias] });
  return r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
}
export async function buildLive() {
  await mkdir("gas-dist", { recursive: true });
  const js = await bundle("gas.js"), css = await read("style.css");
  await writeFile("gas-dist/Index.html", HEAD + '<base target="_top"><meta name="referrer" content="no-referrer"><script>window.FAMILY_GAS = __FAMILY_GAS_BOOTSTRAP__;</script><style>' + css + "</style></head><body>" + BODY + "<script>" + js + "</script></body></html>\n");
}
export async function buildDemo(guestFile, out) {
  await mkdir(dirname(resolve(out)), { recursive: true });
  const g = await readFile(guestFile, "utf8");
  const js = await bundle("demo.js", 'import {initialState,seed as demoSeed} from "./src/gas/seed.ts";\nconst DEMO_GUESTS=' + g + ";\n");
  await writeFile(out, HEAD + "<style>" + (await read("style.css")) + "</style></head><body>" + BODY + "<script>" + js + "</script></body></html>\n");
}
if (process.argv[2] === "demo") await buildDemo(process.argv[3], process.argv[4]);
