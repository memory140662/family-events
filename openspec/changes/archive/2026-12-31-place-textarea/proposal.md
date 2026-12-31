## Why

地點欄位是單行輸入框，地址較長時後半段會被捲出畫面，填寫或編輯時看不到完整內容、不好核對。

## What Changes

- 新增／編輯活動表單的「地點」由單行 `input` 改為兩行高的 `textarea`，長地址自動折行；一般「店名＋地址」（約 30 字內）兩行可完整看到，更長時在框內上下捲動。
- 行高（Gemini 設計）：所有 `textarea` 統一 `line-height: 1.4`、`resize: none`，地點框總高約 76px；同頁的接龍文字框也會套用，由約 116px 變為約 104px。
- 地點仍是一行資料：輸入或貼上的換行，送出時 SHALL 換成一個空格，網頁、活動卡片與異動卡片的顯示方式不變。
- 50 字上限、選填、接龍帶入地點皆不變。

## 不在範圍內

- 保留換行的多行地點、放寬 50 字上限。

## Capabilities

### New Capabilities
（無）

### Modified Capabilities
- `event-signup`: 「新增活動」需求補上地點輸入方式（編輯共用同一表單）。

## Impact

- `index.html`：`createForm()` 的地點欄位、`formData()` 的換行處理、既有 `textarea` 樣式規則。
- 後端 `Code.gs` 不變，不需重新部署 Apps Script。
