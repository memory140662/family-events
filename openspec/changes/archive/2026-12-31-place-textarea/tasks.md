## 1. 實作

- [x] 1.1 index.html `createForm()`：地點改為 `<textarea id="p" rows="2">`，原值放在標籤內容（沿用 `esc`），保留 placeholder 與 `maxlength="50"`
- [x] 1.2 index.html `textarea` 樣式改為 `padding: 8px 12px; line-height: 1.4; resize: none;`（Gemini 設計，接龍文字框一併套用）
- [x] 1.3 index.html `formData()`：地點的換行（含前後空白）換成一個空格

## 2. 驗證

- [x] 2.1 `node test.js` 照常通過（後端未改）
- [x] 2.2 新增：長地址自動折行；含換行的地點送出後變成一個空格
- [x] 2.3 編輯：原地點正確帶入；沒改地點就儲存，不發異動卡片
- [x] 2.4 貼上接龍：地點仍正確帶入
- [ ] 2.5 手機 LINE 內實機確認版面
