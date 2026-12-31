## ADDED Requirements

### Requirement: 輸入一律存成文字
系統寫入試算表的所有外部輸入（活動名稱、地點、稱呼、群組名稱、LINE 使用者代碼等）SHALL 存成文字，MUST NOT 被試算表當成公式執行；讀回時 SHALL 與輸入內容相同。

#### Scenario: 地點填公式
- **WHEN** 有人以網頁、API 或「#新活動」建立地點為「=members!B2」的活動
- **THEN** 地點顯示「=members!B2」這串文字，不會出現試算表其他格子的內容

#### Scenario: 稱呼填公式
- **WHEN** 有人把稱呼設為「=1+1」並報名
- **THEN** 稱呼與名單都顯示「=1+1」，且之後開啟仍認得同一個稱呼
