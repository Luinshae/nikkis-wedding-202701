> 以下是 V15 的驗收紀錄。新版的結果與指令見 [HANDOFF](../HANDOFF.md)；`qa:layout` 檢查的是舊畫面，已移除。

# 交接副本驗收

本機 Node.js 26.5 與 Chrome。以下結果來自獨立交接副本，沒有使用真實家人帳號。各套件有重疊。

| 指令 | 驗收結果 |
|---|---|
| npm ci、npm run build:gas、npm run typecheck:gas | 通過 |
| npm test | 50 / 50 |
| npm run test:gas | 44 / 44 |
| npm run test:gas:e2e | 19 / 19 |
| npm run qa:layout | 30 組畫面、九個身分、重複點擊與日期檢查 |
| npm run build:push、npm run test:e2e | 11 / 11 |
| npm run test:push:e2e | 9 / 9 |

建議依表格順序執行。gas-dist 和 dist 由建置產生。test:gas:e2e 需要可用的 4313 連接埠，test:e2e 使用 4311，test:push:e2e 使用 4316，qa:layout 使用 4388。測試只用本機合成資料；實機推播、Google 部署者授權、真實網路延遲及新活動名單仍需另驗。

每次發版核對小螢幕、橫向、桌機、九人角色、公告期限、已讀與確認、撤銷、同名賓客、批次名單、離線重送、時間變更、交接條件、附件及備份還原。確認資料不會因更新版面重建。

多裝置登入分支已驗證跨瀏覽器同時登入、30 天有效期設定、重設代碼及其他身分不受影響。Google 測試使用模擬回應，詳見 [登入演練](DEVICE_LOGIN.md)。

GAS 驗收涵蓋個人代碼、跨瀏覽器登入、撤銷隔離、30 天到期設定和 44 像素觸控區。測試使用本機 GAS 模擬環境。
