## 1. 前置

- [x] 1.1 Gemini 設計非成員畫面（輸入稱呼、單場活動、無權限提示）
- [x] 1.2 確認 LINE Login channel ID 等於 LIFF ID「-」前的數字
- [x] 1.3 以既有 members 名單實測成員查詢（Apps Script 執行，只讀）

## 2. 實作

- [x] 2.1 test.js 先加會失敗的測試：冒用、過期、非成員讀寫範圍、已退群、LINE 查詢失敗
- [x] 2.2 Code.gs 入口驗證、成員查詢、快取
- [x] 2.3 Code.gs 依身分縮減回傳資料與可用動作
- [x] 2.4 index.html 送 access token、過期提示重新開啟、非成員畫面
- [x] 2.5 privacy.html、README 更新

## 3. 驗證

- [x] 3.1 `node test.js` 與無頭 Chrome 檢查通過，Codex 審查
- [x] 3.2 依序部署後實機：成員照常、好友只看到單場、載入時間可接受
