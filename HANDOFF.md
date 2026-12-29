# 開發交接（V16：V15 後台＋Nikki 版畫面）

給接手的 AI 與開發者。先讀這份，再讀 [與 V15 的差異和原因](docs/CHANGES_FROM_V15.md)。部署見 [GAS 建置與更新](docs/GAS_SETUP.md)。

## 現況

- 基準：GitHub `main` 的 `54a5452`（V15）。V15 的個人代碼、登入保持 30 天、登出其他裝置都已合併，並接到新畫面。
- **尚未部署。** 沒有碰過正式站、正式資料或 GitHub。只在本機 GAS 模擬環境測過。
- Nikki（姵吟，活動主人）已看過並核可畫面、4 個頁面、推移動畫。版面以現況為準，不要改回 V15 的 6 頁。
- 流程資料仍是 V15 的內容，時間表可能再更新（見「待辦」）。

## 接手後依序做

1. 套用變更並確認能建置：`npm ci`，再跑下方「驗收指令」。
2. 看畫面：`npm run build:demo`，用瀏覽器開 `.local/demo.html`（虛構賓客，可切換身分、時間 +10 分鐘）。
3. 完成「待辦」中的流程資料更新，或跟小綠確認先用現有資料。
4. 先部署到**測試用的 GAS 專案**，用虛構賓客做實機檢查。
5. 小綠確認後，照 [GAS_SETUP](docs/GAS_SETUP.md) 更新正式站：先備份，再換檔案、部署新版本。
6. 在正式站網頁裡設定日期、匯入賓客名單、發登入方式（右上角頭像 → 事前設定）。

需要小綠明確同意才能做：部署、備份還原、核發或撤銷登入、發廣播、推送 GitHub。

## 待辦與待決定

| 項目 | 狀態 | 誰決定 |
|---|---|---|
| P01／P02 梳化 | 試算表已改：P01「啓瑋梳化」07:00–07:30；P02「姵吟、曉萍梳化」08:00–10:00。`seed/event.json` 還是舊的（P01「啓瑋、曉萍梳化」07:00–09:00；P02「姵吟梳化」）。改的時候 `name`、`end`、`description`、`people` 要一起改 | Nikki 確認 |
| P01-R01 的負責人 | 試算表 Checklist 仍寫 Hu／啓瑋／曉萍。曉萍移到 P02 後，P01-R01 要拿掉曉萍、P02-R01 要加上曉萍，`src/shared/units.ts` 的 `XP["P01-R01"]` 也要對應 | Nikki 確認 |
| 其他時間異動 | Nikki 說時間表還會更新。改 seed 時保留活動 ID 和工作 ID，已存的進度靠它們對應 | Nikki |
| 活動日期 | 專案裡沒有寫死，要在網頁裡設定 | Nikki／小綠 |
| 工作名稱改白話 | 例如「動線」這類短詞改成「集合賓客、確認站位」。改法在 `src/shared/units.ts` 的 `LABELS`。**尚未核可，先不要改** | Nikki |
| 逐桌遊戲規則 | 規則未定案；計時和規則設定目前沒有畫面，後台指令還在 | Nikki／小綠 |
| 手機推播 | 仍未整合到 GAS。沒打開網頁的人看不到廣播，急事用電話或 LINE | 小綠 |

## 程式地圖

| 路徑 | 用途 |
|---|---|
| `src/ui/` | **正式站畫面，全部在這裡。** 純 JS，由 `scripts/build-ui.mjs` 依序組成一支 |
| `src/ui/core.js` | 小工具、頁首、選單、視窗 |
| `src/ui/sync.js` | 同步：`tap()` 是可離線先記的操作，`send()` 是要等伺服器確認的操作 |
| `src/ui/now.js`、`views.js`、`dialogs.js`、`admin.js` | 首頁、流程／廣播／賓客、表單、選單與事前設定 |
| `src/ui/shell.js`、`motion.js` | 重畫、返回、推移動畫 |
| `src/ui/actions.js` | 所有 `data-action` 的處理 |
| `src/ui/gas.js`／`demo.js` | 連線方式：正式站（google.script.run）／示範檔（瀏覽器內模擬） |
| `src/ui/style.css` | 樣式；顏色、字級在最上面的變數 |
| `src/shared/units.ts` | 工作單位：誰要打哪個勾、顯示什麼標題。畫面和伺服器共用 |
| `src/shared/seats.ts` | 場地 10 桌的代號、座位數、位置 |
| `src/shared/rules.ts`、`model.ts`、`src/server/commands.ts` | 權限、時間、資料型別、所有寫入指令 |
| `src/gas/` | GAS 入口、鎖、Drive 快照、登入。`store.ts` 的 `migrate()` 負責舊資料升級 |
| `seed/event.json` | 35 段活動、78 件工作、33 項資源、11 位人員 |
| `src/client/`、`src/server/app.ts`、`push*` | V15 的 Node 演練站和推播測試，**畫面仍是舊版**，不影響正式站 |

## 改程式時要知道的事

- **打勾先顯示、再送出。** 畫面用同一份 `applyCommand` 先套用，伺服器回覆後以伺服器為準。新增指令時，`commandSchema`、`requiredVersions`、`applyCommand` 三處要一起改。
- **重送不會重複。** 每筆操作有固定編號，伺服器有回執。不要在重試時換編號。
- **網頁本身不能帶資料。** `gas-dist/Index.html` 是公開的，流程與賓客只在登入後由伺服器提供。測試會檢查。
- **人名仍寫在部分規則裡**：`units.ts`（共同工作、個人標題、承偉不參加晚宴）、`views.js` 的 `FACE`（頭像字）、逐桌遊戲的婕儀。改名或換人要一起改。
- `guestRead` 欄位在新版代表「可以幫賓客換桌」，不再是「能否看賓客」。
- 自動測試用 `UI_TEST=1` 才會開後門，正式建置沒有。不要在正式建置設這個變數。

## 舊資料升級

`migrate()` 在每次讀取時執行，可重複執行，不需要手動步驟：

- 姓名用字統一為「資頤」（舊寫法「姿頤」），邀請、登入、個人代碼會一起對應，不用重新登入。
- 補上承偉、Hu。已存在的人、權限和進度不更動。
- 補上 `unitDone`、`tableNames` 兩個欄位。
- V15 的公告會顯示在廣播頁；舊聊天訊息保留在資料裡，但畫面不顯示。
- V15 只有桌號的賓客會保留，但沒有座位圖位置。匯入新名單時，未報到的舊賓客會被取代，已報到的會保留。

**退回 V15 時，程式和資料要一起退**：先切回舊部署，再用更新前的備份還原。只切程式，資頤的工作會對不起來。

## 驗收指令

| 指令 | 本次結果 |
|---|---|
| `npm test` | 57 / 57 |
| `npm run typecheck`、`npm run typecheck:gas` | 通過 |
| `npm run build:gas` | 通過 |
| `npm run test:gas` | 52 / 52 |
| `npm run test:gas:e2e` | 4 / 4（多支手機同時操作的完整流程） |
| `npm run build:push`、`npm run test:e2e` | 11 / 11（Node 演練站，舊畫面） |
| `npm run test:push:e2e` | 9 / 9（Node 演練站，舊畫面） |

環境是 Node 22 與 Chromium 的 Linux 主機；專案要求 Node 24.13 以上，請在小綠的電腦重跑一次。沒裝 Google Chrome 時，`test:gas:e2e` 可用 `PW_EXECUTABLE` 指定其他 Chromium。

**尚未驗證：** 真實 Google 環境的速度與額度、iPhone／Android 實機、LINE 內建瀏覽器、真實資料升級。
