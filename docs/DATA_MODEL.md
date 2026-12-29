# 資料模型：新版增加的欄位

- `State.unitDone`：每個勾的紀錄 `{actor,time,at}`。確認類的鍵是工作 ID；提醒類是「工作 ID@負責人」，例如 `L07-R01@資頤`。確認類同時寫 `taskState`，因為它決定下一段能不能開始。
- `State.tableNames`：`{午宴:{t8:"桌名"},晚宴:{…}}`。桌的代號與位置在 `src/shared/seats.ts`。
- `Guest`：新增 `group`、`host`、`seat`、`cake`（`null` 是名單未註明，`0` 是沒有）、`rsvp`（有值＝標示不出席或未定）。`table`、`count` 只為讀舊資料。
- `Message.type` 新增 `cast`（廣播），`actor` 是實際發送的人。
- 版本鍵新增 `task:<勾的鍵>`、`cast:<id>`。
- `GameTable.n` 對應 `SEATS` 的順序，1 起算。

---

> 歷史參考。Node 與 GAS 差異及目前進度見 [HANDOFF](../HANDOFF.md)。

# 資料模型

一個私人活動對應一個獨立 SQLite 資料庫與資源檔案目錄。原始種子見 `seed/event.json`，TypeScript schema 見 `src/shared/model.ts`，SQL migration 見 `src/server/schema.sql`（user_version=1）。

| Entity | 主鍵／關聯 | 內容與生命週期 |
|---|---|---|
| Activity | P01…D11 | 原定流程，35 筆唯讀基礎設定；預計 offset 與實際時間在 State 分開存 |
| Task | 活動 ID + 模板 ID | 78 模板；reporter/owner/lead/trigger/gate/scope 不遺失；每桌 3 模板由桌次工具承接 |
| Resource | A01…A33 | 原文與 category、owner、deadline、criteria、note；可覆寫狀態、備註、HTTPS 連結與私有檔案 |
| Person | 穩定 name | role/kind/admin/guestRead/checkin/disabled；Google sub/email 僅供認證及管理 |
| Guest | 匯入提供穩定 id | session、table、count、arrived、at、by；不存禮金金額 |
| ExtraTask | NEW-UUID | 建立人、協助者、shared/individual、個人 responses、sharedResult、history |
| Issue | UUID | 關聯活動／工作、處理人、參與人、priority、state、notes |
| Message | UUID | chat/notice/system，audience、mentions；公告 targets/acks/ackTimes |
| GameTable | n | 規則、道具、執行、備案、ready/done、startedAt/finishedAt/elapsed |
| Audit | UUID | 操作者、type、target、伺服器 ISO timestamp、當地時間、敘述 |
| Settings | 單一活動 | 日期（未知先空）、Asia/Taipei、場地、遊戲規則、每桌分鐘、確認旗標 |

SQLite tables：

- `app_state`：單一事件聚合 JSON + 單調遞增 revision + 固定 mode。
- `sessions`：隨機 cookie 摘要、person、CSRF、expiry、登入來源。
- `invites`：邀請 ID／摘要、person、expiry、used/revoked。
- `oauth_states`：短效 OAuth state／browser nonce 摘要、PKCE verifier、綁定人、expiry。
- `command_receipts`：actor + command UUID 唯一、請求摘要、revision；重送只返回原 receipt。
- `audit`：命令的不可透過 API 修改紀錄；State logs 提供介面查閱。

## 同步與一致性

每個命令在 BEGIN IMMEDIATE 交易中重新讀取帳號、驗證 schema/權限/業務規則與 expected versions，再寫入狀態及 receipt。WAL + synchronous FULL；以穩定 guest ID 設定到場，無累加競爭。流程使用 schedule version；任務另檢查 assignment version；個別回報使用「交辦版本＋個人版本」，不同人可同時提交。

SSE 只傳 revision；各裝置再取經權限過濾 snapshot。每秒從資料庫觀察 revision，可跨同機進程；30 秒補抓狀態。此部署採單機持久磁碟，不適用 Vercel 無狀態 function／多區無共享磁碟。

離線快取以 IndexedDB 保存當前使用者 snapshot、session expiry（不存 HttpOnly 登入憑證）及依帳號分開的 outbox。Service Worker 只快取 app shell，不快取 API／素材。低風險命令排隊，正式 UI 不提前標成完成；重連沿用 command UUID 重送，409 留待人工檢查，不能自動覆蓋。

## 三類資料

A：原型的 35 活動、78 模板、33 資源、9 位設定人員，完整移轉。
B：假賓客、原型 12:25 現場狀態、範例公告／訊息、範例異常、4 桌遊戲，只在 training seed。
C：正式運作產生的報到、訊息、完成、異常、時間調整、邀請、檔案及歷程，只在 production data directory。

高風險操作若已送出卻失去回應，outbox 記錄 uncertain。重連只查該操作 receipt：已確認則更新畫面，無 receipt 則要求檢查後手動重送。登入到期清除 snapshot，未同步操作保留給原帳號重新驗證後處理。明確登出會清除裝置快取。
