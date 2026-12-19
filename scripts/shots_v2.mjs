// v2 全链路真实浏览器走查：开店 → 装修 → 顾客留货/集章/订阅/问答 → 溯源 → 商户处理留货与盖章 → 管理台审核 → 远程登录。
// 用法：先启动服务（node 脚本默认连 8840 的走查实例），再运行 node scripts/shots_v2.mjs
// 环境变量：BASE（默认 http://127.0.0.1:8840）、ADMIN_PASS 或 ADMIN_PASS_FILE（远程登录用）
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:8840';
const OUT = '交付资料/截图_v2';
const REMOTE = process.env.REMOTE_BASE || 'http://santou.local:8840';
mkdirSync(OUT, { recursive: true });

const log = [], errors = [];
const note = (s) => { log.push(s); console.log(s); };
const step = async (name, fn) => {
  try { await fn(); note(`✔ ${name}`); }
  catch (e) { const msg = `✘ ${name}：${e.message}`; note(msg); errors.push(msg); }
};
const adminPass = process.env.ADMIN_PASS
  || (process.env.ADMIN_PASS_FILE && existsSync(process.env.ADMIN_PASS_FILE) ? readFileSync(process.env.ADMIN_PASS_FILE, 'utf8').trim() : '');

const SENTENCES = [
  '我是阿宁，在黎黄陂路市集卖陶瓷杯。',
  '素色马克杯38元一个，情侣对杯70元一套。',
  '周五到周日下午两点到晚上八点出摊，微信支付宝都可以。',
];
const Q = ['素色马克杯多少钱一个？', '可以打包带走吗？', '可以快递吗？', '能送货上门吗？'];

let sid = '';
const browser = await launch();
try {
  const p = await browser.newPage({ width: 1440, height: 900 });

  await step('01 摊主说三句话', async () => {
    await p.goto(BASE + '/');
    await p.waitFor("document.querySelector('#btnGen') && !document.querySelector('#loginBox') || document.querySelector('#loginBox').classList.contains('hidden')");
    for (let i = 0; i < 3; i++) await p.type(`#s${i}`, SENTENCES[i]);
    await p.eval('window.scrollTo(0, 0)');
    await sleep(600);
    await p.shot(`${OUT}/01_开店台_说三句话.png`);
  });

  await step('02 AI 整理 + 原话核对与红线自检', async () => {
    const t0 = Date.now();
    await p.click('#btnGen');
    await p.waitFor("!document.querySelector('#stepCheck').classList.contains('hidden')", 120000);
    await p.waitFor("document.querySelector('#preview').contentDocument && document.querySelector('#preview').contentDocument.querySelector('#cards .card')", 30000);
    await p.eval('window.scrollTo(0, 0)');
    await sleep(1200);
    note(`  生成草稿 ${((Date.now() - t0) / 1000).toFixed(1)} 秒（${await p.eval("document.querySelector('#srcTag').textContent")}）`);
    await p.shot(`${OUT}/02_AI整理_原话核对与红线自检.png`);
  });

  await step('03 AI 配图 + 确认上线', async () => {
    await p.click('#btnArt');
    await p.waitFor("/画好了|没有配置|失败|不可用/.test(document.querySelector('#artStatus').textContent)", 200000);
    note('  配图：' + (await p.eval("document.querySelector('#artStatus').textContent")));
    await p.click('#confirm');
    await p.waitFor("!document.querySelector('#btnPublish').disabled");
    await p.click('#btnPublish');
    await p.waitFor("!document.querySelector('#stepDone').classList.contains('hidden')", 30000);
    await sleep(1500);
    await p.eval('window.scrollTo(0, 0)');
    const url = await p.eval("document.querySelector('#doneUrl').value");
    sid = (url.match(/\/s\/([a-z0-9-]+)/) || [])[1] || '';
    note(`  上线：${await p.eval("document.querySelector('#doneTime').textContent")}；店铺 ${sid}`);
    await p.shot(`${OUT}/03_上线_计时与扫码分享.png`);
    if (!sid) throw new Error('没拿到店铺 id');
  });

  await step('04 我的小店', async () => {
    await p.click('.tab[data-view="mine"]');
    await p.waitFor(`document.querySelector('button[data-act="decor"][data-id="${sid}"]')`, 20000);
    await sleep(1000);
    await p.eval('window.scrollTo(0, 0)');
    await p.shot(`${OUT}/04_我的小店_店铺卡片.png`);
  });

  await step('05 装修：主题色 / 字体 / 模块顺序 / 自定义文字 / 知识', async () => {
    await p.click(`button[data-act="decor"][data-id="${sid}"]`);
    await p.waitFor("document.querySelector('.decor-grid') && !document.querySelector('#viewDecor').classList.contains('hidden')", 20000);
    await sleep(600);
    await p.shot(`${OUT}/05_装修_默认状态.png`);
    await p.click('.swatch[data-pal="teal"]');
    await p.click('[data-font="hand"]');
    for (const t of ['booking', 'stamp', 'text']) {
      await p.click(`.layout-item[data-type="${t}"] [data-lact="toggle"]`);
    }
    await p.type('.layout-item[data-type="text"] .li-text', '欢迎来摊位看看，杯子可以现场看实物。');
    await p.click('.layout-item[data-type="products"] [data-lact="up"]');
    await p.click('#addKn');
    await p.eval(`(() => { const r = document.querySelectorAll('#knList .kn-row'); const row = r[r.length - 1];
      row.querySelector('.kn-q').value = '可以打包带走吗'; row.querySelector('.kn-a').value = '可以，杯子会包好带走。';
      row.querySelector('.kn-q').dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(400);
    await p.shot(`${OUT}/06_装修_主题与模块自定义.png`);
    await p.click('#saveDecor');
    await p.waitFor("/装修/.test(document.querySelector('#toast').textContent)", 20000);
    note('  ' + (await p.eval("document.querySelector('#toast').textContent")));
    await sleep(600);
    await p.shot(`${OUT}/07_装修_已保存.png`);
  });

  // ---------- 顾客端（手机） ----------
  const m = await browser.newPage({ width: 390, height: 844, mobile: true, scale: 2 });
  await step('08 顾客端店铺页（装修生效）', async () => {
    await m.goto(`${BASE}/s/${sid}`, 1500);
    await m.waitFor("document.querySelector('#cards .card')", 30000);
    await m.waitFor("!document.querySelector('#bookingBlock').classList.contains('hidden')", 15000);
    await sleep(1500);
    await m.shot(`${OUT}/08_顾客端_店铺页整页.png`, { full: true });
  });

  let stampCode = '';
  await step('09 顾客留货 + 订阅 + 集章', async () => {
    await m.eval("document.querySelector('#bookingBlock').scrollIntoView({ block: 'start' })");
    await sleep(500);
    await m.eval(`(() => { const q = document.querySelector('#rvQty'); q.value = '2'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await m.type('#rvPickup', '周六下午3点左右');
    await m.type('#rvContact', '微信 aning_ceramic');
    await m.click('#rvBtn');
    await m.waitFor("/已留货/.test(document.querySelector('#rvStatus').textContent)", 20000);
    await sleep(500);
    await m.shot(`${OUT}/09_顾客端_留货成功.png`);
    stampCode = (await m.eval("document.querySelector('#stampCode').textContent") || '').trim();
    note(`  集章码：${stampCode}`);
    await m.type('#subContact', '13800000000');
    await m.click('#subBtn');
    await m.waitFor("/订阅/.test(document.querySelector('#toast').textContent)", 15000);
    await m.eval("document.querySelector('#stampBlock').scrollIntoView({ block: 'start' })");
    await sleep(700);
    await m.shot(`${OUT}/10_顾客端_集章与订阅.png`);
  });

  await step('11 顾客问店铺（AI 回答 + 答不上转告摊主）', async () => {
    for (const q of Q) {
      const n = await m.eval("document.querySelectorAll('#chat .msg.bot:not(.typing)').length");
      await m.eval(`window.SantouShop.ask(${JSON.stringify(q)})`);
      await m.waitFor(`document.querySelectorAll('#chat .msg.bot:not(.typing)').length > ${n}`, 60000);
      const a = await m.eval("[...document.querySelectorAll('#chat .msg.bot')].pop().innerText");
      note(`  问：${q}\n  答：${a.replace(/\n/g, ' ')}`);
    }
    await m.eval("document.querySelector('.ask').scrollIntoView({ block: 'start' })");
    await sleep(800);
    await m.shot(`${OUT}/11_顾客端_店铺智能体问答.png`);
  });

  await step('12 可信溯源页', async () => {
    await m.goto(`${BASE}/s/${sid}/trace`, 1200);
    await m.waitFor("document.querySelector('#tBody .trace-card')", 20000);
    await sleep(800);
    await m.shot(`${OUT}/12_可信溯源页.png`, { full: true });
    errors.push(...m.errors.map((e) => '顾客页/溯源页 ' + e));
  });

  // ---------- 商户端处理 ----------
  await step('13 商户处理留货单 + 集章确认 + 洞察', async () => {
    await p.click('.tab[data-view="mine"]');
    await p.waitFor(`document.querySelector('button[data-act="resv"][data-ra="confirm"]')`, 20000);
    await sleep(800);
    await p.eval("document.querySelector('button[data-act=\"resv\"]').scrollIntoView({ block: 'center' })");
    await sleep(400);
    await p.shot(`${OUT}/13_商户端_留货单待确认.png`);
    await p.click('button[data-act="resv"][data-ra="confirm"]');
    await p.waitFor("/留货单已更新/.test(document.querySelector('#toast').textContent)", 15000);
    await sleep(900);
    await p.eval(`(() => { const b = document.querySelector('button[data-act="stampconfirm"][data-id="${sid}"]');
      const inp = b.closest('.m-card').querySelector('.stamp-input'); inp.value = ${JSON.stringify(stampCode)};
      inp.dispatchEvent(new Event('input', { bubbles: true })); b.click(); })()`);
    await p.waitFor("/已盖章/.test(document.querySelector('#toast').textContent)", 15000);
    note('  ' + (await p.eval("document.querySelector('#toast').textContent")));
    await sleep(600);
    await p.eval('window.scrollTo(0, 0)');
    await p.shot(`${OUT}/14_商户端_已确认留货与盖章.png`);
    errors.push(...p.errors.map((e) => '开店台 ' + e));
  });

  // ---------- 企业端管理台 ----------
  const k = await browser.newPage({ width: 1440, height: 900 });
  await step('15 管理台总览', async () => {
    await k.goto(BASE + '/admin', 1500);
    await k.waitFor("document.querySelector('#shopRows tr')", 20000);
    await sleep(1200);
    await k.eval('window.scrollTo(0, 0)');
    await k.shot(`${OUT}/15_企业端_管理台总览.png`);
  });

  await step('16 管理台强制下线 + 复核上线', async () => {
    await k.click(`button[data-act="offline"][data-id="${sid}"]`);
    await k.waitFor("/强制下线/.test(document.querySelector('#toast').textContent)", 15000);
    await sleep(1000);
    await k.eval(`document.querySelector('button[data-act="approve"][data-id="${sid}"]').scrollIntoView({ block: 'center' })`);
    await sleep(400);
    await k.shot(`${OUT}/16_企业端_强制下线待复核.png`);
    await k.click(`button[data-act="approve"][data-id="${sid}"]`);
    await k.waitFor("/复核上线/.test(document.querySelector('#toast').textContent)", 15000);
    await sleep(800);
    note('  店铺已恢复上线');
    errors.push(...k.errors.map((e) => '管理台 ' + e));
  });
} finally {
  await browser.close();
}

// ---------- 远程登录（模拟非本机访问） ----------
await step('17 远程登录门槛 + 运营方登录', async () => {
  if (!adminPass) throw new Error('没有 ADMIN_PASS / ADMIN_PASS_FILE，跳过远程登录');
  const b2 = await launch({ extraArgs: ['--host-resolver-rules=MAP santou.local 127.0.0.1'] });
  try {
    const r = await b2.newPage({ width: 1440, height: 900 });
    await r.goto(REMOTE + '/', 1500);
    await r.waitFor("!document.querySelector('#loginBox').classList.contains('hidden')", 20000);
    await sleep(600);
    await r.shot(`${OUT}/17_远程访问_登录门槛.png`);
    await r.type('#lgPhone', 'admin');
    await r.type('#lgPass', adminPass);
    await r.click('#loginForm button[type="submit"]');
    await r.waitFor("document.querySelector('#loginBox').classList.contains('hidden') && !document.querySelector('#whoChip').classList.contains('hidden')", 20000);
    await sleep(1500);
    note('  远程身份：' + (await r.eval("document.querySelector('#whoChip').textContent")));
    await r.shot(`${OUT}/18_远程访问_运营方已登录.png`);
    errors.push(...r.errors.map((e) => '远程页 ' + e));
  } finally {
    await b2.close();
  }
});

note(errors.length ? '页面报错：\n' + errors.join('\n') : '页面报错：0 条');
writeFileSync(`${OUT}/走查记录_v2.txt`, log.join('\n') + '\n', 'utf8');
console.log('\n截图目录：' + OUT);
