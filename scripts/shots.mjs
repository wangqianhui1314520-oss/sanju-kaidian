// 自动走一遍真实流程并截图：摊主开店（AI 整理 + AI 配图 + 上线）→ 顾客手机看店、问店铺 → 市集总览 → 我的小店。
// 用法：先启动服务（建议 --lan），再运行 node scripts/shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:8830';
const OUT = '交付资料/截图';
const SAMPLES = '交付资料/样例店铺';
mkdirSync(OUT, { recursive: true });
const log = [], errors = [];
const note = (s) => { log.push(s); console.log(s); };

const browser = await launch();
try {
  // ---------- 摊主：说三句话 → 生成 → 配图 → 上线 ----------
  const p = await browser.newPage({ width: 1440, height: 900 });
  await p.goto(BASE + '/');
  await p.waitFor("document.querySelector('#sampleChips button.new')");
  await p.click('#sampleChips button.new');
  const t0 = Date.now();
  await p.eval('window.scrollTo(0, 0)');
  await sleep(1800);
  await p.shot(`${OUT}/01_摊主说三句话_开店计时.png`);

  await p.click('#btnGen');
  await p.waitFor("!document.querySelector('#stepCheck').classList.contains('hidden')", 90000);
  const tDraft = (Date.now() - t0) / 1000;
  await p.waitFor("document.querySelector('#preview').contentDocument && document.querySelector('#preview').contentDocument.querySelector('#cards .card')", 20000);
  await p.eval('window.scrollTo(0, 0)');
  await sleep(1500);
  const src = await p.eval("document.querySelector('#srcTag').textContent");
  await p.shot(`${OUT}/02_AI生成店铺_原话核对与红线自检.png`);
  note(`生成草稿：${tDraft.toFixed(1)} 秒（${src}）`);

  await p.click('#btnArt');
  await p.waitFor("/画好了|没有配置|失败|不可用/.test(document.querySelector('#artStatus').textContent)", 180000);
  const tArt = (Date.now() - t0) / 1000;
  note('AI 配图：' + (await p.eval("document.querySelector('#artStatus').textContent")));
  await p.click('#confirm');
  await p.waitFor("!document.querySelector('#btnPublish').disabled");
  await p.click('#btnPublish');
  await p.waitFor("!document.querySelector('#stepDone').classList.contains('hidden')", 30000);
  const tPub = (Date.now() - t0) / 1000;
  await p.waitFor("document.querySelector('#preview').contentDocument.querySelector('#cards img')", 20000).catch(() => {});
  await p.eval('window.scrollTo(0, 0)');
  await sleep(2000);
  await p.shot(`${OUT}/03_店铺上线_开店用时与扫码分享.png`);
  note(`上线：${await p.eval("document.querySelector('#doneTime').textContent")}（脚本计时 ${tPub.toFixed(0)} 秒，其中配图完成于 ${tArt.toFixed(0)} 秒）`);
  const newUrl = await p.eval("document.querySelector('#doneUrl').value");
  note('新店铺链接：' + newUrl);
  errors.push(...p.errors.map((e) => '开店台 ' + e));

  // ---------- 顾客手机：样例店铺页 + 问店铺 ----------
  const m = await browser.newPage({ width: 390, height: 844, mobile: true, scale: 2 });
  await m.goto(BASE + '/s/laozhou-tanghua', 1200);
  await m.waitFor("document.querySelector('#cards .card img')");
  await sleep(1500);
  await m.shot(`${OUT}/04_顾客手机_店铺页与商品卡.png`);
  for (const q of ['生肖糖画多少钱一个？', '下雨天出摊吗？', '糖画能保存多久？']) {
    const n = await m.eval("document.querySelectorAll('#chat .msg.bot:not(.typing)').length");
    await m.eval(`window.SantouShop.ask(${JSON.stringify(q)})`);
    await m.waitFor(`document.querySelectorAll('#chat .msg.bot:not(.typing)').length > ${n}`, 45000);
    const a = await m.eval("[...document.querySelectorAll('#chat .msg.bot')].pop().innerText");
    note(`问：${q}\n答：${a.replace(/\n/g, ' ')}`);
  }
  await m.eval("window.scrollTo(0, document.querySelector('.ask').getBoundingClientRect().top + window.scrollY - 12)");
  await sleep(800);
  await m.shot(`${OUT}/05_店铺智能体_按摊主原话回答.png`);
  errors.push(...m.errors.map((e) => '店铺页 ' + e));

  // ---------- 刚开的新店（手机） ----------
  const n2 = await browser.newPage({ width: 390, height: 844, mobile: true, scale: 2 });
  await n2.goto(newUrl.replace(/^https?:\/\/[^/]+/, BASE), 1200);
  await n2.waitFor("document.querySelector('#cards .card')");
  await sleep(1200);
  await n2.shot(`${OUT}/06_新开的店_陈阿婆米酒_手机.png`, { full: true });
  errors.push(...n2.errors.map((e) => '新店页 ' + e));

  // ---------- 市集总览 ----------
  const k = await browser.newPage({ width: 1440, height: 900 });
  await k.goto(BASE + '/market', 1500);
  await k.waitFor("document.querySelector('.stall img')");
  await sleep(1200);
  await k.shot(`${OUT}/07_市集总览.png`);
  errors.push(...k.errors.map((e) => '市集页 ' + e));

  // ---------- 我的小店：没答上的问题可补充 ----------
  await p.goto(BASE + '/?v=mine#mine', 1500);
  await p.waitFor("document.querySelector('.m-card')");
  await sleep(1500);
  await p.shot(`${OUT}/08_我的小店_顾客没问到的可补充.png`);

  // ---------- 5 家样例：手机整页 + 摊位码海报 ----------
  const ids = await m.eval("fetch('/api/market').then(r => r.json()).then(d => d.shops.filter(s => s.sample).map(s => [s.id, s.shopName]))");
  const sp = await browser.newPage({ width: 390, height: 844, mobile: true, scale: 2 });
  for (const [id, name] of ids) {
    mkdirSync(`${SAMPLES}/${name}`, { recursive: true });
    await sp.goto(`${BASE}/s/${id}`, 1200);
    await sp.waitFor("document.querySelector('#cards .card')");
    await sleep(1200);
    await sp.shot(`${SAMPLES}/${name}/店铺页_手机整页.png`, { full: true });
    const dataUrl = await sp.eval(`fetch('/api/shop/${id}').then(r => r.json()).then(s => Santou.poster(s, s.shareUrl))
      .then(b => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }))`);
    writeFileSync(`${SAMPLES}/${name}/摊位码海报.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));
    note(`样例 ${name}：已截店铺页和摊位码海报`);
  }
  const poster = await sp.eval(`fetch('/api/shop/laozhou-tanghua').then(r => r.json()).then(s => Santou.poster(s, s.shareUrl))
    .then(b => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }))`);
  writeFileSync(`${OUT}/09_摊位码海报_可打印.png`, Buffer.from(poster.split(',')[1], 'base64'));
  errors.push(...sp.errors.map((e) => '样例页 ' + e));
} finally {
  await browser.close();
}
note(errors.length ? '页面报错：\n' + errors.join('\n') : '页面报错：0 条');
writeFileSync(`${OUT}/走查记录.txt`, log.join('\n') + '\n', 'utf8');
