# -*- coding: utf-8 -*-
"""v2 测试：三端账号/多市集隔离、自定义与红线、留货/集章/日历/溯源/洞察、管理台。"""
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import ai  # noqa: E402
import store  # noqa: E402
import v2  # noqa: E402
from server import Handler  # noqa: E402


class V2Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from pathlib import Path
        cls.tmp = tempfile.mkdtemp(prefix='santou_v2_')
        root = Path(cls.tmp)
        store.DATA = root
        store.SHOPS = root / 'shops'
        store.IMAGES = root / 'images'
        store.QUESTIONS = root / 'questions.jsonl'
        store.STATS = root / 'stats.json'
        store.SAMPLES = root / 'samples.json'
        ai.disabled = True
        v2.ensure_admin()
        cls.httpd = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown(); cls.httpd.server_close(); cls.thread.join(timeout=3)
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def req(self, method, path, body=None, headers=None):
        data = json.dumps(body, ensure_ascii=False).encode('utf-8') if body is not None else None
        h = {'Content-Type': 'application/json'}
        if body is not None:
            h['X-Santou'] = '1'
        h.update(headers or {})
        r = urllib.request.Request('http://127.0.0.1:%d%s' % (self.port, path), data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(r, timeout=15) as resp:
                raw = resp.read()
                try:
                    return resp.status, json.loads(raw)
                except Exception:
                    return resp.status, raw
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw)
            except Exception:
                return e.code, raw

    def post(self, p, b=None, headers=None): return self.req('POST', p, b if b is not None else {}, headers)
    def get(self, p, headers=None): return self.req('GET', p, None, headers)
    def cookie(self, token): return {'Cookie': 'santou_sess=' + token}
    def login_token(self, phone, pw):
        tok, _u = v2.login(phone, pw)
        return tok

    def new_shop(self, cookie=None):
        body = {'sentences': ['我是测试摊主老测，在市集卖糖画。', '糖画15元一个。', '周六下午2点到6点出摊，微信支付宝都可以。'], 'useAI': False}
        h = self.cookie(cookie) if cookie else None
        st, d = self.post('/api/draft', body, headers=h)
        self.assertEqual(st, 200, d)
        sid = d['id']
        st, p = self.post('/api/shop/%s/publish' % sid, {'confirm': True})
        self.assertEqual(st, 200, p)
        return sid

    # ---------- 账号 / 权限 ----------
    def test_admin_login(self):
        pw = (store.DATA / '.admin_pass').read_text(encoding='utf-8').strip()
        st, d = self.post('/api/auth/login', {'phone': 'admin', 'password': pw})
        self.assertEqual(st, 200, d)
        self.assertEqual(d['role'], 'admin')

    def test_owner_invite_and_scope(self):
        st, mk = self.post('/api/admin/markets', {'name': '测试市集', 'place': '某路'})
        self.assertEqual(st, 200, mk)
        mid = mk['id']
        st, own = self.post('/api/admin/owners', {'name': '摊主甲', 'phone': '13900000001', 'marketId': mid})
        self.assertEqual(st, 200, own)
        self.assertIn('password', own)
        # 登录摊主
        st, lg = self.post('/api/auth/login', {'phone': '13900000001', 'password': own['password']})
        self.assertEqual(st, 200, lg)
        self.assertEqual(lg['role'], 'owner')
        # 权限函数：摊主甲只能管自己的店，运营方可管全部
        a = {'role': 'owner', 'userId': own['id'], 'name': '摊主甲'}
        self.assertFalse(v2.can_manage(a, {'ownerId': 'someone-else'}))
        self.assertTrue(v2.can_manage(a, {'ownerId': own['id']}))
        self.assertTrue(v2.can_manage({'role': 'admin', 'userId': 'admin'}, {}))
        # 远程摊主甲开店：绑定本人与本市集；摊主乙越权改店被拦
        tokA = self.login_token('13900000001', own['password'])
        sid = self.new_shop(cookie=tokA)
        shop = store.get(sid)
        self.assertEqual(shop['ownerId'], own['id'])
        self.assertEqual(shop['marketId'], mid)
        st, ownB = self.post('/api/admin/owners', {'name': '摊主乙', 'phone': '13900000002', 'marketId': mid})
        tokB = self.login_token('13900000002', ownB['password'])
        st, d = self.post('/api/shop/%s/layout' % sid, {'layout': [{'type': 'hero'}]}, headers=self.cookie(tokB))
        self.assertEqual(st, 403, d)

    def test_market_isolation(self):
        st, m1 = self.post('/api/admin/markets', {'name': '市集A'})
        st, m2 = self.post('/api/admin/markets', {'name': '市集B'})
        self.assertNotEqual(m1['id'], m2['id'])
        st, own = self.post('/api/admin/owners', {'name': 'A摊主', 'phone': '13911110001', 'marketId': m1['id']})
        tok = self.login_token('13911110001', own['password'])
        sid = self.new_shop(cookie=tok)
        self.assertEqual(store.get(sid)['marketId'], m1['id'])
        self.assertEqual(v2.market(m1['id'])['name'], '市集A')
        st, ov = self.get('/api/admin/overview')
        self.assertEqual(st, 200)
        self.assertGreaterEqual(len(ov['markets']), 3)  # default + A + B

    # ---------- 自定义 + 红线 ----------
    def test_layout_and_redline(self):
        sid = self.new_shop()
        st, d = self.post('/api/shop/%s/layout' % sid, {'layout': [{'type': 'products'}, {'type': 'text', 'text': '欢迎来坐坐'}]})
        self.assertEqual(st, 200, d)
        # 红线文本块被静默丢弃
        st, d = self.post('/api/shop/%s/layout' % sid, {'layout': [{'type': 'text', 'text': '全城最低价'}]})
        self.assertEqual(st, 200, d)
        self.assertNotIn('最低价', json.dumps(d['layout'], ensure_ascii=False))

    def test_theme_override_validation(self):
        sid = self.new_shop()
        st, d = self.post('/api/shop/%s/layout' % sid, {'layout': [{'type': 'hero'}], 'themeOverride': {'palette': 'teal', 'font': 'hand'}})
        self.assertEqual(st, 200, d)
        st, d = self.post('/api/shop/%s/layout' % sid, {'layout': [{'type': 'hero'}], 'themeOverride': {'palette': 'neon'}})
        self.assertEqual(st, 200, d)
        self.assertNotEqual(d['themeOverride'].get('palette'), 'neon')

    def test_knowledge_and_agent(self):
        sid = self.new_shop()
        st, d = self.post('/api/shop/%s/knowledge' % sid, {'knowledge': [{'q': '能带狗吗', 'a': '市集允许牵绳的狗进入。'}]})
        self.assertEqual(st, 200, d)
        st, a = self.post('/api/shop/%s/ask' % sid, {'q': '能带狗吗'})
        self.assertEqual(st, 200, a)
        self.assertIn('牵绳', a['answer'])
        # 红线知识被静默丢弃
        st, d = self.post('/api/shop/%s/knowledge' % sid, {'knowledge': [{'q': '效果', 'a': '包治百病'}]})
        self.assertEqual(st, 200, d)
        self.assertNotIn('包治百病', json.dumps(d['knowledge'], ensure_ascii=False))

    # ---------- 经营闭环 ----------
    def test_reserve_flow(self):
        sid = self.new_shop()
        st, r = self.post('/api/shop/%s/reserve' % sid, {'product': '糖画', 'qty': 2, 'pickup': '周六下午', 'contact': '13800000000'})
        self.assertEqual(st, 200, r)
        rid = r['id']
        st, d = self.post('/api/shop/%s/reservemanage' % sid, {'rid': rid, 'action': 'confirm'})
        self.assertEqual(st, 200, d)
        st, lst = self.get('/api/shop/%s/reservations' % sid)
        self.assertEqual(st, 200)
        self.assertEqual(lst['reservations'][0]['status'], 'confirmed')

    def test_stamp_reward(self):
        sid = self.new_shop()
        code = '123456'
        st, card = self.post('/api/shop/%s/stamp' % sid, {'code': code})
        self.assertEqual(st, 200, card)
        self.assertEqual(card['count'], 0)
        last = None
        for _ in range(v2.STAMP_REWARD):
            st, last = self.post('/api/shop/%s/stampconfirm' % sid, {'code': code})
            self.assertEqual(st, 200, last)
        self.assertEqual(last['count'], v2.STAMP_REWARD)
        st, extra = self.post('/api/shop/%s/stampconfirm' % sid, {'code': code})
        self.assertEqual(extra['count'], v2.STAMP_REWARD)  # 封顶不再增加

    def test_subscribe_calendar_trace(self):
        sid = self.new_shop()
        st, d = self.post('/api/shop/%s/subscribe' % sid, {'contact': '13800000000'})
        self.assertEqual(st, 200, d)
        st, raw = self.get('/s/%s/calendar.ics' % sid)
        self.assertEqual(st, 200)
        self.assertIn(b'BEGIN:VCALENDAR', raw)
        st, t = self.get('/api/shop/%s/trace' % sid)
        self.assertEqual(st, 200, t)
        self.assertEqual(len(t['sentences']), 3)
        self.assertIn('verified', t)

    def test_market_module_gating(self):
        st, mk = self.post('/api/admin/markets', {'name': '无留货市集'})
        self.post('/api/admin/market/%s' % mk['id'], {'modules': {'booking': False, 'stamp': True}})
        st, own = self.post('/api/admin/owners', {'name': 'G摊主', 'phone': '13911110002', 'marketId': mk['id']})
        tok = self.login_token('13911110002', own['password'])
        sid = self.new_shop(cookie=tok)
        st, d = self.post('/api/shop/%s/reserve' % sid, {'product': '糖画', 'contact': '13800000000'})
        self.assertEqual(st, 403, d)

    def test_admin_approve_offline(self):
        sid = self.new_shop()
        st, d = self.post('/api/admin/shop/%s/offline' % sid, {})
        self.assertEqual(st, 200, d)
        self.assertEqual(store.get(sid)['status'], 'offline')
        st, d = self.post('/api/admin/shop/%s/approve' % sid, {})
        self.assertEqual(st, 200, d)
        self.assertEqual(store.get(sid)['status'], 'online')

    def test_insight(self):
        sid = self.new_shop()
        for q in ('可以送货上门吗', '能快递邮寄吗'):
            self.post('/api/shop/%s/ask' % sid, {'q': q})
        st, d = self.get('/api/shop/%s?preview=1' % sid)
        self.assertEqual(st, 200)
        labels = [c['label'] for c in d.get('insight', [])]
        self.assertIn('配送邮寄', labels)


if __name__ == '__main__':
    unittest.main(verbosity=2)