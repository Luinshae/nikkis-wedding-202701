// 多支手機同時操作的實測：每個人都是獨立瀏覽器，用各自的一次性連結登入，跑正式模式。
import { test, expect, type Browser, type Page, type FrameLocator } from "@playwright/test";
type Phone = { page: Page; ui: FrameLocator; errors: string[] };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date());
async function phone(browser: Browser, name: string): Promise<Phone> {
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, reducedMotion: "reduce" }), page = await context.newPage(), errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const r = await (await page.request.get("/__test/invite/" + encodeURIComponent(name))).json();
  await page.goto(r.result.url.replace(/^.*\/exec/, "/exec"));
  const ui = page.frameLocator("iframe");
  await expect(ui.locator(".me")).toContainText(name);
  if(await ui.locator(".practice-label").count()){
    await ui.locator(".me").click();
    await ui.locator('[data-action=rehearse]').click();
    await ui.locator('[data-action=realclock]').click();
    await expect(ui.locator(".practice-label")).toHaveCount(0);
  }
  return { page, ui, errors };
}
const tab = (p: Phone, n: string) => p.ui.locator(".mobile-nav button", { hasText: n }).click();
const tick = (p: Phone, text: string) => p.ui.locator(".it", { hasText: text }).locator(".tick");
const sync = async (p: Phone) => { await p.ui.locator(".me").click(); await p.ui.getByRole("button", { name: "重新同步" }).click(); await expect(p.ui.locator("#toast")).toContainText("已是最新"); };
const csv = "編號,姓名,場次,分組,誰的客人,座位位置,桌名,喜餅,出席狀況\r\na1,測試甲,午宴,同事,姵吟,左上,同事桌,2,\r\na2,\"測試,乙\",午宴,同事,姵吟,左上,同事桌,,\r\na3,測試丙,午宴,同學,啓瑋,右上,同學桌,1,不出席\r\nb1,測試丁,晚宴,同學,啓瑋,右上,同學桌,,\r\n";
test.describe.configure({ mode: "serial" });

test("登入、設定、匯入到多人同步的一整套流程", async ({ browser }) => {
  test.setTimeout(240000);
  const admin = await phone(browser, "小綠"), a = admin.ui;
  // 預覽不需要設定活動日期，不能送出共用操作。
  const commands:string[]=[];
  admin.page.on("request",req=>{if(req.postData()?.includes("/api/commands"))commands.push(req.url())});
  await a.locator('.me').click();
  await a.locator('[data-action="rehearse"]').click();
  await expect(a.locator("#planOutput")).toContainText("啓瑋梳化");
  await a.locator("#planPerson").selectOption("曉萍");
  await a.locator("#planTime").fill("08:59");
  await expect(a.locator('[data-plan="now"] [data-plan-task="P02-R01"]')).toHaveCount(0);
  await a.locator('[data-minute="09:00"]').click();
  await expect(a.locator('[data-plan="now"]')).toContainText("曉萍梳化");
  await a.locator('#planStage').selectOption('12:30');
  await expect(a.locator('#planTime')).toHaveValue("12:30");
  await a.locator('dialog .icon-close').click();
  expect(commands).toEqual([]);
  await expect(a.locator(".me")).toContainText("小綠");
  // 還沒設定日期時不能開始
  await expect(a.locator(".headline")).toHaveText("還沒設定活動日期");
  await a.getByRole("button", { name: "設定活動日期" }).click();
  await a.locator("#eventDate").fill(today());
  await a.getByRole("button", { name: "儲存日期" }).click();
  await expect(a.locator(".headline")).toHaveText("還沒開始");
  // 名單有錯會指出是哪一列；正確才匯入
  await tab(admin, "賓客");
  await a.getByRole("button", { name: "匯入賓客名單" }).click();
  await a.locator("#guestFile").setInputFiles({ name: "壞.csv", mimeType: "text/csv", buffer: Buffer.from("姓名,場次,座位位置\n某人,早餐,左上\n") });
  await expect(a.locator("#guestPreview")).toContainText("第 2 列（某人）場次");
  await a.locator("#guestFile").setInputFiles({ name: "名單.csv", mimeType: "text/csv", buffer: Buffer.from("\ufeff" + csv) });
  await expect(a.locator("#guestPreview")).toContainText("午宴 2 人會來，喜餅 2 份");
  await a.getByRole("button", { name: "確認匯入" }).click();
  await a.locator('[data-action="session:午宴"]').click();await expect(a.locator(".floor")).toContainText("同事桌");

  const jing = await phone(browser, "靖翔"), yi = await phone(browser, "資頤"), koko = await phone(browser, "KOKO"), wei = await phone(browser, "承偉"), hu = await phone(browser, "Hu");
  const everyone = [admin, jing, yi, koko, wei, hu];
  await expect(jing.ui.locator('[data-action="rehearse"]')).toHaveCount(0);
  // 管理者有設定選單，工作人員沒有
  await jing.ui.locator(".me").click();
  await expect(jing.ui.locator("dialog")).not.toContainText("事前設定");
  await jing.ui.getByRole("button", { name: "關閉" }).click();
  await expect(jing.ui.getByRole("button", { name: /^開始/ })).toHaveCount(0);

  // 開始流程，其他手機同步看到
  await tab(admin, "現在");
  await a.locator(".focus-tools .solid").click();
  await expect(a.locator(".focus .label")).not.toHaveText("準備中");
  await sync(jing);
  await expect(jing.ui.locator(".focus")).toContainText("梳化");

  // 任何人都能廣播，所有人看得到；只有本人和管理者能撤下
  await tab(koko, "廣播");
  await koko.ui.getByRole("button", { name: "發廣播" }).click();
  await koko.ui.locator("#castText").fill("麥克風換電池");
  await koko.ui.getByRole("button", { name: "發送給所有人" }).click();
  await expect(koko.ui.locator(".cast")).toContainText("麥克風換電池");
  await expect(koko.ui.locator(".cast")).not.toContainText("等待送出");
  await sync(jing);
  await expect(jing.ui.locator("#strip")).toContainText("麥克風換電池");
  await tab(jing, "廣播");
  await expect(jing.ui.locator(".cast button")).toHaveCount(0);
  await koko.ui.locator(".cast button").click();
  await koko.ui.getByRole("button",{name:"撤下這則廣播"}).click();
  await koko.ui.locator("dialog .danger").click();
  await expect(koko.ui.locator("#main")).not.toContainText("麥克風換電池");
  await sync(jing);
  await expect(jing.ui.locator("#main")).not.toContainText("麥克風換電池");

  // 臨時交辦：自動廣播、對方打勾、大家看到完成
  await a.getByRole("button", { name: "臨時交辦" }).click();
  await a.locator("#taskname").fill("搬兩張椅子");
  await a.locator("input[value=靖翔]").check();
  await a.getByRole("button", { name: "發出交辦" }).click();
  await expect(a.locator(".cast")).toContainText("還沒完成");
  await sync(jing); await tab(jing, "現在");
  await tick(jing, "搬兩張椅子").click();
  await expect(tick(jing, "搬兩張椅子")).toHaveAttribute("aria-checked", "true");
  await sync(koko);
  await expect(koko.ui.locator(".cast")).toContainText("已完成");

  // 兩個人同時報到同一位，只算一次；喜餅一起算
  await tab(yi, "賓客"); await yi.ui.locator('[data-action="session:午宴"]').click(); await tab(admin, "賓客");
  for(const p of [yi,admin]) await p.ui.locator(".tb",{hasText:"同事桌"}).click();
  await Promise.all([yi,admin].map(p=>p.ui.locator("dialog .guestrow",{hasText:"測試甲"}).getByRole("button",{name:"報到並給餅"}).click()));
  for(const p of [yi,admin]){
    await expect(p.ui.locator(".guest-nums")).toContainText("到場 1／2");
    await p.ui.locator('dialog [data-action="close"]').click();
  }
  await sync(yi); await expect(yi.ui.locator(".guest-nums")).toContainText("喜餅已給 2／2");
  await expect(yi.ui.locator(".alert-strip.bad")).toHaveCount(0);
  await expect(yi.ui.locator(".plan")).not.toContainText("測試甲");
  await expect(yi.ui.locator(".plan")).toContainText("1 / 2 到場");
  await expect(yi.ui.locator("#directory")).toHaveCount(0);
  const planSize=async()=>{
    const plan=yi.ui.locator(".plan");
    await expect(plan).toBeVisible();
    return plan.evaluate(e=>{const r=e.getBoundingClientRect();return [r.width,r.height]});
  };
  const before=await planSize();
  expect(before.every(n=>n>0)).toBe(true);
  await yi.ui.locator("#guestSearch").fill("測試甲");
  await expect(yi.ui.locator(".plan .match-seat")).toContainText("同事桌");
  await expect(yi.ui.locator("#directory .guestrow",{hasText:"測試甲"})).toContainText("已到");
  await expect.poll(planSize).toEqual(before);
  await yi.ui.locator("#guestSearch").press("Enter");
  await expect(yi.ui.locator("#directory .guestrow")).toBeInViewport();
  await yi.ui.locator("#guestSearch").fill("");
  // 所有人看得到座位；沒有報到權限的人沒有報到按鈕
  await sync(koko); await tab(koko, "賓客"); await koko.ui.locator('[data-action="session:午宴"]').click(); await koko.ui.locator(".tb", { hasText: "同事桌" }).click();
  await expect(koko.ui.locator("dialog")).toContainText("測試,乙");
  await expect(koko.ui.locator("dialog").getByRole("button", { name: /報到|換桌/ })).toHaveCount(0);
  // 承偉可以換桌
  await sync(wei); await tab(wei, "賓客"); await wei.ui.locator('[data-action="session:午宴"]').click(); await wei.ui.locator(".tb", { hasText: "同事桌" }).click();
  await wei.ui.locator("dialog .guestrow", { hasText: "測試,乙" }).getByRole("button", { name: "換桌" }).click();
  await wei.ui.locator("dialog .tb", { hasText: "中間長桌" }).click();
  await expect(wei.ui.locator("#toast")).toContainText("測試,乙 換到中間長桌");

  await sync(admin);
  // Hold the correction response while checking another guest in.
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  let intercepted=false;
  await admin.page.route("**/rpc", async route=>{
    if(!intercepted&&route.request().postData()?.includes("guest.checkin")){
      intercepted=true;await gate;
    }
    return route.continue();
  });
  const q=a.locator("#guestSearch"),nums=a.locator(".guest-nums");
  await q.fill("測試");
  const first=a.locator("#directory .guestrow",{hasText:"測試甲"});
  const second=a.locator("#directory .guestrow",{hasText:"測試,乙"});
  const undo=async()=>{await first.locator(".icon-undo").click();await first.getByText("誤按報到").click()};
  await undo();
  await expect(first).toContainText("取消中");
  await expect(first.locator("button")).toHaveCount(0);
  await expect(nums).toContainText("喜餅已給 2／2");
  await second.locator(".icon-check").click();
  if(await second.getByText("仍要報到").count())await second.getByText("仍要報到").click();
  await expect(second).toContainText("已到");
  await expect(first).toContainText("取消中");
  release();
  await expect(nums).toContainText("喜餅已給 0／2");
  expect(intercepted).toBe(true);
  await expect(q).toHaveValue("測試");
  await expect(first.locator(".icon-check")).toBeVisible();
  await first.locator(".icon-check").click();
  await sync(admin);
  await expect(nums).toContainText("喜餅已給 2／2");
  await admin.page.context().setOffline(true);
  await undo();
  await expect(first).toContainText("取消待同步");
  await expect(nums).toContainText("喜餅已給 2／2");
  await admin.page.context().setOffline(false);
  await expect(nums).toContainText("喜餅已給 0／2");
  await sync(yi);
  await expect(yi.ui.locator(".guest-nums")).toContainText("喜餅已給 0／2");
  await expect(yi.ui.locator(".guest-nums")).toContainText("到場 1／2");
  // 結束環節，沒做完的一起勾
  await tab(admin, "現在");
  await expect(jing.ui.locator(".flow-control")).toHaveCount(0);
  await a.locator(".flow-control").click();
  await a.locator("dialog [data-action^='delay:']").click();
  await expect(a.locator("#delta")).toBeVisible();
  await a.locator("dialog .dlg-back").click();
  await a.locator("dialog [data-action='hold']").click();
  await expect(a.locator(".focus .chip")).toContainText("暫停中");
  await a.locator(".flow-control").click();
  await a.locator("dialog [data-action='hold']").click();
  await expect(a.locator(".focus .chip")).not.toContainText("暫停中");
  await a.locator(".flow-control").click();
  await a.locator("dialog [data-action=confirmcomplete]").click();
  await a.getByRole("button", { name: /全部打勾並結束|確認結束/ }).click();
  await expect(a.locator(".focus .label")).toContainText("剛結束");
  for (const p of everyone) expect(p.errors).toEqual([]);
});

test("沒網路時先記在手機，連上後補送；回應遺失也不會重複", async ({ browser }) => {
  test.setTimeout(120000);
  const yi = await phone(browser, "資頤"), koko = await phone(browser, "KOKO");
  await tab(yi, "廣播");
  await yi.page.context().setOffline(true);
  await yi.ui.getByRole("button", { name: "發廣播" }).click();
  await yi.ui.locator("#castText").fill("離線時寫的");
  await yi.ui.getByRole("button", { name: "發送給所有人" }).click();
  await expect(yi.ui.locator("#strip")).toContainText("1 筆先記在這支手機");
  await expect(yi.ui.locator(".cast")).toContainText("等待送出");
  await yi.page.context().setOffline(false);
  await expect(yi.ui.locator(".cast")).not.toContainText("等待送出");
  await expect(yi.ui.locator("#strip")).toBeEmpty();
  await sync(koko); await expect(koko.ui.locator("#strip")).toContainText("離線時寫的");

  // 伺服器存好了，但回應在路上不見：再試一次不能變成兩則
  let dropped = 0;
  await yi.page.route("**/rpc", async (route) => {
    if (!dropped && route.request().postData()?.includes("cast.send")) { dropped++; await route.fetch(); return route.abort(); }
    return route.continue();
  });
  await yi.ui.getByRole("button", { name: "發廣播" }).click();
  await yi.ui.locator("#castText").fill("只能出現一次");
  await yi.ui.getByRole("button", { name: "發送給所有人" }).click();
  await expect(yi.ui.locator("#strip")).toContainText("沒有連上網路");
  await yi.ui.locator("#strip button").click();
  await expect(yi.ui.locator("#strip")).toBeEmpty();
  expect(dropped).toBe(1);
  await expect(yi.ui.locator("#main p", { hasText: "只能出現一次" })).toHaveCount(1);
  // 重新整理後仍在登入狀態
  await yi.page.reload();
  await expect(yi.ui.locator(".me")).toContainText("資頤");
  expect(yi.errors).toEqual([]);
});

test("管理者發連結、撤換後舊手機失效、正在打字不會被同步洗掉", async ({ browser }) => {
  test.setTimeout(120000);
  const admin = await phone(browser, "小綠"), old = await phone(browser, "Hu"), a = admin.ui;
  await admin.ui.locator(".me").click();
  await a.locator("dialog summary", { hasText: "事前設定" }).click();
  await a.locator("dialog .rowlink", { hasText: "人員與登入" }).click();
  await expect(a.locator("dialog .lineitem")).toHaveCount(11);
  await a.locator("dialog .lineitem", { hasText: "Hu" }).getByRole("button").click();
  await a.locator("dialog .rowlink", { hasText: "一次性連結" }).click();
  await a.getByRole("button", { name: "產生連結", exact: true }).click();
  await expect(a.locator("#inviteUrl")).toHaveValue(/#invite=[a-f0-9]{64}$/);
  const link = await a.locator("#inviteUrl").inputValue();
  await old.ui.locator(".me").click(); await old.ui.getByRole("button", { name: "重新同步" }).click();
  await expect(old.ui.locator("#main")).toContainText("登入已失效");
  await old.ui.locator("#inviteText").fill(link); await old.ui.getByRole("button", { name: "進入" }).click();
  await expect(old.ui.locator(".me")).toContainText("Hu");
  // 打字中有別人的更新
  await a.getByRole("button", { name: "關閉" }).click(); await tab(admin, "廣播");
  await a.getByRole("button", { name: "發廣播" }).click(); await a.locator("#castText").fill("打到一半");
  await tab(old, "廣播"); await old.ui.getByRole("button", { name: "發廣播" }).click(); await old.ui.locator("#castText").fill("Hu 的廣播"); await old.ui.getByRole("button", { name: "發送給所有人" }).click();
  await expect(a.locator("#main")).toContainText("Hu 的廣播", { timeout: 30000 });
  await expect(a.locator("#castText")).toHaveValue("打到一半");
  expect([...admin.errors, ...old.errors]).toEqual([]);
});

test("個人代碼可在第二支手機登入並保持 30 天，換代碼或登出其他裝置立即生效", async ({ browser }) => {
  test.setTimeout(120000);
  const first = await phone(browser, "黃囍");
  const open = async (p: Phone) => { await p.ui.locator(".me").click(); await p.ui.locator("dialog .rowlink", { hasText: "我的登入代碼與裝置" }).click(); };
  const rotate = async () => { await open(first); await expect(first.ui.locator("dialog")).not.toContainText("一次性連結"); await first.ui.locator("dialog .rowlink", { hasText: "可重複使用" }).click(); await first.ui.locator("dialog .primary").click(); const c = await first.ui.locator("#inviteUrl").inputValue(); expect(c).toMatch(/^([a-f0-9]{4}-){5}[a-f0-9]{4}$/); await first.ui.getByRole("button", { name: "關閉" }).click(); return c; };
  const code = await rotate();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 760 }, reducedMotion: "reduce" })).newPage();
  await page.goto("/exec"); const second: Phone = { page, ui: page.frameLocator("iframe"), errors: [] };
  const login = async (c: string) => { await second.ui.locator("#inviteText").fill(c); await second.ui.locator("#rememberMe").check(); await second.ui.getByRole("button", { name: "進入" }).click(); };
  const reply = page.waitForResponse((r) => r.request().postData()?.includes("/api/auth/personal") || false);
  await login(code);
  await expect(second.ui.locator(".me")).toContainText("黃囍");
  expect((await (await reply).json()).result.bootstrap.session.expires).toBeGreaterThan(Date.now() + 29 * 86400000);
  await open(first); await first.ui.locator("dialog .rowlink", { hasText: "登出其他裝置" }).click(); await first.ui.locator("dialog .primary").click();
  await expect(first.ui.locator("#toast")).toContainText("其他裝置已登出");
  await second.ui.locator(".me").click(); await second.ui.getByRole("button", { name: "重新同步" }).click();
  await expect(second.ui.locator("#main")).toContainText("登入已失效");
  const next = await rotate();
  await login(code); await expect(second.ui.locator("#main")).toContainText("個人代碼無效");
  await login(next); await expect(second.ui.locator(".me")).toContainText("黃囍");
});
