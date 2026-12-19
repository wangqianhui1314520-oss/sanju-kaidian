# -*- coding: utf-8 -*-
"""把老版本的 JSON 数据导进 SQLite，并打印库里有什么。

运行：python -B -X utf8 scripts/migrate_sqlite.py
幂等：导过的目录不会重复导入。库文件在 data/santou.db，图片仍在 data/images/。
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import db  # noqa: E402
import store  # noqa: E402
import v2  # noqa: E402

COUNTS = (('店铺', 'SELECT COUNT(*) n FROM shops'), ('提问', 'SELECT COUNT(*) n FROM questions'),
          ('浏览量', 'SELECT COUNT(*) n FROM views'), ('市集', 'SELECT COUNT(*) n FROM markets'),
          ('账号', 'SELECT COUNT(*) n FROM users'), ('会话', 'SELECT COUNT(*) n FROM sessions'),
          ('留货单', 'SELECT COUNT(*) n FROM reservations'), ('集章卡', 'SELECT COUNT(*) n FROM stamp_cards'))


def main():
    c = db.connect(store.DATA)
    done = db.marked(c, 'legacy_store') and db.marked(c, 'legacy_v2')
    n1 = store.import_legacy()
    n2 = v2.import_legacy()
    print(f'数据目录：{store.DATA}')
    print(f'库文件：  {db.path_of(store.DATA)}')
    print(f'导入：店铺/提问/浏览 {n1} 条，v2 市集/账号/会话/留货/集章 {n2} 条'
          + ('（之前已导过，本次跳过）' if done else ''))
    print('表：' + '、'.join(db.tables(c)))
    for name, sql in COUNTS:
        print(f'  {name}：{c.execute(sql).fetchone()["n"]}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
