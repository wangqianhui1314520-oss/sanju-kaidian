"""店铺智能体准确率：5 家样例店铺 × 两套问题（开发用 51 题 + 留出 25 题），AI 路径和规则路径各跑一遍。

用的是样例店铺上线后的真实资料（samples/shops）。结果写入 交付资料/智能体准确率.txt。
运行：python -B -X utf8 scripts/accuracy.py
"""
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'scripts'))

import agent  # noqa: E402
import ai  # noqa: E402
import store  # noqa: E402
from evalcore import judge  # noqa: E402
from textutil import numbers  # noqa: E402


def load():
    shops = {p.stem: json.loads(p.read_text(encoding='utf-8')) for p in (ROOT / 'samples' / 'shops').glob('*.json')}
    tuning = json.loads((ROOT / 'samples' / 'sentences.json').read_text(encoding='utf-8'))
    holdout = json.loads((ROOT / 'samples' / 'holdout.json').read_text(encoding='utf-8'))
    sets = {'开发用问题（51 题，调规则时用过）': [(s['id'], q) for s in tuning['shops'] for q in s['questions']],
            '留出问题（25 题，开发时没用过）': [(sid, q) for sid, qs in holdout['shops'].items() for q in qs]}
    return shops, sets


def run(shops, jobs, use_ai):
    def one(job):
        sid, item = job
        res = agent.answer(shops[sid], item['q'], use_ai=use_ai)
        ok, why = judge(item, res, numbers(agent.facts(shops[sid])))
        return sid, item, res, ok, why
    with ThreadPoolExecutor(3 if use_ai else 1) as ex:
        return list(ex.map(one, jobs))


def main():
    shops, sets = load()
    names = {sid: s['shopName'] for sid, s in shops.items()}
    lines = ['三句开店 · 店铺智能体准确率', f"测试时间：{store.now_bj():%Y-%m-%d %H:%M}（北京时间）",
             '判定：价格、时间等关键事实要出现在回答里；资料里没有的问题，必须说“摊主没提到”，且不能编出资料外的数字。',
             f"云端模型：{', '.join(ai.chat_models()) if ai.configured() else '未配置'}；AI 回答若含资料外数字或夸大说法，自动改用规则回答（计入 AI 路径结果）。", '']
    summary = []
    for label, jobs in sets.items():
        for use_ai in ([True, False] if ai.configured() else [False]):
            t = time.time()
            rows = run(shops, jobs, use_ai)
            ok = sum(r[3] for r in rows)
            src = {}
            for r in rows:
                src[r[2]['source']] = src.get(r[2]['source'], 0) + 1
            path = 'AI 路径' if use_ai else '规则路径（AI 不可用时）'
            head = f"【{label} · {path}】答对 {ok}/{len(rows)}（{ok / len(rows):.0%}），回答来源 {src}，用时 {time.time() - t:.0f} 秒"
            summary.append(head)
            lines.append(head)
            for sid, item, res, good, why in rows:
                mark = '✓' if good else '✗'
                tag = res['source'] + (f"·{res['model']}" if res.get('model') else '') + ('·核对后改用规则' if res.get('checked') else '')
                lines.append(f"  {mark} [{names[sid]}] {item['q']} → {res['answer']}（{tag}）{'  ← ' + why if why else ''}")
            lines.append('')
            print(head)
    out = ROOT / '交付资料' / '智能体准确率.txt'
    out.write_text('\n'.join(['汇总'] + ['  ' + s for s in summary] + [''] + lines) + '\n', encoding='utf-8')
    print('已写入', out)


if __name__ == '__main__':
    main()
