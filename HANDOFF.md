# Nikki 開發交接

[多裝置登入與驗收步驟](docs/DEVICE_LOGIN.md) 適用 GAS 個人代碼與本機演練。Google 帳號綁定只在 Node 測試流程提供，GAS 仍免 Google 授權。

## 接手時的狀態

原活動已使用 V15 的 Google Apps Script 網頁應用程式。此副本保留九位既有人員姓名與工作分配，主辦人 Google 帳號需自行設定。Git 歷史由本次交接開始。原站的資料、部署記錄和個人邀請不會跟著複製。Nikki 可以自行建立分支、調整活動及部署自己的服務，提交此倉庫不會改動原站。

| 階段 | 已有成果 | 接手注意 |
|---|---|---|
| V12 | 公告期限、手動撤下、名單與流程等待提示 | 公告可見、需確認與推播是不同概念 |
| V13 | 日期未設定時不誤報、未開始時隱藏結束按鈕、每批 48 位賓客 | 搜尋、列印、統計仍涵蓋符合條件的完整名單 |
| V14 | 首頁、流程、工作、通訊、賓客、管理改用時間軸和清單 | 保留圖示、角色和安全機制 |
| V15 | GAS 可重複使用個人代碼、選擇保持登入 30 天、登出其他裝置，縮小工作勾選標記 | 舊邀請仍是單次使用，演練代碼不可跨環境使用 |
| 第二階段 | 六類背景推播、安裝接續、隔離裝置測試與轉送 | 尚未整合到正式 GAS，見 [推播交接](docs/PUSH.md) |

## 建議的第一個開發週期

1. 照 README 開啟演練。切換小綠、黃囍、婕儀，確認可操作範圍。用小綠發布指定確認公告，切換收件人回覆，再回到管理者撤下並查閱紀錄。
2. 確認 Nikki 自己的活動日期、場地、流程、分工與誰可看賓客。範例不代表她已決定的安排。真實資料保留在私人環境。
3. 優先把人名判斷改成穩定的人員 ID 和能力欄位。目前部分分工、逐桌確認和個人工作標題仍直接依賴人員姓名。只改 seed 可能造成權限錯誤。先找出全部引用並保留九人回歸。舊資料的姓名也可能是歷史紀錄或索引，不宜全域取代。
4. 依 [GAS 建置說明](docs/GAS_SETUP.md) 建立新沙盒。用虛構賓客跑邀請、報到、公告及完整交接。清楚區分新建專案和更新既有資料，初始 seed 不會覆蓋現有快照。
5. 等核心流程驗收後，再決定是否投入正式推播。現有 GAS 使用私人 Drive 快照，不依賴 Firestore。

## 程式地圖

| 路徑 | 用途 |
|---|---|
| seed/event.json | 活動、工作、資源、角色。調整需求先核對資料 ID 和參照 |
| src/shared/model.ts、rules.ts | 狀態、權限、時間與業務規則 |
| src/server/commands.ts | 共用寫入指令、驗證、版本需求及操作紀錄 |
| src/client/prototype.raw.js、app.js | 原型渲染與工作台操作。scripts/build.mjs 選取及組合程式 |
| src/client/live.js、journal.js、training-notices.js | 進度、交接、現行版面和公告。檔名含 training 的公告模組也用於 GAS |
| src/gas/entry.ts、store.ts、client.js、page.ts | RPC、鎖與快照、前端傳輸、公開入口 |
| src/server/app.ts、store.ts | Node 演練與 SQLite，與 GAS 資料互相獨立 |
| src/server/push*.ts、src/client/push*.js、src/push-probe | 手機通知規則、發送、Service Worker 及純測試頁 |
| tests/gas/runtime.mjs、tests/gas/e2e | 本機 GAS 模擬執行和 iframe 瀏覽器驗收 |

[權限矩陣](docs/PERMISSION_MATRIX.md)及[資料模型](docs/DATA_MODEL.md)保留 Node 歷史背景。GAS 行為以現有程式和測試為準。實際驗收見 [QA](docs/QA.md)。
