# -*- coding: utf-8 -*-
"""把库里的数据导出成 JSON 备份（老版本的目录结构），方便肉眼检查或回退。

运行：python -B -X utf8 scripts/export_json.py [输出目录]
默认输出到 data/backup-<时间戳>/，不会动现有的老文件。
"""
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import db  # noqa: E402
import store  # noqa: E402


def main(argv):
    out = Path(argv[1]) if len(argv) > 1 else store.DATA / f'backup-{time.strftime("%Y%m%d-%H%M%S")}'
    out.mkdir(parents=True, exist_ok=True)
    (out / 'shops').mkdir(exist_ok=True)
    c = db.connect(store.DATA)
    n = 0
    for row in c.execute('SELECT id, doc FROM shops').fetchall():
        (out / 'shops' / f'{row["id"]}.json').write_text(row['doc'], encoding='utf-8')
        n += 1
    with (out / 'questions.jsonl').open('w', encoding='utf-8') as f:
        for r in c.execute('SELECT shop, q, a, known, source, at FROM questions ORDER BY id').fetchall():
            f.write(json.dumps({'shop': r['shop'], 'q': r['q'], 'a': r['a'], 'known': bool(r['known']),
                                'source': r['source'], 'at': r['at']}, ensure_ascii=False) + '\n')
            n += 1
    (out / 'stats.json').write_text(json.dumps(store.views(), ensure_ascii=False), encoding='utf-8')
    (out / 'markets.json').write_text(json.dumps(
        {'markets': [json.loads(r['doc']) for r in c.execute('SELECT doc FROM markets ORDER BY rowid')]},
        ensure_ascii=False), encoding='utf-8')
    (out / 'users.json').write_text(json.dumps(
        {'users': [json.loads(r['doc']) for r in c.execute('SELECT doc FROM users ORDER BY rowid')]},
        ensure_ascii=False), encoding='utf-8')
    (out / 'sessions.json').write_text(json.dumps(
        {r['token']: {'userId': r['user_id'], 'role': r['role'], 'name': r['name'], 'exp': r['exp']}
         for r in c.execute('SELECT token, user_id, role, name, exp FROM sessions')},
        ensure_ascii=False), encoding='utf-8')
    resv = {}
    for r in c.execute('SELECT shop, doc FROM reservations ORDER BY rowid').fetchall():
        resv.setdefault(r['shop'], []).append(json.loads(r['doc']))
    (out / 'reservations.json').write_text(json.dumps(resv, ensure_ascii=False), encoding='utf-8')
    stamps = {}
    for r in c.execute('SELECT shop, reward FROM stamp_shops').fetchall():
        stamps[r['shop']] = {'reward': r['reward'], 'cards': {}}
    for r in c.execute('SELECT shop, code, count, updated_at FROM stamp_cards').fetchall():
        stamps.setdefault(r['shop'], {'reward': 6, 'cards': {}})['cards'][r['code']] = {
            'count': r['count'], 'updatedAt': r['updated_at'] or ''}
    (out / 'stamps.json').write_text(json.dumps(stamps, ensure_ascii=False), encoding='utf-8')
    print(f'已导出 {n} 条记录 → {out}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
