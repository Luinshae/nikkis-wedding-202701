// GAS transport is isolated from the shared business views and command outbox.
const gasOffline = !!window.FAMILY_OFFLINE,
  credentialKey = "family-login:" + window.FAMILY_GAS.appKey;
let gasCredential = "",
  gasPollTimer = null,
  gasPollBusy = false,
  gasBooting = false,
  gasPendingInvite = "",
  gasStorageLimited = false;
const memoryCache = new Map();
const startup = window.FAMILY_STARTUP = { shellReadyMs: performance.now() };
const gasApplySnapshot = applySnapshot;
applySnapshot = function (snapshot) {
  // A slow poll must not replace a newer command response or a different login.
  if (sessionInfo?.person && snapshot.person.name !== sessionInfo.person) return;
  if (person?.name === snapshot.person.name && state && snapshot.state.revision < state.revision) return;
  gasApplySnapshot(snapshot);
};
const gasBaseConnection=connection;
connection=function(message=''){
  if(!message&&gasStorageLimited&&person)message=online?'瀏覽器儲存受限 · 請保持網頁開啟':'離線回報只暫存在此頁 · 請先匯出再關閉';
  gasBaseConnection(message);
};
const gasClearLocal=clearLocal;
clearLocal=async function(){await gasClearLocal();memoryCache.clear();};
const idbGet = localGet,
  idbPut = localPut;
localGet = async function (key) {
  try {
    return await idbGet(key);
  } catch {
    gasStorageLimited=true;
    return memoryCache.get(key);
  }
};
localPut = async function (key, value) {
  memoryCache.set(key, value);
  try {
    await idbPut(key, value);
  } catch {gasStorageLimited=true;connection();}
};
function newCredential() {
  return [...crypto.getRandomValues(new Uint8Array(32))]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
async function rememberCredential(value) {
  gasCredential = value;
  try {
    value
      ? localStorage.setItem(credentialKey, value)
      : localStorage.removeItem(credentialKey);
  } catch {}
  await localPut("credential", value);
}
async function readCredential() {
  try {
    gasCredential = localStorage.getItem(credentialKey) || "";
  } catch {}
  gasCredential ||= (await localGet("credential")) || "";
}
function gasCall(path, method = "GET", body, withSnapshot = false) {
  if (gasOffline || !navigator.onLine)
    return Promise.reject(new Error("目前離線，操作會保留在此裝置。"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Google 回應逾時，正在保留操作以供核對。")),
      45000,
    );
    google.script.run
      .withSuccessHandler((r) => {
        clearTimeout(timer);
        if (r?.ok) resolve(r.result);
        else {
          const e = new Error(r?.error || "Google 暫時無法完成操作。");
          e.status = r?.status || 503;
          e.code = r?.code;
          reject(e);
        }
      })
      .withFailureHandler(() => {
        clearTimeout(timer);
        reject(new Error("無法連上 Google，請檢查網路後重試。"));
      })
      .familyRpc({
        path,
        method,
        ...(gasCredential ? { token: gasCredential } : {}),
        ...(body === undefined ? {} : { body }),
        ...(withSnapshot ? { withSnapshot: true } : {}),
      });
  });
}
api = async function (path, options = {}) {
  const method = options.method || "GET";
  if (method === "PUT" && /\/api\/resources\/.+\/file$/.test(path)) {
    const id = decodeURIComponent(path.split("/")[3]);
    return uploadGasFile(
      id,
      options.body,
      modal.open && modalVersions
        ? modalVersions["resource:" + id] || 0
        : Number(options.headers["X-Expected-Version"]),
    );
  }
  const body =
    typeof options.body === "string" ? JSON.parse(options.body) : options.body;
  let result;
  try {
    result = await gasCall(path, method, body, options.withSnapshot === true);
  } catch (e) {
    if (
      path === "/api/commands" &&
      method === "POST" &&
      e.status === 503 &&
      e.code === "SERVER"
    )
      delete e.status;
    throw e;
  }
  if (path === "/api/invites" && method === "POST")
    result.qr = await QRCode.toDataURL(result.url, {
      width: 256,
      margin: 2,
      errorCorrectionLevel: "M",
    });
  return result;
};
async function uploadGasFile(resource, file, expected) {
  const id = crypto.randomUUID(),
    { chunkSize } = await api("/api/uploads/begin", {
      method: "POST",
      body: {
        id,
        resource,
        name: file.name,
        type: file.type || "application/octet-stream",
        size: file.size,
        expected,
      },
    });
  for (
    let offset = 0, index = 0;
    offset < file.size;
    offset += chunkSize, index++
  ) {
    const bytes = new Uint8Array(
      await file.slice(offset, offset + chunkSize).arrayBuffer(),
    );
    let binary = "";
    for (const n of bytes) binary += String.fromCharCode(n);
    await api("/api/uploads/chunk", {
      method: "POST",
      body: { id, index, base64: btoa(binary) },
    });
    connection(
      "正在上傳 " +
        Math.min(100, Math.round(((offset + bytes.length) / file.size) * 100)) +
        "%…",
    );
  }
  return api("/api/uploads/commit", { method: "POST", body: { id } });
}
function saveDownload(name, blob) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.target = "_blank";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function downloadResource(resource) {
  const meta = await api("/api/files/meta", {
      method: "POST",
      body: { resource },
    }),
    parts = [];
  for (let index = 0; index < meta.chunks; index++) {
    const r = await api("/api/files/chunk", {
      method: "POST",
      body: { resource, file: meta.id, index },
    });
    parts.push(Uint8Array.from(atob(r.base64), (x) => x.charCodeAt(0)));
    connection(
      "正在下載 " + Math.round(((index + 1) / meta.chunks) * 100) + "%…",
    );
  }
  saveDownload(meta.name, new Blob(parts, { type: meta.type }));
  connection();
}
document.addEventListener(
  "click",
  async (e) => {
    const a = e.target.closest('a[href^="/api/"]');
    if (!a) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    try {
      const path = a.getAttribute("href");
      if (path.includes("/resources/"))
        await downloadResource(decodeURIComponent(path.split("/")[3]));
      else {
        const result = await api(path);
        saveDownload(
          path === "/api/export" ? "家宴資料備份.json" : "我的流程與工作.json",
          new Blob([JSON.stringify(result, null, 2)], {
            type: "application/json",
          }),
        );
      }
    } catch (err) {
      showError(err);
    }
  },
  true,
);

connectStream = function () {
  stream?.close();
  clearTimeout(gasPollTimer);
  let stopped = false, failures = 0;
  stream = {
    close() {
      stopped = true;
      clearTimeout(gasPollTimer);
    },
  };
  if (gasOffline || !person) return;
  const tick = async () => {
    if (stopped || closed || !person) return;
    if (gasPollBusy) {
      gasPollTimer = setTimeout(tick, 2000);
      return;
    }
    gasPollBusy = true;
    try {
      const r = await api("/api/poll", {
        method: "POST",
        body: { revision: state.revision },
      });
      if (stopped || closed || !person) return;
      if (r.revision < state.revision) return;
      online = true;
      failures = 0;
      if (r.snapshot) applySnapshot(r.snapshot);
      else {
        const minuteChanged = clock !== r.clock;
        clock = r.clock;
        lastSync = r.serverTime;
        if (minuteChanged) { render(); refreshModal(); }
        else connection();
      }
      if (outbox.length) await flushQueue();
    } catch (e) {
      if (e.status === 401) {
        await lock();
        return;
      }
      online = false;
      failures++;
      connection();
    } finally {
      gasPollBusy = false;
      if (!stopped && person)
        gasPollTimer = setTimeout(
          tick,
          (document.hidden ? 60000 : online ? 15000 : Math.min(60000, 10000 * 2 ** Math.min(failures, 3))) + Math.random() * 1500,
        );
    }
  };
  gasPollTimer = setTimeout(tick, 15000 + Math.random() * 1500);
};
flushQueue = async function () {
  if (!outbox.length || flushing || !online || !person || gasOffline) return;
  flushing = true;
  try {
    for (const entry of [...outbox]) {
      if (entry.person !== person.name || entry.status === "failed") continue;
      try {
        if (entry.status === "uncertain")
          await api("/api/commands/" + entry.command.id);
        else
          await api("/api/commands", {
            method: "POST",
            body: JSON.stringify(entry.command),
          });
        outbox = outbox.filter((x) => x !== entry);
        await persistQueue();
      } catch (e) {
        if (e.status === 401) {
          await lock();
          return;
        }
        if (!e.status || e.status === 503) {
          online = false;
          break;
        }
        if (
          e.code === "NO_RECEIPT" &&
          Date.now() - Date.parse(entry.at) < 7 * 60000
        )
          continue;
        entry.status = "failed";
        entry.error =
          e.code === "NO_RECEIPT"
            ? "伺服器沒有完成紀錄，請檢查最新資料後手動重新提交。"
            : e.message;
        await persistQueue();
      }
    }
    await refresh();
  } finally {
    flushing = false;
    connection();
  }
};
const originalLock = lock;
lock = async function () {
  await rememberCredential("");
  await originalLock();
};
function inviteCode(value) {
  try {
    if (value.includes("#"))
      return (
        new URLSearchParams(value.slice(value.indexOf("#") + 1)).get(
          "invite",
        ) || ""
      );
  } catch {}
  return value.trim();
}
async function externalInvite() {
  if (gasOffline) return "";
  return new Promise((resolve) => {
    google.script.url.getLocation((loc) =>
      resolve(new URLSearchParams(loc.hash || "").get("invite") || ""),
    );
  });
}
async function redeemInvite(code) {
  const key = "claim:" + code.slice(-16);
  let claim = await localGet(key);
  if (!claim) {
    claim = newCredential();
    await localPut(key, claim);
  }
  const result = await api("/api/auth/invite", {
    method: "POST",
    body: { code, credential: claim },
  });
  await rememberCredential(claim);
  await clearSnapshot();
  gasPendingInvite = "";
  try {
    google.script.history.replace({}, {}, "");
  } catch {}
  return result.bootstrap;
}
showLogin = function (error = "") {
  person = null;
  state = null;
  el("trainingBar").classList.add("hide");
  el("topNotices").innerHTML = "";
  el("mobile").innerHTML = "";
  el("nav").innerHTML = "";
  el("mast").innerHTML = "";
  el("main").innerHTML =
    '<div class="login-screen"><div class="login-brand"><span class="brandmark" aria-hidden="true">囍</span><h2>王周府・家宴</h2><p class="muted">姵吟 ＆ 啓瑋</p></div><p class="login-copy">第一次請使用個人邀請。換瀏覽器時，請輸入在原裝置「帳號」裡產生的個人代碼。</p><p class="login-error" role="alert">' +
    esc(error) +
    '</p><form id="inviteLogin"><label class="formlabel" for="inviteCode">個人代碼或邀請連結</label><input type="password" id="inviteCode" autocomplete="off" autocapitalize="off" spellcheck="false" required><label class="remember-personal"><input type="checkbox" id="rememberPersonal">用個人代碼在私人裝置保持登入 30 天</label><button class="primary" type="submit">進入工作台</button></form></div>';
  el("inviteLogin").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button");
    b.disabled = true;
    try {
      const value=inviteCode(el("inviteCode").value),code=value.replace(/[ -]/g,"").toLowerCase();
      if(/^[a-f0-9]{24}$/.test(code)){
        const credential=newCredential();
        await api("/api/auth/personal",{method:"POST",body:{code,credential,remember:el("rememberPersonal").checked}});
        await rememberCredential(credential);
        await clearSnapshot();
        gasPendingInvite="";
        try { google.script.history.replace({}, {}, ""); } catch {}
      }else await redeemInvite(value);
      await boot();
    } catch (err) {
      showLogin(err.message);
    }
  };
  connection(error || "請使用個人代碼或邀請進入工作台");
};
trainingBar = function () {
  el("trainingBar").classList.add("hide");
  el("trainingBar").innerHTML = "";
};
boot = async function () {
  if (gasBooting) return;
  gasBooting = true;
  closed = false;
  try {
    if (gasOffline) {
      const payload = window.FAMILY_OFFLINE;
      appConfig = payload.config;
      sessionInfo = payload.session;
      const cached = await localGet("snapshot");
      outbox =
        (await localGet("outbox:" + sessionInfo.person)) ||
        payload.outbox ||
        [];
      online = false;
      applySnapshot(
        cached?.session?.person === sessionInfo.person
          ? cached.snapshot
          : payload.snapshot,
      );
      connection("離線工作台 · 回報需匯出後帶回線上版");
      return;
    }
    const [, locationInvite] = await Promise.all([readCredential(), externalInvite()]);
    gasPendingInvite = gasPendingInvite || locationInvite;
    startup.credentialReadyMs = performance.now();
    let initial;
    if (gasPendingInvite) {
      connection("正在開啟你的工作台…");
      initial = await redeemInvite(gasPendingInvite);
    } else if (!gasCredential) {
      appConfig = { mode: "production", googleEnabled: false, people: [], gas: true,
        configured: window.FAMILY_GAS.configured };
      showLogin(appConfig.configured ? "" : "主辦人尚未完成初始設定，請稍後再開啟。");
      return;
    }
    initial ||= await api("/api/bootstrap");
    startup.dataReadyMs = performance.now();
    appConfig = initial.config;
    sessionInfo = initial.session;
    outbox = (await localGet("outbox:" + sessionInfo.person)) || [];
    online = true;
    applySnapshot(initial.snapshot);
    startup.readyMs = performance.now();
    trainingBar();
    connectStream();
    await flushQueue();
  } catch (e) {
    if (e.status) {
      await clearSnapshot();
      showLogin(e.message);
      return;
    }
    const cache = await localGet("snapshot");
    if (cache?.session?.expires > Date.now()) {
      sessionInfo = cache.session;
      appConfig = cache.config;
      outbox = (await localGet("outbox:" + sessionInfo.person)) || [];
      online = false;
      applySnapshot(cache.snapshot);
      connectStream();
    } else showLogin("無法連線，請檢查網路後重新開啟邀請連結。");
  } finally {
    gasBooting = false;
  }
};
invite = async function (name) {
  try {
    const list = await api("/api/invites"),
      latest = list.find((x) => x.person === name),
      p = people.find((p) => p.name === name);
    modalOpen(
      name + " · 邀請管理",
      "<p>帳號：" +
        (p.disabled ? "已停用" : "啟用中") +
        "</p><p>邀請：" +
        (!latest
          ? "未核發"
          : latest.revoked
            ? "已撤銷"
            : latest.used
              ? "已使用"
              : latest.expires < Date.now()
                ? "已到期"
                : "等待使用") +
        '</p><p class="muted">單次邀請 72 小時有效。登入後可使用 72 小時。重新核發會撤銷舊邀請與此人的登入。若要停用個人代碼，請另至「個人代碼與裝置」。</p><div class="row wrap">' +
        btn("產生／重新核發邀請", "issueinvite:" + name, "primary") +
        btn("撤銷邀請", "revokeinvite:" + name, "danger") +
        btn("個人代碼與裝置","access:"+name) +
        btn("角色與帳號設定", "editperson:" + name) +
        "</div>",
    );
  } catch (e) {
    showError(e);
  }
};
const originalAccount = account;
account = function () {
  originalAccount();
  el("dialogbody").insertAdjacentHTML(
    "beforeend",
    '<div class="rule"></div><h3>離線備援</h3><p class="muted">事先下載離線工作台，斷網時也能開啟及暫存回報。離線檔案含你的可見資料，請妥善保管。</p><div class="offline-tools">' +
      (!gasOffline
        ? btn("下載離線工作台", "gasoffline", "primary")
        : btn("匯出待同步回報", "gasoutbox", "primary")) +
      (!gasOffline
        ? '<label class="formlabel" for="offlineReturn">帶回離線回報檔</label><input id="offlineReturn" type="file" accept=".json">' +
          btn("檢查並帶回回報", "gasimport")
        : "") +
      "</div>",
  );
};
const originalAction = action;
action = async function (s) {
  try {
    if (s === "gasoffline") {
      const r = await api("/api/offline-shell"),
        payload = {
          gas: window.FAMILY_GAS,
          config: appConfig,
          session: sessionInfo,
          snapshot: activeSnapshot,
          outbox,
        };
      saveDownload(
        "家宴離線工作台-" + person.name + ".html",
        new Blob(
          [
            r.html.replace(
              "__FAMILY_OFFLINE_PAYLOAD__",
              () => JSON.stringify(payload).replace(/</g, "\\u003c"),
            ),
          ],
          { type: "text/html;charset=utf-8" },
        ),
      );
      return;
    }
    if (s === "gasoutbox") {
      saveDownload(
        "家宴離線回報-" + person.name + ".json",
        new Blob(
          [
            JSON.stringify({
              schema: 1,
              appId: activeSnapshot.appId,
              person: person.name,
              outbox,
            }),
          ],
          { type: "application/json" },
        ),
      );
      return;
    }
    if (s === "gasimport") {
      const file = el("offlineReturn").files[0];
      if (!file || file.size > 2 * 1024 * 1024)
        throw new Error("請選擇 2 MB 以內的離線回報 JSON。");
      const data = JSON.parse(await file.text());
      if (
        data.schema !== 1 ||
        data.appId !== activeSnapshot.appId ||
        data.person !== person.name ||
        !Array.isArray(data.outbox) ||
        data.outbox.length > 1000
      )
        throw new Error("這份回報不屬於目前活動或登入者。");
      for (const e of data.outbox) {
        if (
          e.person !== person.name ||
          !e.command ||
          typeof e.command.id !== "string" ||
          !queueable(e.command)
        )
          throw new Error("回報包含不支援的離線操作。");
      }
      for (const e of data.outbox)
        if (!outbox.some((x) => x.command.id === e.command.id))
          outbox.push({ ...e, status: "pending", error: "" });
      await persistQueue();
      account();
      toast(
        "已帶回 " + data.outbox.length + " 筆回報；請按重新連線／重試同步。",
      );
      return;
    }
    if (s === "copyinvite") {
      const url = document.querySelector('[data-action="copyinvite"]').dataset
        .url;
      try {
        await navigator.clipboard.writeText(url);
        toast("已複製邀請連結");
      } catch {
        const box = document.querySelector(".invite-code"),
          selection = window.getSelection(),
          range = document.createRange();
        range.selectNodeContents(box);
        selection.removeAllRanges();
        selection.addRange(range);
        toast("已選取連結，請長按或使用複製");
      }
      return;
    }
    if (gasOffline && ["logout", "reconnect"].includes(s)) {
      if (s === "reconnect") {
        toast("請匯出回報，再回到線上版帶回同步。");
        return;
      }
      if (outbox.length) {
        showError(new Error("請先匯出待同步回報。"));
        return;
      }
      await clearLocal();
      modal.close();
      showLogin("已清除此瀏覽器暫存。下載的離線檔案仍含活動資料，請自行刪除。");
      return;
    }
    if (s === "reconnect") {
      await refresh();
      connectStream();
      await flushQueue();
      // A completed background reconnect must not reopen a dialog the user closed.
      if (person && modal.open && el("dialogTitle")?.textContent === "帳號與同步") account();
      return;
    }
    await originalAction(s);
    if (s === "logout") await rememberCredential("");
  } catch (e) {
    showError(e);
  }
};
boot();
