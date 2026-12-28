> 歷史參考。Node 與 GAS 差異及目前進度見 [HANDOFF](../HANDOFF.md)。

# 權限與資料存取規則

| 人員 | 角色 | 全場流程讀取 | 流程／公告管理 | 指定任務回報 | 賓客讀取 | 賓客報到 | 逐桌確認 | 人員／資源／設定 |
|---|---|---|---|---|---|---|---|---|
| 姵吟 | 活動主人 | 是 | 是 | 全部／代報 | 是 | 是 | 是 | 是 |
| 啓瑋 | 活動主人 | 是 | 是 | 全部／代報 | 是 | 是 | 是 | 是 |
| 小綠 | 總控／影音 | 是 | 是 | 全部／代報 | 是 | 是 | 是 | 是 |
| 靖翔 | 機動／帶位 | 是 | 否 | 指定 reporter | 是 | 否 | 否 | 否 |
| 婕儀 | 機動／收禮 | 是 | 否 | 指定 reporter | 是 | 是 | 是 | 否 |
| 姿頤 | 午宴收禮 | 是 | 否 | 指定 reporter | 是 | 是 | 否 | 否 |
| 黃囍 | 攝影 | 是 | 否 | 指定 reporter | 否 | 否 | 否 | 否 |
| KOKO | 主持 | 是 | 否 | 指定 reporter | 否 | 否 | 否 | 否 |
| 曉萍 | 帶位／寶寶照顧 | 是 | 否 | 指定 reporter | 是 | 否 | 否 | 否 |

後端在每次 API 及 SSE 心跳重新讀取啟用狀態與角色；不採信前端提交的姓名／權限。資料庫只能透過伺服器存取，沒有匿名讀寫 API；不需要 Firestore Rules。本專案等價的 Security Rules 實作於 `src/shared/rules.ts`、`src/server/commands.ts`、`src/server/store.ts`、`src/server/app.ts`。

- 臨時交辦：管理者、發起人及目前協助者可見。各自回報只能本人或管理者；共同完成重開只能原回報者或管理者。
- 異常：管理者、發起人、處理人及參與者可見；結案與重新開啟限管理者。
- 指定人員訊息：僅 audience 收發對象可見，管理者不自動取得私人對話。
- 賓客：無 read 權限時 snapshot 直接省略全部賓客資料；寫入獨立要求 checkin/admin。
- 邀請、操作紀錄、Google 綁定資訊、資料匯出僅管理者可存取。一般名冊不回傳 Google sub／email。
- 檔案：需有效登入，管理者才能上傳；禁止主動 HTML/JS 檔，下載以 attachment 傳送。
- 登入：HttpOnly、SameSite=Lax，正式 HTTPS 設 Secure cookie。寫入需同來源 Origin、自訂請求標頭與 session CSRF token。
- 邀請：32-byte 隨機憑證、資料庫只存摘要、單次使用、72 小時有效。撤銷／重新核發會撤回該邀請建立的 session；停用會撤銷該人所有 session。
- Google：官方 OAuth2Client code flow + PKCE + state + browser nonce；已邀請登入才可綁定，不以同名或未驗證 email 自動授權。
- 正式／演練模式分開資料庫，模式錯置拒絕啟動；演練只綁定 loopback。正式模式要求 HTTPS origin。

離線已快取資料無法在斷線時遠端撤銷；session 到期即不再開啟離線快取，重連時檢查權限並清除失效快取。不要把共用裝置的登入留給下一位使用者。
