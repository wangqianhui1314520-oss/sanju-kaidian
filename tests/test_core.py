"""三句开店自测：python -B -X utf8 -m unittest discover -s tests -v

不调用云端模型（AI 路径另见 scripts/accuracy.py），全部用规则和本机服务完成。
"""
import json
import shutil
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'scripts'))

import agent  # noqa: E402
import ai  # noqa: E402
import extract  # noqa: E402
import redline  # noqa: E402
import store  # noqa: E402
import textutil  # noqa: E402
from evalcore import judge  # noqa: E402

SENT = json.loads((ROOT / 'samples' / 'sentences.json').read_text(encoding='utf-8'))
BLANK = {'priceNote': '', 'deal': '', 'desc': '', 'quote': '', 'unit': '个'}


def sample(sid):
    return next(x for x in SENT['shops'] if x['id'] == sid)


class TextUtilTest(unittest.TestCase):
    def test_chinese_numbers(self):
        cases = {'十五元': '15元', '二十年': '20年', '两点': '2点', '一百二十': '120', '一百二': '120',
                 '两千五': '2500', '百合': '百合', '千层': '千层', '周一到周五': '周1到周5'}
        for a, b in cases.items():
            self.assertEqual(textutil.to_digits(a), b, a)

    def test_soft_keeps_chinese_punctuation(self):
        self.assertEqual(textutil.soft('糖画１５元，好'), '糖画15元，好')

    def test_parse_model_json(self):
        self.assertEqual(ai.parse_json('```json\n{"a": 1}\n```'), {'a': 1})
        self.assertEqual(ai.parse_json('好的：{"a": 2} 以上'), {'a': 2})


class RedlineTest(unittest.TestCase):
    def test_absolute_words_blocked(self):
        for t in ['全网最低价', '黎黄陂路最好吃的糖画', '100%纯手工', '喝了能治疗失眠', '必买爆款', '销量冠军']:
            self.assertTrue(redline.check(t, absolute_only=True), t)

    def test_everyday_words_not_blocked(self):
        for t in ['最近周末都在', '第一次来可以先看看', '最后一盘了', '最少提前三天订']:
            self.assertFalse(redline.check(t, absolute_only=True), t)

    def test_claims_need_owner_words(self):
        hits = [h['word'] for h in redline.check('祖传手工糖画', '糖画15元一个')]
        self.assertIn('祖传', hits)
        self.assertIn('手工', hits)
        self.assertFalse(redline.check('都是手工绣的', '都是手工绣的'))

    def test_numbers_must_be_said(self):
        hits = redline.check('糖画15元，已经卖了30年', '糖画15元一个，做了二十年')
        self.assertEqual([h['word'] for h in hits], ['30'])

    def test_sanitize_drops_only_bad_clause(self):
        text, hits = redline.sanitize('现场画大概三分钟，全网最低价', '现场画大概三分钟')
        self.assertEqual(text, '现场画大概三分钟。')
        self.assertTrue(hits)


class RuleExtractTest(unittest.TestCase):
    def build(self, sid):
        return extract.build(sample(sid)['sentences'], use_ai=False)[0]

    def test_tanghua(self):
        d = self.build('laozhou-tanghua')
        self.assertEqual((d['owner'], d['shopName']), ('老周', '老周糖画'))
        self.assertEqual([(p['name'], p['price'], p['unit']) for p in d['products']],
                         [('糖画', 15, '个'), ('生肖糖画', 20, '个'), ('龙须酥', 10, '盒')])
        self.assertEqual(d['hours'], [{'days': [5, 6, 7], 'start': '14:00', 'end': '21:00'}])
        self.assertEqual(d['payment'], ['微信', '支付宝'])
        self.assertIn('下雨天不出摊', d['notes'])

    def test_rest_day_and_discount(self):
        d = self.build('zhuanjiao-coffee')
        self.assertEqual(d['shopName'], '转角手冲')
        self.assertEqual(d['hours'], [{'days': [2, 3, 4, 5, 6, 7], 'start': '10:00', 'end': '18:00'}])
        self.assertNotIn('自带杯子减', [p['name'] for p in d['products']])
        self.assertIn('自带杯子减2元', d['notes'])

    def test_bundle_price_from_price_and_set(self):
        d = self.build('afang-duorou')
        p = d['products'][0]
        self.assertEqual((p['name'], p['price'], p['deal']), ('小盆多肉', 12, '三盆30元'))
        self.assertEqual(d['products'][1]['priceNote'], '起')
        d = self.build('laojie-postcard')
        self.assertIn(('明信片套装', 60, '套'), [(p['name'], p['price'], p['unit']) for p in d['products']])
        self.assertEqual(len(d['hours']), 2)
        self.assertEqual(d['payment'], ['微信'])

    def test_size_variant(self):
        d = extract.build(SENT['demo']['sentences'], use_ai=False)[0]
        self.assertIn('米酒（一斤装）', [p['name'] for p in d['products']])
        self.assertEqual(d['hours'][0]['days'], [1, 2, 4, 5, 6, 7])


class VerifyTest(unittest.TestCase):
    SRC = ['我是老周，在黎黄陂路市集摆糖画摊。', '糖画15元一个，龙须酥10元一盒。', '周末下午两点到晚上九点出摊，微信都可以。']

    def draft(self, **kw):
        d = extract.rule_extract(self.SRC)
        d.update(kw)
        return d

    def test_invented_product_removed(self):
        d = self.draft(products=[{**BLANK, 'name': '糖画', 'price': 15}, {**BLANK, 'name': '棉花糖', 'price': 8}])
        d, issues = extract.verify(d, self.SRC)
        self.assertEqual([p['name'] for p in d['products']], ['糖画'])
        self.assertTrue(any('棉花糖' in i['text'] for i in issues))

    def test_invented_price_cleared(self):
        d, issues = extract.verify(self.draft(products=[{**BLANK, 'name': '糖画', 'price': 18}]), self.SRC)
        self.assertIsNone(d['products'][0]['price'])

    def test_exaggeration_removed(self):
        d = self.draft(products=[{**BLANK, 'name': '糖画', 'price': 15, 'desc': '祖传手艺，全网最好吃'}],
                       intro='老周是黎黄陂路第一糖画大师。')
        d, issues = extract.verify(d, self.SRC)
        self.assertEqual(d['products'][0]['desc'], '')
        self.assertNotIn('第一', d['intro'])

    def test_payment_must_be_said(self):
        d, _ = extract.verify(self.draft(payment=['微信', '支付宝', '现金']), self.SRC)
        self.assertEqual(d['payment'], ['微信'])

    def test_free_service_becomes_note(self):
        src = ['我是阿杰。', '明信片8元一张，盖市集纪念章免费。', '周末都在。']
        d = extract.rule_extract(src)
        d['products'].append({**BLANK, 'name': '纪念章盖章', 'price': None, 'quote': '盖市集纪念章免费'})
        d, _ = extract.verify(d, src)
        self.assertNotIn('纪念章盖章', [p['name'] for p in d['products']])
        self.assertTrue(any('纪念章' in n for n in d['notes']))

    def test_review_blocks_owner_edits(self):
        shop = {'shopName': '老周糖画', 'intro': '', 'products': [{'name': '糖画', 'desc': '全网最低价', 'deal': ''}],
                'notes': [], 'faq': []}
        self.assertEqual(len(extract.review(shop)), 1)


class HoursTest(unittest.TestCase):
    def test_open_status(self):
        shop = {'hours': [{'days': [5, 6, 7], 'start': '14:00', 'end': '21:00'}]}
        self.assertTrue(store.open_status(shop, datetime(2026, 12, 18, 20, 0, tzinfo=store.BJ))['open'])  # 周五
        st = store.open_status(shop, datetime(2026, 12, 18, 22, 0, tzinfo=store.BJ))
        self.assertFalse(st['open'])
        self.assertIn('明天 14:00', st['text'])
        self.assertIn('周五 14:00', store.open_status(shop, datetime(2026, 12, 14, 10, 0, tzinfo=store.BJ))['text'])

    def test_overnight(self):
        shop = {'hours': [{'days': [6], 'start': '18:00', 'end': '01:00'}]}
        self.assertTrue(store.open_status(shop, datetime(2026, 12, 20, 0, 30, tzinfo=store.BJ))['open'])

    def test_days_text(self):
        self.assertEqual(store.days_text(list(range(1, 8))), '每天')
        self.assertEqual(store.days_text([2, 3, 4, 5, 6, 7]), '每天（周一休息）')
        self.assertEqual(store.days_text([5, 6, 7]), '周五至周日')
        self.assertEqual(store.days_text([6, 7]), '周六、周日')


class AgentRuleTest(unittest.TestCase):
    def test_rule_answers_on_sample_questions(self):
        total = ok = 0
        bad = []
        for s in SENT['shops']:
            d = extract.build(s['sentences'], use_ai=False)[0]
            d['sentences'] = s['sentences']
            fn = textutil.numbers(agent.facts(d))
            for item in s['questions']:
                res = agent.answer(d, item['q'], use_ai=False)
                good, why = judge(item, res, fn)
                total, ok = total + 1, ok + good
                if not good:
                    bad.append(f"{item['q']} → {res['answer']}（{why}）")
        self.assertEqual(ok, total, '\n'.join(bad))

    def test_check_answer_rejects_invented_numbers_and_hype(self):
        d = extract.build(sample('laozhou-tanghua')['sentences'], use_ai=False)[0]
        fx = agent.facts(d)
        self.assertFalse(agent.check_answer('糖画只要 12 元', d, '糖画多少钱', fx)[0])
        self.assertFalse(agent.check_answer('我们的糖画全网最好', d, '好吃吗', fx)[0])
        self.assertTrue(agent.check_answer('糖画 15 元一个。', d, '糖画多少钱', fx)[0])

    def test_two_products_in_one_question(self):
        d = extract.build(sample('xiaoman-hanxiu')['sentences'], use_ai=False)[0]
        a = agent.answer(d, '买一个胸针和一个书签，各多少钱？', use_ai=False)['answer']
        self.assertIn('68', a)
        self.assertIn('35', a)


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix='santou-test-'))
        cls.saved = (store.DATA, store.SHOPS, store.IMAGES, store.QUESTIONS, store.STATS)
        store.DATA, store.SHOPS, store.IMAGES = cls.tmp, cls.tmp / 'shops', cls.tmp / 'images'
        store.QUESTIONS, store.STATS = cls.tmp / 'questions.jsonl', cls.tmp / 'stats.json'
        ai.disabled = True
        import server
        store.seed_samples()
        cls.httpd = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        server.CFG['port'] = cls.httpd.server_address[1]
        cls.base = f'http://127.0.0.1:{cls.httpd.server_address[1]}'
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        ai.disabled = False
        store.DATA, store.SHOPS, store.IMAGES, store.QUESTIONS, store.STATS = cls.saved
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def req(self, path, body=None, headers=None):
        h = {'X-Santou': '1', 'Content-Type': 'application/json'} if body is not None else {}
        h.update(headers or {})
        data = None if body is None else json.dumps(body).encode('utf-8')
        try:
            with urllib.request.urlopen(urllib.request.Request(self.base + path, data=data, headers=h), timeout=15) as r:
                raw, ctype, code = r.read(), r.headers.get('Content-Type', ''), r.status
        except urllib.error.HTTPError as e:
            raw, ctype, code = e.read(), e.headers.get('Content-Type', ''), e.code
            e.close()
        return code, (json.loads(raw) if 'json' in ctype else raw)

    def test_pages(self):
        self.assertEqual(self.req('/')[0], 200)
        self.assertEqual(self.req('/market')[0], 200)
        self.assertEqual(len([x for x in self.req('/api/market')[1]['shops'] if x['sample']]), 5)
        self.assertEqual(self.req('/s/laozhou-tanghua')[0], 200)
        self.assertEqual(self.req('/s/nope-nope')[0], 404)
        self.assertEqual(self.req('/assets/../server.py')[0], 404)
        self.assertEqual(self.req('/img/../.env')[0], 404)

    def test_owner_only_and_request_check(self):
        self.assertEqual(self.req('/api/mine', headers={'Host': 'evil.example'})[0], 403)
        r = urllib.request.Request(self.base + '/api/draft', data=b'{"sentences":["x"]}', headers={'Content-Type': 'application/json'})
        with self.assertRaises(urllib.error.HTTPError) as cm:
            urllib.request.urlopen(r, timeout=10)
        self.assertEqual(cm.exception.code, 403)
        cm.exception.close()

    def test_full_flow(self):
        code, shop = self.req('/api/draft', {'sentences': SENT['demo']['sentences'], 'startedAt': int(time.time() * 1000) - 90_000})
        self.assertEqual((code, shop['status']), (200, 'draft'))
        sid = shop['id']
        self.assertEqual(self.req(f'/api/shop/{sid}', headers={'Host': 'evil.example'})[0], 404)  # 顾客看不到草稿
        self.assertEqual(self.req(f'/api/shop/{sid}/publish', {})[0], 400)  # 没勾选确认
        code, d = self.req(f'/api/shop/{sid}/save', {'products': [{'name': '米酒', 'price': 12, 'unit': '杯', 'desc': '全网最好喝'}]})
        self.assertTrue(d['blocks'])
        self.assertEqual(self.req(f'/api/shop/{sid}/publish', {'confirm': True})[0], 409)  # 夸大说法拦住
        self.req(f'/api/shop/{sid}/save', {'products': [{'name': '米酒', 'price': 12, 'unit': '杯', 'desc': '糯米酿的'}]})
        code, d = self.req(f'/api/shop/{sid}/publish', {'confirm': True})
        self.assertEqual((code, d['status']), (200, 'online'))
        self.assertGreaterEqual(d['timing']['seconds'], 90)
        code, a = self.req(f'/api/shop/{sid}/ask', {'q': '米酒多少钱一杯？'})
        self.assertIn('12', a['answer'])
        code, a = self.req(f'/api/shop/{sid}/ask', {'q': '可以送货上门吗？'})
        self.assertFalse(a['known'])
        mine = self.req('/api/mine')[1]
        self.assertEqual(len(next(x for x in mine['shops'] if x['id'] == sid)['unanswered']), 1)
        self.assertEqual(self.req(f'/api/shop/{sid}/faq', {'q': '可以送货上门吗', 'a': '不送货，要到摊位买'})[0], 200)
        code, a = self.req(f'/api/shop/{sid}/ask', {'q': '可以送货上门吗？'})
        self.assertIn('不送货', a['answer'])
        mine = self.req('/api/mine')[1]
        self.assertEqual(len(next(x for x in mine['shops'] if x['id'] == sid)['unanswered']), 0)


if __name__ == '__main__':
    unittest.main()
