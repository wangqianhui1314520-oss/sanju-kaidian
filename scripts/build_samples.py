"""用真实流程生成 5 家虚构样例店铺：AI 整理三句话 → 原话核对与红线自检 → AI 配图 → 上线。

结果写进 samples/（首次启动时放进 data/），生成过程记录到 交付资料/样例店铺/生成记录.txt。
运行：python -B -X utf8 scripts/build_samples.py
"""
import json
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import ai  # noqa: E402
import extract  # noqa: E402
import server  # noqa: E402
import store  # noqa: E402


def main():
    if not ai.configured():
        raise SystemExit('需要先配置云端模型（配置AI.cmd），样例要用真实 AI 流程生成。')
    data = json.loads((ROOT / 'samples' / 'sentences.json').read_text(encoding='utf-8'))
    out_shops, out_imgs = ROOT / 'samples' / 'shops', ROOT / 'samples' / 'images'
    for d in (out_shops, out_imgs):
        if d.exists():
            shutil.rmtree(d)
        d.mkdir(parents=True)
    log = ['三句开店 · 5 家虚构样例店铺生成记录', f"生成时间：{store.now_bj():%Y-%m-%d %H:%M}（北京时间）",
           '流程：摊主三句话 → 云端 AI 整理 → 用原话逐项核对与红线自检 → 云端 AI 配图 → 上线。摊主和店铺均为虚构。', '']
    for s in data['shops']:
        old = store.get(s['id'])
        if old:
            store.delete(s['id'])
        t0 = time.time()
        draft, issues, meta = extract.build(s['sentences'], use_ai=True)
        now = int(time.time() * 1000)
        shop = {**draft, 'id': s['id'], 'status': 'draft', 'sample': True, 'createdAt': now, 'startedAt': None,
                'sentences': s['sentences'], 'source': meta, 'issues': issues, 'banner': None, 'bannerAI': False,
                'timing': None, 'publishedAt': None}
        store.save(shop)
        t1 = time.time()
        shop, art = server.make_art(shop, list(range(len(shop['products']))), True)
        blocks = extract.review(shop)
        shop['status'], shop['publishedAt'] = 'online', int(time.time() * 1000)
        store.save(shop)
        (out_shops / f"{s['id']}.json").write_text(json.dumps(shop, ensure_ascii=False, indent=1), encoding='utf-8')
        for name in store.image_names(shop):
            shutil.copyfile(store.IMAGES / name, out_imgs / name)
        log += [f"【{shop['shopName']}】摊主 {shop['owner']} · {shop['category']}",
                '  原话：' + ' / '.join(s['sentences']),
                f"  整理：{'AI ' + meta['model'] if meta['source'] == 'ai' else '规则'}，{meta['ms'] / 1000:.1f} 秒；"
                f"商品 {len(shop['products'])} 件；自动处理 {len([i for i in issues if i['level'] == 'fixed'])} 处；上线前拦截 {len(blocks)} 处",
                f"  配图：{art['generated']} 张（{art['model'] or '—'}），{art['ms'] / 1000:.0f} 秒；失败 {len(art['failed'])} 张",
                f"  全流程（不含摊主说话和核对的时间）：{time.time() - t0:.0f} 秒", '']
        for i in issues:
            log.append(f"  · [{i['level']}] {i['text']}")
        print(f"{shop['shopName']}: {meta['source']} {meta['ms']}ms, art {art['generated']} in {art['ms']}ms, total {time.time() - t0:.0f}s")
    dst = ROOT / '交付资料' / '样例店铺'
    dst.mkdir(parents=True, exist_ok=True)
    (dst / '生成记录.txt').write_text('\n'.join(log) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
