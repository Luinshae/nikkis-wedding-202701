# 建立 Nikki 自己的 GAS 工作台

## 先做本機預覽

```sh
npm ci
npm run build:gas
npm run typecheck:gas
npm run test:gas
npm run preview:gas
```

在另一個終端執行下列指令。只在本機使用，輸出的示範連結只可兌換一次。

```sh
node -e "fetch('http://127.0.0.1:4312/__test/invite/'+encodeURIComponent('小禾')).then(r=>r.json()).then(x=>console.log(x.result.url))"
```

本機模擬使用 .local/gas-preview，正式站不含上述測試網址。請勿公開轉送模擬伺服器。

## 在新 Google 專案部署

1. 使用 Nikki 指定的 Google 帳號建立全新的 Apps Script 專案。只在新專案操作，切勿沿用他人的指令碼、部署 ID 或資料夾。
2. 顯示專案設定中的 appsscript.json。從 gas-dist 複製 Code.gs、Index.html、Client.html、Styles.html、Offline.html 及 appsscript.json。保留名稱及檔案類型，HTML 檔名在編輯器只需輸入主檔名。
3. 在專案設定的「指令碼屬性」建立 FAMILY_OWNER_EMAIL，填入實際部署者的 Google 帳號。可另設 FAMILY_OWNER_NAME 指向具有管理權限的活動成員，範例預設為小禾。未設定有效信箱時，維護功能拒絕執行。不要把真實信箱寫回原始碼。
4. 由專案擁有者在編輯器執行 setupFamilyEvent，核對程式及要求的 Drive 與身分權限後完成授權。此步建立私人資料位置。空白正式模式沒有示範賓客或訊息，仍包含範例流程及角色。
5. 部署為網頁應用程式，設定以部署者身分執行，存取範圍為任何人（含匿名）。若組織政策不允許，先聯絡管理員。對外入口仍要用有效個人邀請才能讀取活動資料。
6. 將正式網頁應用程式的 /exec 網址填入 FAMILY_WEB_APP_URL，不加邀請碼。執行 createOwnerInvite，從執行記錄私下取得初始管理者連結。連結一次性、72 小時有效。每次重新核發都會撤銷該人原有邀請與登入。
7. 用無痕視窗檢查空白入口、管理者和一般成員。確認沒有 Google 授權跳轉、角色範圍正確、撤銷生效且重新載入保留登入。避免用其他人的邀請做測試。

## 更新與復原

更新前記錄原部署版本、備份程式並執行 backupFamilyEvent 建立私人資料備份。管理原部署並選擇新版本可沿用網址。失敗時先切回前版。資料還原是不同操作，restoreFamilyEvent 依 FAMILY_RESTORE_FOLDER 還原資料並使所有登入及邀請失效，須另行授權及驗證。請勿為了排版修正而還原資料。
