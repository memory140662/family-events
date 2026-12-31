## Decisions

1. **驗證 access token**（原案為 ID Token）：前端送 `liff.getAccessToken()`，後端呼叫 `GET /oauth2/v2.1/verify` 確認有效且 `client_id` 是本服務的 LINE Login channel（LIFF ID「-」前的數字），再以 `GET /v2/profile` 取得 userId。改用原因：ID Token 只有 1 小時效期且 LINE 內無法重新登入，還要新增 `openid` 授權；access token 效期 12 小時，沿用既有 `profile` 授權。
2. **群組成員查詢**：`GET /v2/bot/group/{groupId}/member/{userId}`，200＝成員、404＝非成員，其他＝錯誤並拒絕。
3. **快取**：`CacheService` 存使用者（以 token 的 SHA-256 當鍵，不存 token 本身）與成員身分各 10 分鐘；非成員只存 1 分鐘，剛入群的人很快就能用。取捨：退群後最多 10 分鐘才失效。
4. **非成員須同時持有群組代碼與活動代碼**；只有群組代碼時拒絕。已結束與不存在的活動回同一訊息。
5. **非成員的稱呼**：只能新增群組內尚不存在的稱呼，取得後不能更換；報名只能用「只有自己使用」的稱呼，避免覆蓋別戶（含已退群但仍留有舊稱呼的人）。
6. **畫面由 Gemini 設計**：先顯示活動再輸入稱呼；沒有返回、分享、編輯；完成頁不提示「未通知群組」；群組名單不標示外部人士。

## Risks

- 官方文件未說明未認證官方帳號能否查詢成員；只用電腦版 LINE 且未同意提供資料者可能查不到 → 部署前以既有 members 名單實測。
- 第一次載入多三次網路請求 → 以快取降低，實測載入時間。
