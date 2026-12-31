// 執行：node test.js —— 用假的 Apps Script 環境載入 Code.gs，驗證報名與 Bot 的核心規則
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const sheets = {}; // 綁定本程式的那一份試算表（所有群組共用）
const fetched = [];
let reads = 0; // 讀試算表次數：每次約 0.5～1 秒，是載入慢的主因
// 真試算表的行為（2026-12-31 實測）：純文字格式擋不住「=」，照樣變成公式；開頭加單引號才是文字，讀回不含單引號
const typed = x => typeof x !== 'string' ? x : x[0] === "'" ? x.slice(1) : x[0] === '=' ? '公式結果' : x;
const fakeSheet = () => {
  const data = [];
  return {
    // 格子可放 { v, disp } 模擬「被試算表轉成日期」：getValues 拿到日期物件 v，畫面上顯示 disp
    appendRow: r => data.push(r),
    getLastRow: () => data.length,
    getDataRange: () => ({
      getValues: () => data.map(r => r.map(x => x && x.disp ? x.v : x)),
      getDisplayValues: () => (reads++, data).map(r => r.map(x => x && x.disp ? x.disp : String(x))),
    }),
    getRange: (row, col) => ({ setNumberFormat() { return this; }, setValues: vs => vs.forEach((v, i) => { const line = data[row - 1 + i] ??= []; v.forEach((x, j) => { line[col - 1 + j] = typed(x); }); }) }),
    deleteRow: row => data.splice(row - 1, 1),
  };
};
let lineGroupName = '江家群組'; // LINE 上目前的群組名稱
const memo = new Map(), outsiders = new Set(); // 快取；outsiders：LINE 說不在群組的人（群組＋userId）
let lineDown = false, asked = 0;
let uuid = 0, clock = '2026-11-01T12:00';
const ctx = {
  SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n], insertSheet: n => (sheets[n] = fakeSheet()) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => ({ HOOK_KEY: 'k', LIFF_ID: 'L', CHANNEL_TOKEN: 't' })[k] }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Utilities: { formatDate: (d, tz, f) => f.includes('HH') ? clock : clock.slice(0, 10), getUuid: () => 'ev' + ++uuid + '-xxxxxxx',
    DigestAlgorithm: {}, computeDigest: (_, t) => t, base64Encode: t => 'h:' + t }, // 「今天」固定為 2026-11-01
  UrlFetchApp: { fetch: (url, opt) => {
    const res = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
    if (/verify|profile|\/member\//.test(url)) { // 身分查詢：token「tok-甲」代表使用者甲本人
      asked++;
      if (lineDown) return res(500, {});
      const token = url.includes('verify') ? decodeURIComponent(url.split('access_token=')[1]) : opt.headers.Authorization.slice(7);
      if (url.includes('verify')) return token.startsWith('tok-') ? res(200, { client_id: 'L', expires_in: 9 }) : token.startsWith('other-') ? res(200, { client_id: 'X', expires_in: 9 }) : res(400, {});
      if (url.includes('profile')) return res(200, { userId: token.slice(4) });
      const [, g, u] = url.match(/group\/(.+)\/member\/(.+)/);
      return outsiders.has(g + u) ? res(404, {}) : res(200, { userId: u });
    }
    fetched.push({ url, opt }); return res(200, { groupName: lineGroupName });
  } },
  CacheService: { getScriptCache: () => ({ get: k => memo.get(k) ?? null, put: (k, v) => memo.set(k, v) }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/Code.gs', 'utf8'), ctx);

const hook = (events, key = 'k') => ctx.doPost({ parameter: { hook: key }, postData: { contents: JSON.stringify({ events }) } });
const call = (userId, action, data = {}, g = 'G1') =>
  JSON.parse(ctx.doPost({ parameter: {}, postData: { contents: JSON.stringify({ g, token: 'tok-' + userId, userId: '自報的不算', action, ...data }) } }).s);

const say = (text, src) => hook([{ type: 'message', source: src, replyToken: 'r', message: { type: 'text', text } }]);
const lastReply = () => JSON.parse(fetched.at(-1).opt.payload).messages[0].text;
const dm = userId => ({ type: 'user', userId });
const inGroup = (g, userId) => ({ type: 'group', groupId: g, userId });

// 私訊只回使用說明，不再要求共用試算表（也就不會曝露部署者的 Gmail）
say('你好', dm('u1'));
assert.match(lastReply(), /邀進家族群組/);
assert.doesNotMatch(lastReply(), /@/);

// 密鑰不對的 webhook 不能登記群組（防止有人偽造 LINE 事件）
hook([{ type: 'join', source: inGroup('G1'), replyToken: 'r' }], 'wrong');
assert.equal(call('u1', 'load').code, 'unbound', '未登記的群組連結無效，且前端能辨識原因');

// Bot 被邀進群組 → 自動登記並回覆帶群組 ID 的連結，不用任何設定
hook([{ type: 'join', source: inGroup('G1'), replyToken: 'r' }]);
assert.match(lastReply(), /liff\.line\.me\/L\?g=G1/);
assert.equal(call('u1', 'load').groupName, '江家群組');

// 舊版流程中加入、還沒登記的群組：打「#報名」就補登記，不會卡住
say('#報名', inGroup('G0', 'u1'));
assert.match(lastReply(), /g=G0/);
assert.ok(!call('u1', 'load', {}, 'G0').error);
say('#報名', inGroup('G0', 'u1'));
assert.equal(sheets.groups.getDataRange().getValues().filter(r => r[0] === 'G0').length, 1, '重複打「#報名」不會重複登記');

// 一般聊天不回應（不洗版、不碰聊天內容）；家人日常只打「報名」也不能觸發，要加 # 前綴
const before = fetched.length;
['晚餐吃什麼', '報名', '我要報名', '綁定', '#報名吧'].forEach(t => say(t, inGroup('G1', 'u1')));
assert.equal(fetched.length, before);
// 長輩用注音／手寫常打出全形「＃」或多一個空白，都要認得
[' #報名 ', '＃報名', '# 報名'].forEach(t => say(t, inGroup('G1', 'u1')));
assert.equal(fetched.length, before + 3);

// 未選家庭不能報名；選過之後記住
assert.equal(call('u1', 'load').family, null);
call('u1', 'join', { family: '江' });
call('u2', 'join', { family: '江' }); // 同一家另一位成員
call('u3', 'join', { family: '花' });
call('u4', 'join', { family: '蓉' });
call('u5', 'join', { family: '林' });
assert.equal(call('u1', 'load').family, '江');
assert.deepEqual(call('u1', 'load').families, ['江', '花', '蓉', '林']);

// 新增活動：過期的不列出，依日期排序
call('u1', 'create', { title: '掃墓', date: '2026-11-28', time: '08:00' });
call('u1', 'create', { title: '11月慶生餐會', date: '2026-11-14', time: '11:30', place: '龍潭蔣府宴' });
call('u1', 'create', { title: '上個月聚餐', date: '2026-10-01' });
assert.ok(call('u1', 'create', { title: '', date: '2026-12-01' }).error, '活動名稱必填');
let s = call('u1', 'load');
assert.deepEqual(s.events.map(e => e.title), ['11月慶生餐會', '掃墓']);
const party = s.events[0].id;

// 報名統計：spec 範例 —— 花 1、江 3、蓉 不去、林 未回覆 → 共 4 位
call('u3', 'signup', { eventId: party, count: 1 });
call('u1', 'signup', { eventId: party, count: 3 });
call('u4', 'signup', { eventId: party, count: 0 });
let ev = call('u1', 'load').events[0];
assert.equal(ev.total, 4);
assert.deepEqual(ev.pending, ['林']);

// 同一家另一位成員改人數 → 覆蓋而不是累加（這正是接龍會出錯的地方）
ev = call('u2', 'signup', { eventId: party, count: 2 }).events[0];
assert.equal(ev.total, 3);
assert.deepEqual(ev.replies.find(r => r.family === '江'), { family: '江', count: 2 });

// 編輯：只有建立者（u1）能改；改時間後報名照舊，不用大家重報
assert.equal(call('u1', 'load').events.find(e => e.id === party).canEdit, true);
assert.equal(call('u3', 'load').events.find(e => e.id === party).canEdit, false);
const edit = (u, data) => call(u, 'edit', { eventId: party, title: '11月慶生餐會', date: '2026-11-14', time: '11:30', place: '龍潭蔣府宴', ...data });
assert.match(edit('u3', { time: '12:00' }).error, /建立/, '非建立者不能改（長輩誤觸、或改到別人的活動）');
assert.match(edit('u1', { date: '2026-10-31' }).error, /早於今天/, '改成過去日期會讓活動從列表消失');
assert.ok(edit('u1', { date: '2027-02-31' }).error, '不存在的日期不能存（直接呼叫 API 時）');
assert.ok(edit('u1', { time: '25:99' }).error, '時間只能空白或 HH:mm');
ev = edit('u1', { time: '12:00' }).events.find(e => e.id === party);
assert.deepEqual([ev.time, ev.total, ev.replies.length], ['12:00', 3, 3]);
assert.equal(sheets.events.getDataRange().getValues().filter(r => r[0] === party)[0][6], 'u1', '編輯後建立者不變');

// 稱呼打錯：新增了「汪」又換回原本的「江」→ 沒人用、也沒報名的「汪」自動消失，不會一直掛在「尚未回覆」
call('u6', 'join', { family: '汪' });
call('u6', 'join', { family: '江' });
assert.ok(!call('u6', 'load').families.includes('汪'));
// 但已經有報名的稱呼不能自動刪（報名會不見），留給管理者判斷
call('u7', 'join', { family: '汪汪' });
call('u7', 'signup', { eventId: party, count: 1 });
call('u7', 'join', { family: '江' });
assert.ok(call('u7', 'load').families.includes('汪汪'));

// 修改稱呼：自己的稱呼改名，同稱呼的其他成員與報名都跟著改，總數不變
call('u5', 'signup', { eventId: party, count: 2 });
const total0 = call('u5', 'load').events.find(e => e.id === party).total;
s = call('u5', 'rename', { family: '林家' });
assert.equal(s.family, '林家');
assert.ok(s.families.includes('林家') && !s.families.includes('林'));
ev = s.events.find(e => e.id === party);
assert.deepEqual([ev.replies.find(r => r.family === '林家').count, ev.total], [2, total0]);
// 不能改成已經有的稱呼（同場兩邊都有報名時無法判斷要留哪筆）
assert.match(call('u5', 'rename', { family: '江' }).error, /已經有了/);
assert.ok(call('u99', 'rename', { family: 'X' }).error, '還沒選稱呼的人不能改');

// 人數超出範圍、別的群組的活動、別的群組的連結都要擋下
// 上限 12：大家族三代同堂一桌報得下；13 要擋（網頁按鈕只到 12，前後端要一致）
const prev = call('u1', 'load').events.find(e => e.id === party).replies.find(r => r.family === '江').count;
assert.ok(!call('u1', 'signup', { eventId: party, count: 12 }).error, '12 位要能報');
assert.ok(call('u1', 'signup', { eventId: party, count: 13 }).error);
call('u1', 'signup', { eventId: party, count: prev });
hook([{ type: 'join', source: inGroup('G2'), replyToken: 'r' }]);
call('u9', 'join', { family: '陳' }, 'G2');
assert.ok(call('u9', 'signup', { eventId: party, count: 2 }, 'G2').error, '不能報名別的群組的活動');
assert.equal(call('u9', 'load', {}, 'G2').events.length, 0, '看不到別的群組的活動');
assert.ok(call('u1', 'load', {}, 'GX').error, '未登記的群組連結無效');


// 試算表會把「2026-11-20」「18:00」自動轉成日期／時間（家人手動改試算表時也一定會）。
// 日期物件換算時區曾讓「週六 11:30」變成「週五 03:30」，所以要以試算表畫面上顯示的文字為準（日期物件故意給錯的時區）
sheets.events.appendRow(['evD', 'G1', '手改的聚餐', { v: new Date(Date.UTC(2026, 10, 19, 16)), disp: '2026/11/20' },
  { v: new Date(Date.UTC(1899, 11, 30, 10)), disp: '下午 6:00:00' }, '', 'u1', '']);
ev = call('u1', 'load').events.find(e => e.id === 'evD');
assert.deepEqual([ev.date, ev.time], ['2026-11-20', '18:00']);

// 接龍匯入：用家人真正的寫法（spec 範例）解析出活動與已接龍的家庭
const chain = '11月慶生餐會邀約\n日時：\n11/14（六）11:30\n場所：龍潭-蔣府宴\n出席請接龍：\n花*1\n江*3 \n';
assert.deepEqual(call('u1', 'parse', { text: chain }), { title: '11月慶生餐會', date: '2026-11-14', time: '11:30',
  place: '龍潭-蔣府宴', entries: [{ family: '花', count: 1 }, { family: '江', count: 3 }], over: [] });
// 家人會寫「3+1」（大人＋小孩），要加總，不能整行漏掉
assert.deepEqual(call('u1', 'parse', { text: chain + '華*3+1\n' }).entries.at(-1), { family: '華', count: 4 });
// 家人常省略「日時：」「場所：」：日期下一行就是地點；但下一行是接龍、標籤或時間時不能誤當地點（卡片會顯示錯的地點）
// 也常寫「小明 1」不加 *，整行漏掉的話主揪以為人到齊了
let p = call('u1', 'parse', { text: '慶生餐會\n01/01 11:30\n家中\n小明 1\n小花 3+1' });
assert.deepEqual([p.place, p.entries], ['家中', [{ family: '小明', count: 1 }, { family: '小花', count: 4 }]]);
assert.equal(call('u1', 'parse', { text: '慶生餐會\n01/01 11:30\n小明 1' }).place, '', '接龍行不是地點');
p = call('u1', 'parse', { text: '慶生餐會\n01/01\n11:30\n出席請接龍：\n小明 1' });
assert.deepEqual([p.place, p.entries], ['', [{ family: '小明', count: 1 }]], '時間行、標籤行都不是地點');
assert.equal(call('u1', 'parse', { text: '慶生餐會\n01/01 11:30\n出席請接龍：\n小明*1' }).place, '');
// 「名字 數字」會撞到標題與地點：標題、含冒號的行不能變成一戶「慶生餐會」「場所：台北」
p = call('u1', 'parse', { text: '慶生餐會 2\n01/01\n場所：台北 101\n小明*1' });
assert.deepEqual([p.title, p.place, p.entries], ['慶生餐會 2', '台北 101', [{ family: '小明', count: 1 }]]);
// 接龍沒寫年份：已過的月日要算明年，不然活動一建立就「過期」看不到
assert.equal(call('u1', 'parse', { text: '春酒\n1/5 18:00\n林*2' }).date, '2027-01-05');
// 不是接龍的文字：什麼都不帶入，也不寫入任何資料
const n = sheets.events.getDataRange().getValues().length;
assert.deepEqual(call('u1', 'parse', { text: '晚餐吃什麼' }), { title: '晚餐吃什麼', date: '', time: '', place: '', entries: [], over: [] });
// 接龍超過 12 人：不帶入，但要回報給使用者（以前會整行默默消失，主揪以為全匯入了）；同一家以最後一行為準
const r = call('u1', 'parse', { text: chain + '陳*15\n周*20\n周*6\n林*12' });
assert.deepEqual(r.over, [{ family: '陳', count: 15 }], '被後面改正的那行不該再警告');
assert.ok(r.entries.some(e => e.family === '周' && e.count === 6) && r.entries.some(e => e.family === '林' && e.count === 12));
assert.equal(sheets.events.getDataRange().getValues().length, n, 'parse 只解析不寫入');

// 確認後建立：接龍的報名一併寫入，沒見過的家庭一併建立
s = call('u3', 'create', { title: '尾牙', date: '2026-12-20', entries: [{ family: '花', count: 1 }, { family: '阿姨', count: 2 }, { family: '壞', count: 99 }] });
ev = s.events.find(e => e.id === s.created); // 回傳新活動 id，卡片連結才能直接開到這一場
assert.equal(ev.title, '尾牙');
assert.equal(ev.total, 3);
assert.ok(s.families.includes('阿姨') && !s.families.includes('壞'), '人數不合理的行不匯入');

// #新活動：群組裡用家人原本的接龍格式直接建立活動，Bot 回新活動卡片
const lastMsg = () => JSON.parse(fetched.at(-1).opt.payload).messages[0];
const eventsIn = g => sheets.events.getDataRange().getValues().filter(r => r[1] === g);
say('#新活動\n12月慶生餐會邀約\n日時：\n12/12（六）11:30\n場所：龍潭-蔣府宴\n出席請接龍：\n花*1\n周*3+1', inGroup('G1', 'u3'));
assert.equal(lastMsg().type, 'flex');
assert.match(lastMsg().altText, /新活動：12月慶生餐會/);
assert.match(JSON.stringify(lastMsg()), /新增稱呼：周/, '接龍裡沒見過的稱呼要讓大家看得到，打錯字才發現得了');
assert.match(JSON.stringify(lastMsg()), /g=G1&e=/, '卡片按鈕直達這一場');
ev = call('u3', 'load').events.find(e => e.title === '12月慶生餐會');
assert.deepEqual([ev.date, ev.time, ev.place, ev.total, ev.canEdit], ['2026-12-12', '11:30', '龍潭-蔣府宴', 5, true], '發指令的人就是建立者，之後能用網頁編輯');
// 同一則再貼一次：不重複建立，回原本那場
const count = eventsIn('G1').length;
say('#新活動\n12月慶生餐會邀約\n12/12 11:30\n花*1', inGroup('G1', 'u1'));
assert.equal(eventsIn('G1').length, count);
assert.match(lastMsg().altText, /已建立/);
assert.match(JSON.stringify(lastMsg()), /花 1、周 4/, '重複時顯示這場實際的報名，不是這次貼的名單');
// 只打指令、缺日期、拿不到身分：都不建立，並告訴對方怎麼做
say('＃新活動', inGroup('G1', 'u1'));
assert.match(lastReply(), /例如/);
say('#新活動\n聚餐\n花*1', inGroup('G1', 'u1'));
assert.match(lastReply(), /找不到活動日期/);
say('#新活動\n春酒\n1/5', inGroup('G1'));
assert.match(lastReply(), /無法辨識/);
assert.equal(eventsIn('G1').length, count);
// 接龍有人超過 12：卡片照舊（不改 LINE 卡片），另回一則文字說明哪一家沒帶入、怎麼補
say('#新活動\n跨年聚餐\n12/31 18:00\n花*2\n陳*15', inGroup('G1', 'u1'));
let msgs = JSON.parse(fetched.at(-1).opt.payload).messages;
assert.deepEqual(msgs.map(m => m.type), ['flex', 'text']);
assert.match(msgs[1].text, /陳（15 人）/);
assert.doesNotMatch(JSON.stringify(msgs[0]), /陳/, '超過上限的不寫進活動');
// 沒超過就只有卡片一則
say('#新活動\n元旦登山\n1/1 08:00\n花*2', inGroup('G1', 'u1'));
assert.equal(JSON.parse(fetched.at(-1).opt.payload).messages.length, 1);
// 還沒登記的群組也能直接用
say('#新活動\n春酒\n1/5 18:00', inGroup('G7', 'u1'));
assert.equal(call('u1', 'load', {}, 'G7').events[0].date, '2027-01-05');

// 活動結束（開始後 3 小時；沒填時間＝當天結束）就從列表消失，也不能再報名或編輯——長輩不會對著已結束的聚會改人數
const listed = (u, title) => call(u, 'load').events.some(e => e.title === title);
clock = '2026-11-14T14:59'; // 慶生餐會 12:00 開始，晚到的還能改人數
assert.ok(listed('u1', '11月慶生餐會'));
assert.ok(!call('u3', 'signup', { eventId: party, count: 2 }).error);
clock = '2026-11-14T15:00';
assert.ok(!listed('u1', '11月慶生餐會'));
const old = call('u1', 'load').past.find(e => e.id === party); // 結束後移到「以前辦過的聚會」，報名照樣看得到
assert.ok(old && old.total > 0 && old.replies.length);
assert.deepEqual(old.pending, [], '已結束的不列尚未回覆（成員會變，無法還原當時）');
assert.match(call('u3', 'signup', { eventId: party, count: 1 }).error, /結束/);
assert.match(edit('u1', { date: '2026-11-14', time: '12:00' }).error, /結束/, '結束後不能改（列表已看不到，只擋直接呼叫 API）');
clock = '2026-12-20T23:59'; // 尾牙沒填時間
assert.ok(listed('u3', '尾牙'));
clock = '2026-12-21T00:00';
assert.ok(!listed('u3', '尾牙'));

// 刪除打錯的稱呼：只能刪沒人選用的；未結束活動的報名一起取消，已結束的留作紀錄
clock = '2026-12-21T09:00'; // 尾牙（12/20，阿姨 2 位）已結束
const winter = call('u1', 'create', { title: '冬至', date: '2026-12-22', entries: [{ family: '阿姨', count: 2 }, { family: '花', count: 1 }] }).created;
const newYear = call('u1', 'create', { title: '元旦', date: '2027-01-01', entries: [{ family: '阿姨', count: 1 }] }).created;
s = call('u1', 'load');
assert.ok(s.unclaimed.includes('阿姨') && !s.unclaimed.includes('江'));
assert.match(call('u1', 'drop', { family: '江' }).error, /有人在用/, '有人選用的不能刪，否則那人會變成沒有稱呼');
assert.ok(call('u1', 'drop', { family: '不存在' }).error);
s = call('u1', 'drop', { family: '阿姨' });
assert.ok(!s.families.includes('阿姨'));
assert.deepEqual(s.events.find(e => e.id === winter).replies, [{ family: '花', count: 1 }], '刪掉的稱呼不再計入人數');
assert.deepEqual(s.events.find(e => e.id === newYear).replies, [], '多筆報名都要刪到，不能刪錯列');
assert.ok(sheets.signups.getDataRange().getValues().some(r => r[1] === '阿姨'), '已結束活動的報名保留');

// 進群歡迎：連結、隱私說明，以及可長按複製的「#新活動」範例——範例原封不動傳回群組就要能建立活動
hook([{ type: 'join', source: inGroup('G8'), replyToken: 'r' }]);
const welcome = JSON.parse(fetched.at(-1).opt.payload).messages.map(m => m.text);
assert.equal(welcome.length, 3);
assert.match(welcome[0], /g=G8[\s\S]*privacy\.html/);
say(welcome[2], inGroup('G8', 'u1'));
assert.equal(lastMsg().type, 'flex', '複製範例直接送出就建立活動');
assert.equal(call('u1', 'load', {}, 'G8').events[0].title, welcome[2].split('\n')[1], '活動名稱就是範例第一行（改範例不用改測試）');

// 群組在 LINE 改名：網頁打開後背景同步；查不到名稱（例如 Bot 已被移出）就保留原名
lineGroupName = '江家大家庭';
assert.equal(call('u1', 'syncName').groupName, '江家大家庭');
assert.equal(call('u1', 'load').groupName, '江家大家庭');
lineGroupName = '';
call('u1', 'syncName');
assert.equal(call('u1', 'load').groupName, '江家大家庭');

// 歷史活動：新到舊、最多 20 場，只看自己群組
hook([{ type: 'join', source: inGroup('G9'), replyToken: 'r' }]);
for (let d = 1; d <= 22; d++) call('u1', 'create', { title: '聚' + d, date: '2026-01-' + String(d).padStart(2, '0') }, 'G9');
const past = call('u1', 'load', {}, 'G9').past;
assert.equal(past.length, 20);
assert.deepEqual([past[0].title, past[19].title], ['聚22', '聚3']);

// 效能：每張分頁一次請求只讀一次
reads = 0; call('u1', 'load');
assert.equal(reads, 5, '打開網頁只讀 groups、families、members、events、signups 各一次');
reads = 0; call('u1', 'signup', { eventId: winter, count: 2 });
assert.equal(reads, 6, '報名：groups＋鎖內 members、events、signups＋寫入後只重讀 families 與被改的 signups');

// 任何輸入都不能變成公式：否則地點填「=members!B2」就會讀到別的群組的資料
lineGroupName = '=groups!A2';
hook([{ type: 'join', source: inGroup('GF'), replyToken: 'r' }]);
call('=u', 'join', { family: '=1+1' }, 'GF');
call('=u', 'create', { title: '=A1', date: '2027-03-20', place: '=members!B2', entries: [{ family: '=B1', count: 2 }] }, 'GF');
say('#新活動\n=C1\n3/21 11:30\n=members!B3\n=D1*3', inGroup('GF', '=u'));
let f = call('=u', 'load', {}, 'GF');
assert.deepEqual([f.groupName, f.family, f.families], ['=groups!A2', '=1+1', ['=1+1', '=B1', '=D1']], '讀回與輸入相同，也還認得同一個人');
assert.deepEqual(f.events.map(e => [e.title, e.place, e.replies[0].family]), [['=A1', '=members!B2', '=B1'], ['=C1', '=members!B3', '=D1']]);
// 更新既有列（put）也要一樣，單引號開頭的字也不能被吃掉
f = call('=u', 'edit', { eventId: f.events[0].id, title: "'引號", date: '2027-03-20', place: '=groups!A1' }, 'GF');
assert.deepEqual([f.events[0].title, f.events[0].place, f.events[0].time], ["'引號", '=groups!A1', '']);

// 帶入名單：寫入時會鎖住所有群組，所以讀表次數不能隨戶數增加，戶數也要有上限
lineGroupName = '大家族';
hook([{ type: 'join', source: inGroup('GB'), replyToken: 'r' }]);
const homes = (n, p) => [...Array(n)].map((_, i) => ({ family: p + i, count: 1 }));
const big = (n, p) => { reads = 0; const s = call('b1', 'create', { title: p, date: '2027-04-01', entries: homes(n, p) }, 'GB'); return [reads, s]; };
const [one] = big(1, '一'), [fifty, full] = big(50, '滿');
assert.equal(fifty, one, '50 戶與 1 戶讀表次數相同');
assert.equal(full.events.find(e => e.title === '滿').total, 50);
assert.equal(full.families.length, 51);
const snap = () => JSON.stringify(['families', 'members', 'events', 'signups'].map(n => sheets[n].getDataRange().getValues()));
let was = snap();
assert.match(big(51, '爆')[1].error, /最多.*50 戶/);
say('#新活動\n爆\n4/2\n' + homes(51, '聊').map(e => e.family + '*1').join('\n'), inGroup('GB', 'b1'));
assert.match(lastReply(), /最多.*50 戶/, '群組裡也要說明原因，不能沒反應');
assert.match(call('b1', 'create', { title: '壞', date: '2027-04-03', entries: [null] }, 'GB').error, /./);
assert.equal(snap(), was, '被拒絕時什麼都不能寫入');
assert.equal(call('b1', 'create', { title: '同', date: '2027-04-05', entries: Array(51).fill({ family: '滿1', count: 2 }) }, 'GB').events.at(-1).total, 2, '上限算的是戶數，同一戶重複 51 筆只算 1 戶');
// 批次寫入後規則不變：已有的稱呼不重複新增，同一戶以最後一筆為準，人數不對的略過
const mix = call('b1', 'create', { title: '混', date: '2027-04-04', entries: [{ family: '滿0', count: 1 }, { family: '新戶', count: 2 }, { family: ' 新戶 ', count: 3 }, { family: '錯', count: 99 }] }, 'GB');
assert.deepEqual(mix.events.find(e => e.title === '混').replies, [{ family: '滿0', count: 1 }, { family: '新戶', count: 3 }]);
assert.equal(mix.families.length, 52);

// 身分：只信 LINE 驗證過的 token。群組連結會被分享出去，光有連結不能冒充別人
lineGroupName = '身分';
hook([{ type: 'join', source: inGroup('GI'), replyToken: 'r' }]);
call('媽', 'join', { family: '江' }, 'GI');
const evA = call('媽', 'create', { title: 'A', date: '2027-05-01', entries: [{ family: '江', count: 3 }] }, 'GI').created;
const evB = call('媽', 'create', { title: 'B', date: '2027-05-02', place: '住家地址' }, 'GI').created;
for (const token of ['假的', 'other-媽', '', undefined]) {
  const bad = call('x', 'edit', { token, userId: '媽', eventId: evA, title: '駭', date: '2027-05-01' }, 'GI');
  assert.deepEqual([bad.code, bad.events], ['login', undefined], '過期、別的服務的、沒帶 token 都不放行，自報建立者也沒用');
}
asked = 0; call('媽', 'load', {}, 'GI'); assert.equal(asked, 0, '身分有快取，不是每次操作都多等 LINE');

// 外人（收到分享的好友）：只看得到、只能報名被分享的那一場
outsiders.add('GI友');
const ask = (action, data = {}, e = evA, u = '友') => call(u, action, { e, ...data }, 'GI');
let o = ask('load');
assert.deepEqual([o.guest, o.family, o.events.map(e => e.title), o.past, o.families, o.unclaimed, o.groupName], [true, null, ['A'], [], [], [], '']);
assert.deepEqual(o.events[0].pending, [], '不能從「尚未回覆」看到其他人的稱呼');
assert.doesNotMatch(JSON.stringify(o), /住家地址/);
assert.equal(ask('load', {}, '').code, 'members', '只有群組連結什麼都看不到');
assert.equal(ask('load', {}, '亂猜').code, 'gone');
assert.equal(ask('join', { family: '江' }).code, 'taken', '不能選別人的稱呼');
assert.match(ask('signup', { count: 0 }).error, /稱呼/);
assert.equal(ask('join', { family: '小美' }).family, '小美');
o = ask('signup', { count: 2, eventId: evB }); // 就算指定別場，也只會報到被分享的那場
assert.deepEqual(o.events[0].replies, [{ family: '江', count: 3 }, { family: '小美', count: 2 }]);
assert.deepEqual(call('媽', 'load', {}, 'GI').events[1].replies, []);
was = snap();
for (const [a, d] of [['create', { title: 'x', date: '2027-05-03' }], ['edit', { eventId: evA, title: 'x', date: '2027-05-01' }], ['rename', { family: 'x' }],
  ['drop', { family: '小美' }], ['syncName', {}], ['parse', { text: 'x' }], ['join', { family: '第二個' }], ['join', { family: '江' }]]) assert.ok(ask(a, d).error, a);
assert.equal(snap(), was, '外人的其他動作都不能改到資料');

// 同一個人之後收到同群組另一場的分享：沿用原本的稱呼，直接報名
assert.deepEqual([ask('load', {}, evB).family, ask('signup', { count: 1 }, evB).events[0].replies], ['小美', [{ family: '小美', count: 1 }]]);
// 稱呼若被群組成員也選用，就不再算外人自己的，要重新取名，免得改到別人的報名
call('姨', 'join', { family: '小美' }, 'GI'); assert.equal(ask('load', {}, evB).family, null);
call('姨', 'join', { family: '姨' }, 'GI'); assert.equal(ask('load', {}, evB).family, '小美');

// 退群的人：快取過期後就是外人，且不能再用全家共用的舊稱呼改報名
call('爸', 'join', { family: '江' }, 'GI');
outsiders.add('GI爸'); memo.clear();
assert.equal(call('爸', 'load', {}, 'GI').code, 'members');
assert.equal(ask('load', {}, evA, '爸').family, null);
assert.ok(ask('signup', { count: 0 }, evA, '爸').error);
assert.equal(call('媽', 'load', {}, 'GI').events[0].replies[0].count, 3);

// LINE 查不到就擋下，不可當成成員放行；恢復後正常
memo.clear(); lineDown = true;
o = call('媽', 'load', {}, 'GI'); assert.deepEqual([o.code, o.events], ['retry', undefined]);
lineDown = false; assert.equal(call('媽', 'load', {}, 'GI').family, '江');
// 已結束的活動，外人不能再看
const nowWas = clock; clock = '2027-05-01T23:00'; ask('load'); clock = '2027-05-02T00:00';
assert.equal(ask('load').code, 'gone'); clock = nowWas;

// 取消活動：建立者才能取消；取消後大家看得到已取消、不能再報名，報名紀錄留著
lineGroupName = '取消';
hook([{ type: 'join', source: inGroup('GC'), replyToken: 'r' }]);
const gc = (u, a, d = {}) => call(u, a, d, 'GC');
gc('主', 'join', { family: '甲' }); gc('客', 'join', { family: '乙' });
const early = gc('主', 'create', { title: '早', date: '2027-06-01', entries: [{ family: '甲', count: 3 }, { family: '路人', count: 2 }] }).created;
const late = gc('主', 'create', { title: '晚', date: '2027-06-02' }).created;
// 正式試算表沒有 cancelledAt 這一欄：要自動補上，舊活動都算未取消
const legacy = sheets.events.getDataRange().getValues().map(r => r.slice(0, 8));
sheets.events = fakeSheet(); legacy.forEach(r => sheets.events.appendRow(r));
assert.deepEqual(gc('主', 'load').events.map(e => e.cancelled), [false, false]);
assert.equal(sheets.events.getDataRange().getValues()[0][8], 'cancelledAt');

was = snap();
assert.match(gc('客', 'cancel', { eventId: early }).error, /只有建立/);
assert.match(call('主', 'cancel', { eventId: early }, 'G1').error, /找不到/, '不能跨群組取消');
assert.equal(snap(), was);
let k = gc('主', 'cancel', { eventId: early });
assert.deepEqual(k.events.map(e => [e.title, e.cancelled, e.canEdit]), [['晚', false, true], ['早', true, false]], '已取消的排後面，不再能編輯');
assert.equal(k.events[1].total, 5, '報名紀錄保留');
was = snap();
assert.match(gc('客', 'signup', { eventId: early, count: 1 }).error, /取消/, '取消前就開著網頁的人也不能報');
assert.match(gc('主', 'edit', { eventId: early, title: 'x', date: '2027-06-01' }).error, /取消/);
assert.ok(!gc('主', 'cancel', { eventId: early }).error, '重複按不報錯');
assert.equal(snap(), was, '也不改取消時間');
gc('主', 'drop', { family: '路人' });
assert.equal(gc('主', 'load').events[1].total, 5, '整理稱呼不動已取消活動的紀錄');
// 外部人士：看得到已取消，但看不到名單，也不能再取稱呼
outsiders.add('GC外');
k = gc('外', 'load', { e: early });
assert.deepEqual([k.events[0].title, k.events[0].cancelled, k.events[0].replies, k.events[0].total], ['早', true, [], 0]);
assert.match(gc('外', 'join', { e: early, family: '外人' }).error, /取消/);
assert.ok(gc('外', 'cancel', { e: late, eventId: late }).error, '外部人士不能取消');
// 取消後可用同名同日重辦；未取消的仍擋重複
const again = () => { say('#新活動\n早\n6/1', inGroup('GC', '主')); return gc('主', 'load').events.filter(e => e.title === '早').length; };
assert.deepEqual([again(), again()], [2, 2]);
// 已結束的不能取消；歷史仍標示已取消
clock = '2027-06-03T00:00';
assert.match(gc('主', 'cancel', { eventId: late }).error, /結束/);
assert.ok(!gc('主', 'cancel', { eventId: early }).error, '早就取消的，過了時間再按也不報錯');
assert.equal(gc('外', 'load', { e: early }).code, 'gone', '時間過了，外部人士就不能再看');
assert.deepEqual(gc('主', 'load').past.map(e => [e.title, e.cancelled]).sort(), [['早', false], ['早', true], ['晚', false]].sort());

console.log('全部通過 ✅');
