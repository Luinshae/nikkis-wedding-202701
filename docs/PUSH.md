# 第二階段手機通知

六類事件包括公告、工作提醒、時間異動、工作指派、緊急異常與提及。一般聊天、一般勾選及報到不推播。指定推播對象和確認名單各自獨立。鎖屏僅使用通用文案。本人開啟訊息不等於已確認公告。

## 可在本機做的事

執行 npm run rehearse，在帳號設定檢查通知。npm run test:push:e2e 使用模擬傳送，npm test 涵蓋重送、裝置撤銷、過期、防重和匿名事件轉送。演練程式啟動時產生新金鑰，重新啟動請使用新演練資料與訂閱。

## 實機測試服務

僅在專案擁有者允許建立臨時外部連線後使用。scripts/push-mobile-probe.mjs 需要自行安裝 cloudflared 至 .local/push/bin/cloudflared。執行 npm run start:push:probe 會啟動一次性 HTTPS 測試站。只公開純合成測試入口，不能公開完整演練站。測試邀請留在本機受保護目錄，不上傳 GitHub。

可選的轉送功能以 REHEARSAL_SIGNALS=1 啟用。先在 .local/push 找出這次演練的 live-preview 目錄名稱，再執行 node --import tsx scripts/rehearsal-signal.mjs 目錄名稱 小展。只有 training 資料庫可以產生匿名訊號。手機安裝後需要本人開啟 30 分鐘接收。轉送只包含通知類型、隨機識別碼和時間。點擊落在測試頁。測試結束後停止兩個程序。

## 未完成

原專案的獨立 iPhone 測試已收到鎖屏和切換 App 通知。接入演練事件後仍需重新驗收，Android 也需要實機。未建立正式推播供應服務。不要將臨時隧道寫入正式站。正式方案需要固定 HTTPS 來源、受保護金鑰、GAS 寫入與事件的一致性、重試及停用、點擊重新驗證與正確業務頁導向。先用隔離部署驗證，再交由擁有者決定上線。
