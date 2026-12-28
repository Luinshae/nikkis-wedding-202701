// Keep doGet independent of validation schemas, seed data and business handlers.
export function page() {
  const p = PropertiesService.getScriptProperties(),
    configuredUrl = p.getProperty("FAMILY_WEB_APP_URL"),
    url = configuredUrl || ScriptApp.getService().getUrl();
  if (configuredUrl && !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(configuredUrl))
    throw new Error("正式部署網址設定不正確。");
  const bootstrap = JSON.stringify({
    appKey: ScriptApp.getScriptId(), url, gas: true,
    configured: !!p.getProperty("FAMILY_HEAD"),
  }).replace(/</g, "\\u003c");
  // The build has already assembled CSS/JS. No nested template evaluation or
  // private event data is needed to deliver the public shell.
  const html = HtmlService.createHtmlOutputFromFile("Index").getContent()
    .replace("__FAMILY_GAS_BOOTSTRAP__", () => bootstrap);
  return HtmlService.createHtmlOutput(html)
    .setTitle("雙喜宴・家宴｜工作台")
    .addMetaTag("viewport", "width=device-width,initial-scale=1,viewport-fit=cover");
}
