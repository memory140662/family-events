## Why

建立活動時帶入的名單沒有筆數上限，而且每一戶都各自讀、寫試算表，期間鎖住所有群組的寫入。沙箱實測：帶入 10 戶讀表 25 次、300 戶 605 次；以每次 0.5～1 秒估算，10 戶就可能超過其他人等鎖的 10 秒上限。惡意請求可卡住全部群組，正常的大家族也可能碰到。

## What Changes

- 一次最多帶入 50 戶，超過就整筆拒絕並說明；網頁、API、「#新活動」一致。
- 新稱呼與報名各一次批次寫入，讀寫次數不隨戶數增加。
- 50 戶以內的行為與結果不變。

## Capabilities

### New Capabilities
（無）

### Modified Capabilities
- `event-signup`: 「從接龍建立活動」加上筆數上限。

## Impact

- `Code.gs`：`write()` 的 create、`chatEvent()`、批次寫入（沿用 `asText()`，須在 store-input-as-text 之後）。
- `test.js`：上限與讀表次數測試。需重新部署 `Code.gs`；前端不變（錯誤訊息沿用既有顯示方式）。
