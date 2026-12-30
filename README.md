# Nikki 家宴工作台

**第 42 版** · [與第 41 版比較](https://github.com/Luinshae/nikkis-wedding-202701/compare/v16-r41...v16-r42) · 以下第 41 版文件為前版紀錄。開獎以當場已送出的最高命中數為準，三樣優先，再兩樣、再一樣。僅零命中不抽。既有得主不重抽。午宴「抓周演練」選木製滑鼠、縫紉蠟線、外文書，可驗證兩人各中一樣。瀏覽器回歸改跑 `node --import tsx scripts/round42.mjs`。

**[V16 第 42 版 AI 審閱入口](docs/V16_R41.md)** · 僅獨立測試站，待 Nikki 審閱。正式站仍為 V15。

王周府・家宴的活動當天工作台。V15 的 Google Apps Script 後台，搭配 Nikki 的四頁設計與後續調整。

**先讀 [HANDOFF.md](HANDOFF.md)**，再看 [與 V15 的差異和原因](docs/CHANGES_FROM_V15.md)、[AI 開發指引](AGENTS.md)、[GAS 部署與更新](docs/GAS_SETUP.md)、[多裝置登入](docs/DEVICE_LOGIN.md)。

## 版本紀錄

[Nikki 原始 V16](https://github.com/Luinshae/nikkis-wedding-202701/tree/nikki-v16-original) · [測試站第 24 版](https://github.com/Luinshae/nikkis-wedding-202701/tree/v16-r24) · [兩版差異](https://github.com/Luinshae/nikkis-wedding-202701/compare/nikki-v16-original...v16-r24)

[第 41 版](https://github.com/Luinshae/nikkis-wedding-202701/tree/v16-r41) · [第 24 → 41 版差異](https://github.com/Luinshae/nikkis-wedding-202701/compare/v16-r24...v16-r41)

先點「流程」查看活動分工，再從右上角頭像進「抓周演練」試開獎。請勿在「抓周控管」試按截止。賓客 QR 與抓周功能需使用 GAS 環境。本機一般展示版不會出現所有入口。公開版使用示意人物及外部設定的試算表 ID。

## 在自己的電腦開啟

使用 Node.js 24.13 以上及 npm。以下指令適用 macOS、Linux 或 WSL。請將專案放在一般目錄，避免放在以點開頭的隱藏目錄，Express 可能拒絕供應檔案。

```sh
npm ci
V16_CLOCK=1 npm run build:gas  # 僅重現 V16 測試站
V16_CLOCK=1 npm run test:gas:e2e
npm run build:demo      # 新版畫面：用瀏覽器開 .local/demo.html
npm run preview:gas     # 模擬正式站（先執行 npm run build:gas），步驟見 GAS_SETUP
npm run rehearse        # V15 的 Node 演練站，畫面仍是舊版
```

需要 Node.js 24.13 以上。以上都只用虛構賓客，不需要 Google 帳號。請勿將演練站公開。

## 目前能做什麼

| 頁面 | 功能 |
|---|---|
| 現在 | 目前環節、進度、下一段倒數、現在要做的事與打勾；管理者可調整時間、暫停、結束、臨時交辦 |
| 流程 | 35 段活動時間軸，依時段切換、試算表說明與分工、Checklist |
| 廣播 | 所有人都能發、都能看，本人或管理者可撤下 |
| 賓客 | 午宴與晚宴座位圖、搜尋、報到、喜餅、換桌、抓周 QR 登記 |
| 頭像選單 | 登入代碼與裝置；管理者另有逐桌遊戲、操作紀錄、事前設定，指定三人可進抓周控管及演練 |

## 交給 AI 的第一句話

> 請先讀 AGENTS.md、HANDOFF.md 和 docs/V16_R41.md，比對 v16-r24 與 v16-r41，在本機跑完驗收指令，再告訴我哪些待辦需要我決定。我同意之前，不要部署、推送、核發登入或還原資料。
