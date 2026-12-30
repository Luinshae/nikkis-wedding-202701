# V16 第 42 版交接

**第 42 版** · [與第 41 版比較](https://github.com/Luinshae/nikkis-wedding-202701/compare/v16-r41...v16-r42) · 以下第 41 版文件為前版紀錄。開獎以當場已送出的最高命中數為準，三樣優先，再兩樣、再一樣。僅零命中不抽。既有得主不重抽。午宴「抓周演練」選木製滑鼠、縫紉蠟線、外文書，可驗證兩人各中一樣。瀏覽器回歸改跑 `node --import tsx scripts/round42.mjs`。

獨立 GAS 測試站的公開交接版。正式站維持 V15。

1. 先讀 [AGENTS](AGENTS.md)、[第 41 版功能、資料與驗收](docs/V16_R41.md)。
2. 用 `git diff v16-r24 v16-r41 -- src gas tests scripts` 檢查截至第 41 版的修改。最初交付保留在 `nikki-v16-original`。
3. 優先請 Nikki 核對流程分工、午晚宴分場、只中一樣也能開獎的規則。只用頭像內「抓周演練」試玩。
4. 公開版不含私人試算表 ID、盲盒原圖或站台登入資料。不要直接覆蓋線上專案。存檔與搬遷需另查抓周屬性，詳見驗收文件。

---

## 歷史資料，以下為第 24 版交接，版本與操作請以上方為準

## 開發交接（V16：V15 後台＋Nikki 版畫面）

**[V16 第 24 版 AI 審閱入口](docs/V16_REVIEW.md)** · 僅獨立測試站，待 Nikki 審閱。正式站仍為 V15。

給接手的 AI 與開發者。先讀這份，再讀 [與 V15 的差異和原因](docs/CHANGES_FROM_V15.md)。部署見 [GAS 建置與更新](docs/GAS_SETUP.md)。

## 現況

V16 已部署至獨立測試站第 24 版，正式站維持 V15。先讀審閱入口，再按下方驗收指令本機重現。原始交接文件可用 `git show a87dc74:HANDOFF.md` 查閱。

## 第 24 版交接

- 從 `nikki-v16-original` 到 `v16-r24` 的比較包含 Nikki 交付後的修改。原版提交為 a87dc74，第 23 版程式為 ef5cc59，第 24 版程式為 9cf13e5。
- 先讀 src/ui/local-clock.js、sync.js、admin.js 和 rehearsal.js。管理者預設 07:00，按開始才走時。選時間不會換段，角色查閱不會更換登入身分。切回實際時間會恢復共用進度。一般成員直接使用共用模式。
- 以 tests/gas/e2e/clock.spec.ts 和 workbench.spec.ts 重跑兩種模式。啟用方式見 README。站台管理權、GAS 設定與私人資料不包含在 Git 交接內。

## 待辦與待決定

| 項目 | 狀態 | 誰決定 |
|---|---|---|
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
