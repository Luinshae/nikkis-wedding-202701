import { test, expect, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
const ui = (page: Page) => page.frameLocator("iframe");
test('interactive saves render the committed response without a second state request',async({page})=>{
  const app=await login(page,'小綠');
  await app.locator('#mobile [data-action="page:chat"]').click();
  let stateReads=0,requestedSnapshot=false;
  page.on('request',request=>{
    if(!request.url().endsWith('/rpc'))return;
    const body=request.postDataJSON();
    if(body.path==='/api/state')stateReads++;
    if(body.path==='/api/commands'&&body.body.type==='message.send')requestedSnapshot=body.withSnapshot===true;
  });
  await app.locator('#message').fill('儲存一次往返驗收');
  await app.locator('[data-action="send"]').click();
  await expect(app.locator('#main')).toContainText('儲存一次往返驗收');
  await expect(app.locator('#message')).toHaveValue('');
  expect(requestedSnapshot).toBe(true);expect(stateReads).toBe(0);
});
test("finishing reconnect does not reopen the account dialog after the user closes it", async ({page}) => {
  const app=await login(page,'小綠');
  await app.locator('#connection [data-action="account"]').click();
  let release!:()=>void,captured!:()=>void;
  const held=new Promise<void>(r=>release=r),ready=new Promise<void>(r=>captured=r);
  await page.route('**/rpc',async route=>{
    if(route.request().postDataJSON().path!=='/api/state')return route.continue();
    captured();await held;await route.continue();
  });
  await app.locator('[data-action="reconnect"]').click();await ready;
  await app.locator('[data-action="close"]').click();
  const finished=page.waitForResponse(r=>r.url().endsWith('/rpc')&&r.request().postDataJSON().path==='/api/state');
  release();await (await finished).finished();
  await expect(app.locator('#modal')).not.toBeVisible();
  await app.locator('#mobile [data-action="page:chat"]').click();
  await expect(app.locator('#message')).toBeVisible();
});
test("unchanged data still refreshes time-sensitive work when server minute advances", async ({ page }) => {
  const app = await login(page, '小綠');
  await app.locator('#mobile [data-action="page:work"]').click();
  await expect(app.locator('.work-time-context time')).toHaveText('12:25');
  await page.route('**/rpc', async route => {
    if (route.request().postDataJSON().path !== '/api/poll') return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    json.result.clock = 780;
    if (json.result.snapshot) json.result.snapshot.clock = 780;
    await route.fulfill({ response, json });
  });
  await expect(app.locator('.work-time-context time')).toHaveText('13:00');
});
test("a delayed older poll cannot replace a newer successful command", async ({ page }) => {
  const app = await login(page, "小綠");
  let release!: () => void, captured!: () => void;
  const held = new Promise<void>(r => release = r);
  const ready = new Promise<void>(r => captured = r);
  let intercepted = false;
  await page.route("**/rpc", async route => {
    const request = route.request().postDataJSON();
    if (request.path !== "/api/poll" || intercepted) return route.continue();
    intercepted = true;
    const response = await route.fetch({ postData: { ...request, body: { revision: -1 } } });
    const json = await response.json();
    expect(json.result.snapshot).toBeTruthy();
    captured();
    await held;
    await route.fulfill({ response, json });
  });
  await ready;
  await app.locator('#mobile [data-action="page:chat"]').click();
  await app.locator('#message').fill('新回報不得被較慢的舊資料蓋掉');
  await app.locator('[data-action="send"]').click();
  await expect(app.locator('#main')).toContainText('新回報不得被較慢的舊資料蓋掉');
  const response = page.waitForResponse(r => r.url().endsWith('/rpc') && r.request().postDataJSON().path === '/api/poll');
  release();
  await (await response).finished();
  await page.waitForTimeout(500);
  await expect(app.locator('#main')).toContainText('新回報不得被較慢的舊資料蓋掉');
});

test("nine isolated clients can open and report concurrently without losing messages", async ({ browser }) => {
  const names = ['姵吟','啓瑋','小綠','靖翔','婕儀','姿頤','黃囍','KOKO','曉萍'];
  const contexts = await Promise.all(names.map(() => browser.newContext()));
  try {
    const apps = await Promise.all(contexts.map(async (context, i) => {
      const page = await context.newPage();
      return login(page, names[i]);
    }));
    await Promise.all(apps.map(async (app, i) => {
      await app.locator('#mobile [data-action="page:chat"]').click();
      await app.locator('#message').fill('九人同時回報驗收：'+names[i]);
      await app.locator('[data-action="send"]').click();
    }));
    for (const name of names)
      await expect(apps[0].locator('#main')).toContainText('九人同時回報驗收：'+name);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
async function login(page: Page, name: string) {
  const r = await (
    await page.request.get("/__test/invite/" + encodeURIComponent(name))
  ).json();
  expect(r.ok).toBe(true);
  await page.goto(r.result.url);
  await expect(
    ui(page).getByRole("heading", { name: "王周府・家宴", exact: true }),
  ).toBeVisible();
  await expect(ui(page).locator("#connection")).toContainText("已同步");
  return ui(page);
}
test.beforeEach(async ({ request }) => {
  await request.post("/__test/reset");
});
test("one-click invitation opens directly, persists after reload, and all nine roles retain pages", async ({
  browser,
}) => {
  for (const name of [
    "姵吟",
    "啓瑋",
    "小綠",
    "靖翔",
    "婕儀",
    "姿頤",
    "黃囍",
    "KOKO",
    "曉萍",
  ]) {
    const context = await browser.newContext(),
      page = await context.newPage(),
      errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const app = await login(page, name);
    await expect(page).toHaveURL(/\/exec$/);
    await app.locator('#mobile [data-action="page:work"]').click();
    await expect(app.locator("#main")).toContainText("我的工作");
    await page.reload();
    await expect(ui(page).locator("#connection")).toContainText("已同步");
    await expect(ui(page).locator("#trainingBar")).toHaveClass(/hide/);
    expect(errors).toEqual([]);
    await context.close();
  }
});
test("original mobile layouts fit 375/390/430/768/1280 and short landscape", async ({
  page,
}) => {
  await login(page, "小綠");
  for (const [width, height] of [
    [375, 812],
    [390, 844],
    [430, 932],
    [768, 1024],
    [1280, 800],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    const app = ui(page);
    await app
      .locator(
        '#mobile [data-action="page:work"], #nav [data-action="page:work"]',
      )
      .filter({ visible: true })
      .click();
    const frame = page.frames().find((f) => f.url().includes("/frame"))!;
    expect(
      await frame.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({ path: `docs/screenshots/gas-work-${width}.png` });
  }
});
test("two clients synchronize messages and attendance; revoke locks the invited user", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext(),
    pa = await a.newPage(),
    pb = await b.newPage();
  const admin = await login(pa, "小綠"),
    staff = await login(pb, "婕儀");
  await admin
    .locator('[data-action="page:chat"]')
    .filter({ visible: true })
    .click();
  await admin.locator("#message").fill("GAS 多人同步驗收");
  await admin.locator('[data-action="send"]').click();
  await staff
    .locator('[data-action="page:chat"]')
    .filter({ visible: true })
    .click();
  await expect(staff.locator("#main")).toContainText("GAS 多人同步驗收");
  await admin
    .locator('[data-action="page:guests"]')
    .filter({ visible: true })
    .click();
  await staff
    .locator('[data-action="page:guests"]')
    .filter({ visible: true })
    .click();
  await Promise.all([
    admin.locator('[data-action="guestcheck:demo-0-7"]').click(),
    staff.locator('[data-action="guestcheck:demo-0-7"]').click(),
  ]);
  await expect(staff.locator(".guest-stats")).toContainText("8 / 12 人到場");
  const token = await pa
    .frames()[1]
    .evaluate(() => localStorage.getItem("family-login:gas-preview"));
  const revoke = await pa.request.post("/rpc", {
    headers: { Origin: "http://127.0.0.1:4313" },
    data: {
      path: "/api/invites/revoke",
      method: "POST",
      token,
      body: { name: "婕儀" },
    },
  });
  expect((await revoke.json()).ok).toBe(true);
  await expect(staff.locator("#inviteLogin")).toBeVisible();
  await a.close();
  await b.close();
});
test("offline queue survives iframe reload and reconnects exactly once", async ({
  page,
  context,
}) => {
  const app = await login(page, "婕儀");
  await app
    .locator('[data-action="page:chat"]')
    .filter({ visible: true })
    .click();
  await context.setOffline(true);
  await app.locator("#message").fill("GAS 離線只送一次");
  await app.locator('[data-action="send"]').click();
  await expect(app.locator('#toast')).toContainText('已暫存，尚未完成同步');
  await expect(app.locator("#connection")).toContainText("離線");
  await context.setOffline(false);
  await page.reload();
  await expect(ui(page).locator("#connection")).toContainText("已同步");
  await ui(page)
    .locator('[data-action="page:chat"]')
    .filter({ visible: true })
    .click();
  await expect(
    ui(page).getByText("GAS 離線只送一次", { exact: true }),
  ).toHaveCount(1);
});
test("private file upload/download uses RPC and iframe-safe blob downloads", async ({
  page,
}) => {
  const bytes=Buffer.alloc(1048676);for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
  const app = await login(page, "小綠");
  await app
    .locator('[data-action="page:work"]')
    .filter({ visible: true })
    .click();
  await app.locator('[data-action="page:resources"]').click();
  await app.locator('[data-action="resource:A04"]').click();
  await app.locator('[data-action="editresource:A04"]').click();
  await app
    .locator("#resourceFile")
    .setInputFiles({
      name: "gas-test.txt",
      mimeType: "text/plain",
      buffer: bytes,
    });
  await app.locator('[data-action="uploadresource:A04"]').click();
  await expect(app.getByRole("link", { name: /下載 gas-test/ })).toBeVisible();
  const download = page.waitForEvent("download");
  await app.getByRole("link", { name: /下載 gas-test/ }).click();
  const saved=await download;
  expect(saved.suggestedFilename()).toBe("gas-test.txt");
  expect(readFileSync((await saved.path())!)).toEqual(bytes);
});
test("downloaded offline workbench opens without network and returns queued reports safely", async ({
  page,
  browser,
}) => {
  const app = await login(page, "婕儀");
  await app.locator('#connection [data-action="account"]').click();
  const downloaded = page.waitForEvent("download");
  await app.locator('[data-action="gasoffline"]').click();
  const file = resolve(".local/gas-offline-test.html");
  await (await downloaded).saveAs(file);
  expect(readFileSync(file, "utf8")).not.toContain('"credential":');
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const offline = await ctx.newPage(),
    errors: string[] = [];
  offline.on("pageerror", (e) => errors.push(e.message));
  await offline.goto(pathToFileURL(file).href);
  await expect(offline.locator("#connection")).toContainText("離線工作台");
  await offline
    .locator('[data-action="page:chat"]')
    .filter({ visible: true })
    .click();
  await offline.locator("#message").fill("離線檔案回報測試");
  await offline.locator('[data-action="send"]').click();
  await expect(offline.locator('#toast')).toContainText('已暫存，尚未完成同步');
  await offline.reload();
  await offline.locator('#connection [data-action="account"]').click();
  const returned = offline.waitForEvent("download");
  await offline.locator('[data-action="gasoutbox"]').click();
  const queue = resolve(".local/gas-offline-return.json");
  await (await returned).saveAs(queue);
  expect(errors).toEqual([]);
  await ctx.close();
  await app.locator("#offlineReturn").setInputFiles(queue);
  await app.locator('[data-action="gasimport"]').click();
  await app.locator('[data-action="reconnect"]').click();
  await expect(app.locator("#connection")).toContainText("已同步");
  await app.locator('[data-action="close"]').click();
  await app
    .locator('[data-action="page:chat"]')
    .filter({ visible: true })
    .click();
  await expect(app.getByText("離線檔案回報測試", { exact: true })).toHaveCount(
    1,
  );
});
test("lost response after an applied high-risk operation reconciles its receipt without repeating", async ({
  page,
}) => {
  const app = await login(page, "小綠");
  let lost = false;
  await page.route("**/rpc", async (route) => {
    const req = route.request().postDataJSON();
    if (
      !lost &&
      req.path === "/api/commands" &&
      req.body?.type === "activity.hold"
    ) {
      lost = true;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await app.locator('[data-action="hold"]').click();
  await expect.poll(() => lost).toBe(true);
  await expect(app.locator("#connection")).toContainText("已同步");
  const token = await page
    .frames()
    .find((f) => f.url().includes("/frame"))!
    .evaluate(() => localStorage.getItem("family-login:gas-preview"));
  const r = await (
    await page.request.post("/rpc", {
      headers: { Origin: "http://127.0.0.1:4313" },
      data: { path: "/api/state", token },
    })
  ).json();
  expect(r.result.state.hold).toBe(true);
  expect(
    r.result.state.logs.filter((x: any) => x.type === "activity.hold"),
  ).toHaveLength(1);
});
test("an edited resource form keeps its original version and cannot overwrite newer metadata", async ({
  page,
  browser,
}) => {
  const app = await login(page, "小綠");
  await app
    .locator('[data-action="page:work"]')
    .filter({ visible: true })
    .click();
  await app.locator('[data-action="page:resources"]').click();
  await app.locator('[data-action="resource:A04"]').click();
  await app.locator('[data-action="editresource:A04"]').click();
  await app.locator("#resourceNote").fill("舊表單內容");
  const ctx = await browser.newContext(),
    other = await ctx.newPage();
  await login(other, "姵吟");
  const token = await other
    .frames()
    .find((f) => f.url().includes("/frame"))!
    .evaluate(() => localStorage.getItem("family-login:gas-preview"));
  const latest = {
    id: crypto.randomUUID(),
    type: "resource.update",
    target: "A04",
    data: { status: "已確認", note: "最新內容", url: "" },
    expected: { "resource:A04": 0 },
  };
  expect(
    (
      await (
        await other.request.post("/rpc", {
          headers: { Origin: "http://127.0.0.1:4313" },
          data: { path: "/api/commands", method: "POST", token, body: latest },
        })
      ).json()
    ).ok,
  ).toBe(true);
  await app.locator('[data-action="saveresource:A04"]').click();
  await expect(app.locator("#actionError")).toContainText("其他人更新");
  await app
    .locator("#resourceFile")
    .setInputFiles({
      name: "stale.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("stale"),
    });
  await app.locator('[data-action="uploadresource:A04"]').click();
  await expect(app.locator("#actionError")).toContainText("資源已被更新");
  await ctx.close();
});
test("the real invitation manager generates a local QR and a usable direct-entry link", async ({
  page,
  browser,
}) => {
  const app = await login(page, "小綠");
  await app
    .locator('[data-action="page:manage"]')
    .filter({ visible: true })
    .click();
  await app.locator('[data-action="page:people"]').click();
  await app.locator('[data-action="invite:靖翔"]').click();
  await app.locator('[data-action="issueinvite:靖翔"]').click();
  await expect(app.locator(".qr-image")).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  const link = (await app.locator(".invite-code").innerText()).trim();
  const ctx = await browser.newContext(),
    family = await ctx.newPage();
  await family.goto(link);
  await expect(ui(family).locator("#mast")).toContainText("靖翔");
  await expect(ui(family).locator("#inviteLogin")).toHaveCount(0);
  await ctx.close();
});

test('restricted browser storage stays usable and clearly identifies temporary-only offline data',async({page})=>{
  await page.addInitScript(()=>{indexedDB.open=()=>{throw new DOMException('Storage denied','SecurityError');};});
  const r=await(await page.request.get('/__test/invite/'+encodeURIComponent('婕儀'))).json();await page.goto(r.result.url);const app=ui(page);await expect(app.locator('#mast')).toContainText('婕儀');await expect(app.locator('#connection')).toContainText('儲存受限');await app.locator('[data-action="page:chat"]').filter({visible:true}).click();await app.locator('#message').fill('儲存受限仍可線上回報');await app.locator('[data-action="send"]').click();await expect(app.getByText('儲存受限仍可線上回報',{exact:true})).toHaveCount(1);
});

test('GAS phase one keeps announcements in-app, supports targeted confirmation and archive',async({page})=>{
  const app=await login(page,'小綠');
  await app.locator('#mobile [data-action="page:chat"]').click();
  await app.locator('[data-action="announce"]').click();
  await app.locator('#noticeText').fill('第一階段置頂測試');
  await app.locator('#trialPeriod').selectOption('important');
  await app.locator('#trialConfirmMode').selectOption('selected');
  await app.locator('input[name=trialConfirm][value="靖翔"]').check();
  await expect(app.locator('#publishReview')).toContainText('未啟用');
  await expect(app.locator('#publishReview')).toContainText('靖翔');
  await app.locator('[data-action="saveannounce"]').click();
  await app.locator('.digest-open').click();
  const row=app.locator('.trial-notice').filter({hasText:'第一階段置頂測試'}).first();
  await expect(row).toContainText('1 人待確認');
  await row.locator('.trial-title').click();
  await app.locator('[data-action^="trialwithdraw:"]').click();
  await app.getByRole('button',{name:'確認',exact:true}).click();
  await expect(app.locator('#modal')).not.toBeVisible();
  await app.locator('#topNotices [data-action="noticehistory"]').click();
  await expect(app.locator('.notice-history button').filter({hasText:'第一階段置頂測試'}).first()).toContainText('手動撤下');
});

test("GAS personal code sign-in on a second browser with compact task checks",async({page,browser})=>{
  const a=await login(page,'姵吟'),other=await browser.newPage({viewport:{width:375,height:812}});
  try{
    await a.locator('#connection [data-action="account"]').click();
    for(const act of ['access:姵吟','accesscheck:rotate,姵吟','accessdo:rotate,姵吟'])
      await a.locator('[data-action="'+act+'"]').click({timeout:5000});
    const code=await a.locator('#newPersonalCode').innerText({timeout:6000});
    await other.goto('/exec');
    const b=ui(other);
    await b.locator('#inviteCode').fill(code);
    await b.locator('#rememberPersonal').check();
    await b.locator('#inviteLogin button').click();
    await expect(b.locator('#mast')).toContainText('姵吟');
    await other.reload();
    await expect(b.locator('#mast')).toContainText('姵吟');
    await b.locator('#mobile [data-action="page:work"]').click();
    const check=b.locator('button.check').first();
    await expect(check).toBeVisible({timeout:5000});
    const sizes=await check.evaluate(el=>[el.getBoundingClientRect().width,getComputedStyle(el,'::before').left,getComputedStyle(el).backgroundColor]);
    expect(sizes).toEqual([44,'11px','rgba(0, 0, 0, 0)']);
    await page.reload();await expect(a.locator('#mast')).toContainText('姵吟');
  }finally{await other.close();}
});
