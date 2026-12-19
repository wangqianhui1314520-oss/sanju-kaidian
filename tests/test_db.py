# -*- coding: utf-8 -*-
"""数据库层自测：建表、店铺读写、提问与浏览量、留货与集章、老数据导入、并发写。

运行：python -B -X utf8 -m unittest discover -s tests -v
"""
import json
import shutil
import sys
import tempfile
import threading
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import db  # noqa: E402
import store  # noqa: E402
import v2  # noqa: E402


class DbTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='santou_db_'))
        self.saved = (store.DATA, store.SHOPS, store.IMAGES, store.QUESTIONS, store.STATS)
        store.DATA = self.tmp
        store.SHOPS = self.tmp / 'shops'
        store.IMAGES = self.tmp / 'images'
        store.QUESTIONS = self.tmp / 'questions.jsonl'
        store.STATS = self.tmp / 'stats.json'

    def tearDown(self):
        db.close_all()
        store.DATA, store.SHOPS, store.IMAGES, store.QUESTIONS, store.STATS = self.saved
        shutil.rmtree(self.tmp, ignore_errors=True)

    def shop(self, sid='s-test01', **kw):
        return {'id': sid, 'shopName': '测试小店', 'status': 'online', 'products': [], **kw}

    # ---------- 建库建表 ----------
    def test_schema_and_file(self):
        c = store.conn()
        self.assertTrue(db.path_of(store.DATA).is_file())
        for t in ('shops', 'questions', 'views', 'markets', 'users', 'sessions',
                  'reservations', 'stamp_shops', 'stamp_cards', 'meta'):
            self.assertIn(t, db.tables(c))

    # ---------- 店铺 ----------
    def test_shop_roundtrip(self):
        store.save(self.shop())
        got = store.get('s-test01')
        self.assertEqual(got['shopName'], '测试小店')
        self.assertIn('updatedAt', got)
        got['shopName'] = '改过的名字'
        store.save(got)
        self.assertEqual(store.get('s-test01')['shopName'], '改过的名字')
        self.assertEqual([s['id'] for s in store.all_shops()], ['s-test01'])
        self.assertTrue(store.delete('s-test01'))
        self.assertIsNone(store.get('s-test01'))
        self.assertFalse(store.delete('s-test01'))

    def test_bad_id_is_rejected(self):
        self.assertIsNone(store.get('../etc/passwd'))
        self.assertIsNone(store.get('ab'))
        with self.assertRaises(KeyError):
            store.save(self.shop(sid='BAD ID'))

    def test_samples_first_and_order(self):
        store.save(self.shop('s-aaaaa1', sample=False, createdAt=200))
        store.save(self.shop('s-bbbbb2', sample=True, createdAt=100))
        self.assertEqual([s['id'] for s in store.all_shops()], ['s-bbbbb2', 's-aaaaa1'])

    def test_new_id_is_unique(self):
        ids = {store.new_id() for _ in range(20)}
        self.assertEqual(len(ids), 20)
        for sid in ids:
            self.assertRegex(sid, r'^s[a-z0-9]{6}$')

    # ---------- 提问与浏览量 ----------
    def test_questions_and_views(self):
        for i in range(3):
            store.log_question('s-test01', f'问题{i}', f'答案{i}', i < 2, 'rule')
        store.log_question('s-other1', '别家的问题', '答案', True, 'rule')
        rows = store.questions('s-test01')
        self.assertEqual([r['q'] for r in rows], ['问题0', '问题1', '问题2'])
        self.assertEqual([r['known'] for r in rows], [True, True, False])
        self.assertEqual(len(store.questions('s-test01', limit=2)), 2)
        self.assertEqual(store.questions('s-test01', limit=2)[-1]['q'], '问题2')
        self.assertEqual(len(store.questions()), 4)
        self.assertEqual(store.bump_view('s-test01'), 1)
        self.assertEqual(store.bump_view('s-test01'), 2)
        self.assertEqual(store.views('s-test01'), 2)
        self.assertEqual(store.views('s-nobody'), 0)
        self.assertEqual(store.views(), {'s-test01': 2})

    def test_concurrent_writes(self):
        def worker():
            for _ in range(25):
                store.bump_view('s-test01')
        threads = [threading.Thread(target=worker) for _ in range(8)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(store.views('s-test01'), 200)

    def test_concurrent_mixed_access(self):
        """服务是多线程的：读写混着并发时不能抛 sqlite3.InterfaceError。"""
        store.save(self.shop())
        errors = []

        def worker(i):
            try:
                for k in range(20):
                    store.get('s-test01')
                    store.all_shops()
                    store.questions('s-test01')
                    store.bump_view('s-test01')
                    store.log_question('s-test01', f'问题{i}-{k}', '答案', True, 'rule')
            except Exception as e:  # noqa: BLE001 — 收集起来一起断言
                errors.append(repr(e))

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(8)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(errors, [])
        self.assertEqual(store.views('s-test01'), 160)
        self.assertEqual(len(store.questions('s-test01', limit=1000)), 160)

    # ---------- 留货与集章 ----------
    def test_reservations(self):
        rows = [{'id': 'r-1', 'product': '糖画', 'qty': 2, 'status': 'pending', 'createdAt': 'x'},
                {'id': 'r-2', 'product': '糖画', 'qty': 1, 'status': 'pending', 'createdAt': 'y'}]
        v2._save_reservations('s-test01', rows)
        self.assertEqual([r['id'] for r in v2.reservations('s-test01')], ['r-1', 'r-2'])
        self.assertEqual(v2.reservations('s-other1'), [])
        rows[0]['status'] = 'confirmed'
        v2._save_reservations('s-test01', rows)
        self.assertEqual(v2.reservations('s-test01')[0]['status'], 'confirmed')

    def test_stamps(self):
        card = v2.stamp_card('s-test01', '123456')
        self.assertEqual((card['count'], card['reward']), (0, v2.STAMP_REWARD))
        for _ in range(v2.STAMP_REWARD + 2):
            last = v2.stamp_confirm('s-test01', '123456')
        self.assertEqual(last['count'], v2.STAMP_REWARD)  # 封顶
        self.assertIsNone(v2.stamp_confirm('s-test01', '999999'))  # 没开过的卡不能盖
        self.assertIsNone(v2.stamp_card('s-test01', 'abc'))  # 没有数字就不建卡

    # ---------- 老数据导入 ----------
    def test_legacy_import_is_idempotent(self):
        (store.SHOPS).mkdir(parents=True, exist_ok=True)
        (store.SHOPS / 's-legacy1.json').write_text(
            json.dumps(self.shop('s-legacy1'), ensure_ascii=False), encoding='utf-8')
        store.QUESTIONS.write_text(
            json.dumps({'shop': 's-legacy1', 'q': '老问题', 'a': '老答案', 'known': True,
                        'source': 'rule', 'at': 1}, ensure_ascii=False) + '\n', encoding='utf-8')
        store.STATS.write_text(json.dumps({'s-legacy1': 7}), encoding='utf-8')
        n = store.import_legacy()
        self.assertEqual(n, 3)
        self.assertEqual(store.import_legacy(), 0)  # 第二次不再导
        self.assertEqual(store.get('s-legacy1')['shopName'], '测试小店')
        self.assertEqual(store.questions('s-legacy1')[0]['q'], '老问题')
        self.assertEqual(store.views('s-legacy1'), 7)

    def test_v2_legacy_import(self):
        (store.DATA / 'users.json').write_text(json.dumps({'users': [
            {'id': 'u-old1', 'name': '老摊主', 'phone': '13900000009', 'role': 'owner',
             'marketId': 'lihuangpi-opc', 'salt': 's', 'pass': 'p', 'createdAt': 'x'}]},
            ensure_ascii=False), encoding='utf-8')
        (store.DATA / 'reservations.json').write_text(json.dumps({'s-legacy1': [
            {'id': 'r-old1', 'product': '糖画', 'qty': 1, 'status': 'pending', 'createdAt': 'x'}]},
            ensure_ascii=False), encoding='utf-8')
        n = v2.import_legacy()
        self.assertEqual(n, 2)
        self.assertEqual(v2.import_legacy(), 0)
        self.assertEqual(v2.find_user('13900000009')['name'], '老摊主')
        self.assertEqual([r['id'] for r in v2.reservations('s-legacy1')], ['r-old1'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
