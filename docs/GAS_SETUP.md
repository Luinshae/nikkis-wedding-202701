# GAS 建置、部署與更新

## 本機預覽

```sh
npm ci
npm run build:gas
npm run typecheck:gas
npm run test:gas
npm run preview:gas
```

另一個終端取得示範連結（只能在本機用一次）：

```sh
node -e "fetch('http://127.0.0.1:4312/__test/invite/'+encodeURIComponent('小綠')).then(r=>r.json()).then(x=>console.log(x.result.url))"
```

預覽是空白的正式模式，要先設定活動日期。只想看畫面，用 `npm run build:demo` 後開 `.local/demo.html` 比較快。

## 要部署哪些檔案

`npm run build:gas` 產生三個檔案：`gas-dist/Code.gs`、`gas-dist/Index.html`、`gas-dist/appsscript.json`。

V15 的 `Client.html`、`Styles.html`、`Offline.html` 已不再使用，更新時可從 GAS 專案刪除。

## A. 新的 GAS 專案（測試站請用這個）

1. 用小綠指定的 Google 帳號建立新的 Apps Script 專案。
2. 顯示 `appsscript.json`，貼上三個檔案，保留名稱與類型。
3. 指令碼屬性新增 `FAMILY_OWNER_EMAIL`（部署者的 Google 帳號）。可選 `FAMILY_OWNER_NAME`，預設小綠。信箱不要寫進程式碼。
4. 編輯器執行 `setupFamilyEvent` 並授權，會建立私人 Drive 資料夾。
5. 部署為網頁應用程式：以部署者身分執行，存取對象為任何人。
6. 指令碼屬性 `FAMILY_WEB_APP_URL` 填入 `/exec` 網址，不含邀請碼。
7. 執行 `createOwnerInvite`，從執行紀錄私下取得小綠的登入連結。

## B. 更新現有的 V15 正式站

**每一步都要先得到小綠同意。**

1. 記下目前部署的版本號，並保存目前的程式碼。
2. 執行 `backupFamilyEvent`，確認 Drive 出現備份資料夾。這步不能省。
3. 換上三個檔案。指令碼屬性不用改。
4. 管理部署作業 → 編輯原部署 → 新版本，網址不變。
5. 用小綠的帳號開啟，確認：仍在登入狀態、進度還在、人員有 11 位。

第一次讀取時會自動升級舊資料，不用執行 `setupFamilyEvent`。

## 部署後的設定（在網頁裡，右上角頭像 → 事前設定）

1. **活動日期**：當天才能開始流程。
2. **賓客名單**：選 Nikki 提供的 CSV，確認預覽人數後匯入。欄位：編號、姓名、場次、分組、誰的客人、座位位置、桌名、喜餅、出席狀況。「座位位置」只能填：左上、上中、右上、左側、中間長桌、右側上、右側下、前排左、前排中、前排右。「出席狀況」有填字就不算應到。
3. **人員與登入**：第一次用一次性連結（72 小時內有效），換手機用個人代碼。

## 實機檢查

- [ ] iPhone 和 Android 各一支：登入、打勾、關掉再打開仍在登入狀態
- [ ] 從 LINE 點連結：先改用 Safari 或 Chrome 開。連結只能用一次，在 LINE 裡打開就會用掉
- [ ] 一支發廣播，另一支約 15 秒內看到；撤下後消失
- [ ] 飛航模式打勾，恢復後自動補送
- [ ] 兩支同時報到同一位賓客，只算一次
- [ ] 沒有報到權限的人看得到座位，但沒有報到按鈕
- [ ] 換頁動畫順暢

## 彩排

流程開始後沒有重設功能。彩排前執行 `backupFamilyEvent`，把日期改成當天；彩排後用 `restoreFamilyEvent` 還原（指令碼屬性 `FAMILY_RESTORE_FOLDER` 填備份資料夾 ID）。還原後所有連結、登入和個人代碼都會失效，要重新發。彩排時發的登入不能沿用到活動當天。

## 退回 V15

切回舊部署版本，再用步驟 B-2 的備份還原。兩者要一起做。
