# V16 測試站第 24 版｜AI 審閱入口

## 第 24 版更新

僅 V16 測試站以 `V16_CLOCK=1 npm run build:gas` 建置，再以 `V16_CLOCK=1 npm run test:gas:e2e` 驗收。管理者預設本機 07:00 手動開始，未送出的共用操作優先。右上頭像 → 演練預覽可套用時間或切回共用實際時間。角色預覽僅供查看。切回實際時間或重新載入會捨棄本機演練。普通成員維持共用模式。共用模式保留原進度，未重設。第 24 版驗收 58 項 Node、53 項 GAS、5 組端對端測試。版本標籤為 `nikki-v16-original` 與 `v16-r24`。

## 直接比較完整差異

```sh
git fetch origin --tags
git diff --stat nikki-v16-original v16-r24
git diff nikki-v16-original v16-r24 -- src/ui src/shared src/server/commands.ts seed/event.json
git diff ef5cc59 v16-r24 -- src/ui scripts/build-ui.mjs tests/gas/e2e
```

先釐清哪些是原版已有的功能，哪些是後續調整。回報時列出頁面、角色、操作步驟、預期與實際結果。切回實際時間後是共用操作，勿用線上名單試報到。

## 第 23 版記錄

本次範圍是 Nikki 原始 V16 到 GAS 獨立測試站第 23 版。正式站維持 V15。第 23 版尚待 Nikki 審閱。「第 23 版」指 GAS 部署修訂號。這次交接未移轉站台、帳號或資料。

## 如何比對

- V15 基準為 54a5452。a87dc74 由原始 nikki-ui.patch 套用，112 個檔案與交接包的完整原始碼逐一比對相同。四頁導覽、角色分工、座位圖、報到及喜餅原本已有。
- ef5cc59 記錄測試站修訂後的程式及測試。先執行以下指令，勿重套 patch。文件另有獨立提交。

```sh
git diff --stat a87dc74 ef5cc59
git diff a87dc74 ef5cc59 -- src/ui/views.js src/ui/actions.js src/ui/sync.js
git diff a87dc74 ef5cc59 -- src/shared src/server/commands.ts src/gas/store.ts seed/event.json
```

## 優先審閱

1. 賓客。午晚宴分開，座位圖看桌名與到場數，點桌看名單。查姓名、桌名、邀請人，核對搜尋後桌位高亮與尺寸。名單可直接報到，換桌另開。RSVP 特殊、缺桌位或午宴缺喜餅數時要先核對。撤銷需選原因，檢查待同步、離線及重複操作。沿用報到與換桌的不同權限。
2. 喜餅。午宴「喜餅已給」依已到場者的份數加總，撤銷會回扣，沒有獨立領取狀態。不出席預留另列，晚宴僅顯示到場統計。請確認先到場後領餅、已領後取消、代領是否需要另做紀錄。
3. 現場。首頁區分當下、下一段和分時段的後續工作，保留依人員查看。只有指定分工可提前完成與撤銷。見 src/shared/units.ts 的 earlyAllowed 和 src/server/commands.ts 的 unit.set。勿把現場、交接或安全檢核加入提前清單。
4. 時間。src/ui/rehearsal.js 依預定時間預覽，不推進現場。核對晚啟動、跨段與準備時間。現有種子為啓瑋 07:00–07:30、姵吟 07:30–10:00、曉萍 09:00–10:00。原交接文提過 08:00，請向 Nikki 確認最終排程。
5. UI／UX。保留四頁，調整進度、工作詳情層級、流程控制、廣播及賓客手機排版。GAS 尚未整合背景推播。

## 驗證與界線

依 README 和 AGENTS.md 在非隱藏目錄使用 Node 24.13+、Chrome 及虛構資料。依序執行 npm ci、npm test、npm run build:gas、npm run typecheck:gas、npm run test:gas、npm run test:gas:e2e。第 23 版驗收紀錄為 Node 58、GAS 53、端對端 4 組通過，另查 11 位角色與 5 種寬度。140 人是獨立壓測情境，不是正式名單，也不隨這份源碼提供。建議補做 iPhone 實機與多人報到驗收。

請先回報發現、影響角色與重現步驟。未另行授權勿部署、匯入、發送、重設登入或修改線上資料。禁止提交邀請、代碼、個資名單、金鑰、站台備份與私人試算表。
