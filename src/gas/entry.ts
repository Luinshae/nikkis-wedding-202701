import {readRundown} from "./rundown.js";
import {staffPrediction,guestPrediction,drawControl} from "./prediction.js";
import { z, ZodError } from "zod";
import { AppError, assert } from "../shared/model.js";
import { nowMinute, planDelay } from "../shared/rules.js";
import { commandSchema } from "../server/commands.js";
import {
  GasStore,
  locked,
  initialize,
  digest,
  uuid,
  clone,
  migrate,
} from "./store.js";
import { seed } from "./seed.js";

const LEGACY_CHUNK = 256 * 1024,
  CHUNK = 1024 * 1024,
  MAX_FILE = 50 * 1024 * 1024;
const requestSchema = z
  .object({
    path: z.string().max(300),
    method: z.enum(["GET", "POST", "PUT"]).default("GET"),
    token: z.string().max(200).optional(),
    withSnapshot: z.boolean().optional(),
    body: z.unknown().optional(),
  })
  .strict();
const resourceId = z
  .string()
  .refine((s) => seed.resources.some((r) => r.id === s));
const props = () => PropertiesService.getScriptProperties();
function runtimeUrl() {
  const configured = props().getProperty("FAMILY_WEB_APP_URL");
  if (configured) {
    assert(/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(configured),
      503, "正式部署網址設定不正確，請由主辦人檢查 FAMILY_WEB_APP_URL。", "SETUP");
    return configured;
  }
  return ScriptApp.getService().getUrl();
}
function fileFolder() {
  return DriveApp.getFolderById(props().getProperty("FAMILY_FILES_FOLDER"));
}
function bootstrapResult(store: GasStore, session: ReturnType<GasStore["authenticate"]>) {
  return {
    config: { mode: store.mode, googleEnabled: false, people: [], gas: true, multiDevice: true, configured: true },
    session: { person: session.person.name, csrf: session.csrf, expires: session.expires,
      googleEnabled: false, appId: store.env.appId },
    snapshot: store.snapshot(session.person.name),
  };
}

export function rpc(input: unknown) {
  try {
    const req = requestSchema.parse(input),
      { path, method } = req;
    if (path === "/api/config" && method === "GET")
      return {
        ok: true,
        result: {
          mode: "production",
          googleEnabled: false,
          people: [],
          gas: true, multiDevice: true,
          configured: !!props().getProperty("FAMILY_HEAD"),
        },
      };
    const body = req.body;
    if(path==="/api/guess" && method==="POST")return {ok:true,result:guestPrediction(body)};
    if(path==="/api/auth/personal" && method==="POST"){
      const d=z.object({code:z.string().regex(/^[a-f0-9]{24}$/),credential:z.string().regex(/^[a-f0-9]{64}$/),remember:z.boolean()}).strict().parse(body);
      return {ok:true,result:locked(()=>{
        const cache=CacheService.getScriptCache(),key="personal:"+digest(d.code.slice(0,8)),count=Number(cache.get(key)||0);
        assert(count<8,429,"此代碼嘗試過於頻繁，請稍後重試。","RATE_LIMIT");
        cache.put(key,String(count+1),600);
        const store=new GasStore();
        store.personal(d.code,d.credential,d.remember);
        cache.put(key,"0",1);
        return {ok:true,bootstrap:bootstrapResult(store,store.authenticate(d.credential))};
      })};
    }
    if (path === "/api/auth/invite" && method === "POST") {
      const d = z
        .object({
          code: z.string().regex(/^[a-f0-9]{64}$/),
          credential: z.string().regex(/^[a-f0-9]{64}$/),
        })
        .strict()
        .parse(body);
      return {
        ok: true,
        result: locked(() => {
          const cache = CacheService.getScriptCache(),
            key = "attempt:" + digest(d.code),
            count = Number(cache.get(key) || 0);
          assert(
            count < 20,
            429,
            "邀請嘗試過於頻繁，請稍後重試。",
            "RATE_LIMIT",
          );
          cache.put(key, String(count + 1), 60);
          const store = new GasStore();
          store.redeem(d.code, d.credential);
          return { ok: true, bootstrap: bootstrapResult(store, store.authenticate(d.credential)) };
        }),
      };
    }
    assert(
      req.token && /^[a-f0-9]{64}$/.test(req.token),
      401,
      "請使用個人邀請連結登入。",
      "AUTH",
    );
    const run = () => {
      const store = new GasStore(),
        session = store.authenticate(req.token),
        name = session.person.name;
      if(path==="/api/rundown" && method==="GET")return readRundown();
      if(path==="/api/participation"&&method==="GET")return (["午宴","晚宴"] as const).flatMap(m=>drawControl(store,session.person,undefined,m).rows).map(r=>({id:r.id,done:!!r.picks}));
      if((path==="/api/draw"||path==="/api/drawDinner") && (method==="GET"||method==="POST"))return drawControl(store,session.person,method==="GET"?undefined:body,path==="/api/drawDinner"?"晚宴":"午宴");
      if(path==="/api/prediction" && method==="POST")return staffPrediction(store,session.person,body,runtimeUrl());
      const admin = () =>
        assert(session.person.admin, 403, "此操作僅限管理者。", "FORBIDDEN");
      if (path === "/api/bootstrap" && method === "GET")
        return bootstrapResult(store, session);
      if (path === "/api/session" && method === "GET")
        return {
          person: name,
          csrf: session.csrf,
          expires: session.expires,
          googleEnabled: false,
          appId: store.env.appId,
        };
      if (path === "/api/state" && method === "GET")
        return store.snapshot(name);
      if (path === "/api/poll" && method === "POST") {
        const {revision,planVersion}=z.object({revision:z.number().int(),planVersion:z.number().optional()}).parse(body);
        return {
          revision: store.env.state.revision,
          serverTime: new Date().toISOString(),
          clock: nowMinute(store.env.state, store.mode),
          snapshot:
            revision !== store.env.state.revision || (planVersion!==undefined&&planVersion!==store.schedule().version) ? store.snapshot(name) : null,
        };
      }
      if (path === "/api/auth/logout" && method === "POST") {
        delete store.env.sessions[digest(req.token!)];
        store.save(false);
        return { ok: true };
      }
      if (path === "/api/commands" && method === "POST") {
        const result = store.command(name, commandSchema.parse(body));
        // Return only the same role-filtered view as /api/state, after commit.
        // A user disabling their own account falls back to the normal auth check.
        return req.withSnapshot && store.env.state.people.some(p => p.name === name && !p.disabled)
          ? { ...result, snapshot: store.snapshot(name) } : result;
      }
      if (/^\/api\/commands\/[a-f0-9-]{36}$/.test(path) && method === "GET") {
        const receipt =
          store.env.receipts[digest(name + "\n" + path.split("/").pop())];
        assert(receipt, 404, "伺服器尚未確認此操作。", "NO_RECEIPT");
        return { revision: receipt.revision, confirmed: true };
      }
      if (path === "/api/schedule/preview" && method === "POST") {
        admin();
        const d = z
          .object({ id: z.string(), minutes: z.number().int() })
          .parse(body);
        return {
          shifts: planDelay(
            store.schedule().data,
            store.env.state,
            d.id,
            d.minutes,
            nowMinute(store.env.state, store.mode),
          ),
          version: store.env.state.versions.schedule || 0,
        };
      }
      if(path==="/api/access" && method==="POST"){
        const d=z.object({name:z.string(),action:z.enum(["rotate","remove","others"])}).strict().parse(body);
        return store.access(d.name,name,digest(req.token!),d.action);
      }
      if (path === "/api/invites" && method === "GET") {
        admin();
        return store.inviteList();
      }
      if (path === "/api/invites" && method === "POST") {
        admin();
        const d = z.object({ name: z.string() }).parse(body),
          url = runtimeUrl();
        assert(
          url && url.endsWith("/exec"),
          503,
          "請先完成正式網頁應用程式部署，再核發邀請。",
        );
        const i = store.invite(d.name, name);
        return { ...i, url: url + "#invite=" + i.value };
      }
      if (path === "/api/invites/revoke" && method === "POST") {
        admin();
        return store.revoke(
          z.object({ name: z.string() }).parse(body).name,
          name,
        );
      }
      if (path === "/api/export" && method === "GET") {
        admin();
        const state = store.read();
        state.people = state.people.map(({ googleSub, email, ...p }) => p);
        return {
          schema: 1,
          mode: store.mode,
          exportedAt: new Date().toISOString(),
          data: store.schedule().data,
          state,
        };
      }
      if (path === "/api/offline-rundown" && method === "GET")
        return store.snapshot(name);
      if (path === "/api/uploads/begin" && method === "POST") {
        admin();
        const d = z
          .object({
            id: z.string().uuid(),
            resource: resourceId,
            name: z
              .string()
              .max(239)
              .regex(
                /\.(pdf|txt|csv|png|jpe?g|webp|mp4|mov|mp3|m4a|wav|zip|docx|xlsx|pptx)$/i,
              ),
            type: z.string().max(100),
            size: z.number().int().min(1).max(MAX_FILE),
            expected: z.number().int().min(0),
          })
          .strict()
          .parse(body);
        const previous = store.env.uploads[d.id];
        if (previous) {
          assert(
            previous.person === name &&
              previous.resource === d.resource &&
              previous.name === d.name &&
              previous.size === d.size &&
              previous.expected === d.expected,
            409,
            "上傳編號已用於其他檔案。",
          );
          return { id: d.id, chunkSize: previous.chunkSize || LEGACY_CHUNK };
        }
        assert(
          (store.env.state.versions["resource:" + d.resource] || 0) ===
            d.expected,
          409,
          "資源已被更新，請重新開啟表單。",
          "CONFLICT",
        );
        assert(
          Object.values(store.env.uploads).filter(
            (u) => !u.committed && u.expires > Date.now(),
          ).length < 20,
          429,
          "待完成上傳過多，請先完成現有上傳。",
        );
        store.env.uploads[d.id] = {
          ...d,
          chunkSize: CHUNK,
          person: name,
          expires: Date.now() + 2 * 3600000,
          chunks: {},
        };
        store.save(false);
        return { id: d.id, chunkSize: CHUNK };
      }
      if (path === "/api/uploads/chunk" && method === "POST") {
        admin();
        const d = z
            .object({
              id: z.string().uuid(),
              index: z.number().int().min(0).max(199),
              base64: z
                .string()
                .max(Math.ceil(CHUNK / 3) * 4)
                .regex(/^[A-Za-z0-9+/]*={0,2}$/),
            })
            .parse(body),
          u = store.env.uploads[d.id];
        assert(
          u && u.person === name && u.expires > Date.now() && !u.committed,
          404,
          "上傳工作已到期或不存在。",
        );
        const bytes = Utilities.base64Decode(d.base64),
          chunkSize = u.chunkSize || LEGACY_CHUNK,
          expected = Math.min(chunkSize, u.size - d.index * chunkSize);
        assert(
          expected > 0 && bytes.length === expected,
          422,
          "檔案分塊大小不符。",
        );
        const hash = digest(d.base64),
          old = u.chunks[d.index];
        if (old) {
          assert(old.hash === hash, 409, "分塊內容與原資料不同。");
          return { ok: true };
        }
        const file = fileFolder().createFile(
          Utilities.newBlob(
            bytes,
            "application/octet-stream",
            d.id + "-" + d.index + ".part",
          ),
        );
        u.chunks[d.index] = { id: file.getId(), hash, size: bytes.length };
        store.save(false);
        return { ok: true };
      }
      if (path === "/api/uploads/commit" && method === "POST") {
        admin();
        const d = z.object({ id: z.string().uuid() }).parse(body),
          u = store.env.uploads[d.id];
        assert(u && u.person === name, 404, "上傳不存在。");
        if (u.committed) return { ok: true, duplicate: true };
        assert(u.expires > Date.now(), 409, "上傳已到期。");
        assert(
          (store.env.state.versions["resource:" + u.resource] || 0) ===
            u.expected,
          409,
          "資源已更新，請重新檢查最新資料。",
          "CONFLICT",
        );
        const count = Math.ceil(u.size / (u.chunkSize || LEGACY_CHUNK)),
          chunks = Array.from({ length: count }, (_, i) => u.chunks[i]);
        assert(
          chunks.every(Boolean) &&
            chunks.reduce((n, c) => n + c.size, 0) === u.size,
          422,
          "檔案尚未完整上傳。",
        );
        store.env.files[d.id] = {
          chunks: chunks.map((c) => c.id),
          size: u.size,
          name: u.name,
          type: u.type,
        };
        store.env.state.resourceEdits[u.resource] = {
          ...store.env.state.resourceEdits[u.resource],
          file: { id: d.id, name: u.name, size: u.size, type: u.type },
        };
        store.env.state.versions["resource:" + u.resource] = u.expected + 1;
        u.committed = true;
        store.audit(
          name,
          "上傳資源 " + u.resource,
          "resource.upload",
          u.resource,
        );
        store.save();
        return { ok: true };
      }
      if (path === "/api/files/meta" && method === "POST") {
        const d = z.object({ resource: resourceId }).parse(body),
          file = store.env.state.resourceEdits[d.resource]?.file;
        assert(file, 404, "此資源尚未附上檔案。");
        const content = store.env.files[file.id];
        assert(content, 404, "附件資料不存在。");
        return { ...file, chunks: content.chunks.length };
      }
      if (path === "/api/files/chunk" && method === "POST") {
        const d = z
            .object({
              resource: resourceId,
              file: z.string().uuid(),
              index: z.number().int().min(0).max(199),
            })
            .parse(body),
          file = store.env.state.resourceEdits[d.resource]?.file;
        assert(file && file.id === d.file, 409, "附件已更新，請重新下載。");
        const fileId = store.env.files[d.file]?.chunks[d.index];
        assert(fileId, 404, "分塊不存在。");
        return {
          base64: Utilities.base64Encode(
            DriveApp.getFileById(fileId).getBlob().getBytes(),
          ),
        };
      }
      throw new AppError(404, "功能路徑不存在。", "NOT_FOUND");
    };
    const readonly =
      method === "GET" ||
      [
        "/api/poll",
        "/api/schedule/preview",
        "/api/files/meta",
        "/api/files/chunk",
      ].includes(path);
    return { ok: true, result: readonly ? run() : locked(run) };
  } catch (e) {
    if (e instanceof ZodError)
      return {
        ok: false,
        status: 422,
        code: "VALIDATION",
        error:
          "資料格式不正確：" + e.issues.map((i) => i.path.join(".")).join("、"),
      };
    if (e instanceof AppError)
      return { ok: false, status: e.status, code: e.code, error: e.message };
    return {
      ok: false,
      status: 503,
      code: "SERVER",
      error: "Google 服務暫時無法完成操作，請稍後重試。",
    };
  }
}

export function setup() {
  const result = initialize();
  Logger.log(
    result.alreadyInitialized
      ? "已初始化；保留既有資料。"
      : "已建立私人資料夾與正式空白資料。",
  );
  return result;
}
// Google hides trailing-underscore functions from the editor's Run menu.
// These editor entry points require Google's authenticated owner identity;
// invite credentials or a client-supplied email never satisfy this check.
export function maintenance(action: string) {
  const owner = (props().getProperty("FAMILY_OWNER_EMAIL") || "").trim().toLowerCase();
  assert(
    !!owner && Session.getActiveUser().getEmail().toLowerCase() === owner &&
      Session.getEffectiveUser().getEmail().toLowerCase() === owner,
    403,
    "此維護功能僅限指定主辦人從 Apps Script 編輯器執行。",
    "FORBIDDEN",
  );
  switch (action) {
    case "setup": return setup();
    case "invite": return ownerInvite();
    case "backup": return backup();
    case "restore": return restore();
    case "compact": return locked(() => {
      const store = new GasStore();
      store.save(false);
      Logger.log("已將登入紀錄併入私人快照；既有邀請與登入不變。");
      return { ok: true };
    });
    default: throw new Error("Unknown maintenance action");
  }
}
export function ownerInvite() {
  return locked(() => {
    const store = new GasStore(),
      name = props().getProperty("FAMILY_OWNER_NAME") || "小綠";
    assert(store.actor(name).admin, 403, "初始管理者必須是活動主人或總控。");
    const url = runtimeUrl();
    assert(url && url.endsWith("/exec"), 503, "請先完成網頁應用程式部署。");
    const i = store.invite(name, name),
      link = url + "#invite=" + i.value;
    Logger.log("僅限主辦人使用的單次邀請（72 小時）：" + link);
    return link;
  });
}
export function backup() {
  return locked(() => {
    const store = new GasStore(),
      folder = DriveApp.getFolderById(
        props().getProperty("FAMILY_BACKUP_FOLDER"),
      ).createFolder("backup-" + new Date().toISOString()),
      env = clone(store.env),
      files = folder.createFolder("附件");
    env.personalCodes = {};
    env.sessions = {};
    env.invites = {};
    env.uploads = {};
    for (const f of Object.values(env.files))
      f.chunks = f.chunks.map((id) =>
        DriveApp.getFileById(id).makeCopy(files).getId(),
      );
    folder.createFile(
      Utilities.newBlob(JSON.stringify(env), "application/json", "backup.json"),
    );
    Logger.log("私人備份資料夾：" + folder.getId());
    return folder.getId();
  });
}
export function restore() {
  return locked(() => {
    const id = props().getProperty("FAMILY_RESTORE_FOLDER");
    assert(id, 422, "請在指令碼屬性設定 FAMILY_RESTORE_FOLDER。");
    const it = DriveApp.getFolderById(id).getFilesByName("backup.json");
    assert(it.hasNext(), 404, "找不到備份。");
    const env = migrate(
        it.next().getBlob().getDataAsString("UTF-8"),
      ),
      store = new GasStore();
    assert(
      env.schema === 1 &&
        env.mode === "production" &&
        env.appId === store.env.appId,
      422,
      "備份不屬於此正式活動。",
    );
    for (const f of Object.values(env.files))
      for (const part of f.chunks) DriveApp.getFileById(part).getSize();
    env.personalCodes = {};
    env.sessions = {};
    env.invites = {};
    env.uploads = {};
    env.state.revision =
      Math.max(store.env.state.revision, env.state.revision) + 1;
    store.env = env;
    store.audit("主辦人", "由私人備份還原；所有登入已撤銷", "backup.restore");
    store.save();
    Logger.log("已還原。請重新產生主辦人邀請。");
    return { ok: true };
  });
}
