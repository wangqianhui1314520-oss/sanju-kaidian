"""店铺智能体：替摊主回答顾客。

只根据摊主确认上线的店铺资料回答，资料里没有的如实说“摊主没提到”。
AI 回答后再核一遍：数字必须是资料里有的、不能有夸大说法，不合格就改用规则回答。
"""
import re
import time
from datetime import timedelta

import ai
import redline
import store
from extract import MARKET, _lcs_len, parse_days, target_product
from textutil import compact, fmt_num, numbers, soft, strip_punct

WEEK_CN = '一二三四五六日'
WEEK_EN = ('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun')
UNIT_EN = {'个': 'each', '份': 'portion', '杯': 'cup', '盒': 'box', '张': 'card', '串': 'skewer', '束': 'bunch',
           '盆': 'pot', '件': 'piece', '本': 'book', '只': 'piece', '斤': '500 g', '袋': 'bag', '瓶': 'bottle',
           '套': 'set', '碗': 'bowl', '罐': 'jar', '包': 'pack', '枚': 'piece', '双': 'pair'}
PAY_EN = {'微信': 'WeChat Pay', '支付宝': 'Alipay', '现金': 'cash', '扫码': 'QR code', '银行卡': 'bank card',
          '数字人民币': 'e-CNY'}
PAY_ASK = (('微信', r'微信|wechat'), ('支付宝', r'支付宝|alipay'), ('现金', r'现金|cash'),
           ('银行卡', r'刷卡|银行卡|信用卡|card'), ('数字人民币', r'数字人民币'))

INTENTS = (
    ('greet', r'^(?:你好|您好|在吗|老板|hello|hi|hey|嗨)[!！。.~～?？]*$'),
    ('history', r'多久了|几年了|多少年|做了多久|摆了多久|卖了多久|干了多久|how long'),
    ('keep', r'保存|冷藏|放多久|保质期|能放|过期|shelf|keep'),
    ('rain', r'下雨|雨天|天气|刮风|rain|weather'),
    ('reserve', r'预订|预定|定制|订做|提前订|刻字|绣名字|写名字|custom|reserve|book'),
    ('delivery', r'外卖|配送|送货|快递|邮寄|寄|包邮|邮费|上门|deliver|ship|mail'),
    ('deal', r'优惠|打折|折扣|便宜点|便宜些|套餐|活动|减|满送|买.*送|discount|deal|coupon'),
    ('payment', r'付款|支付|付钱|微信|支付宝|现金|扫码|刷卡|银行卡|数字人民币|\bpay|cash|card|wechat|alipay'),
    ('location', r'在哪|哪里|位置|地址|怎么走|怎么去|摊位|几号摊|where|location|address|find you'),
    ('open', r'现在|今天|今晚|明天|后天|开着|开门了?吗|在不在|在吗|营业吗|出摊了?吗|还开|收摊了|open now|today|tomorrow'),
    ('hours', r'几点|什么时候|啥时候|时间|营业|出摊|开门|收摊|周[一二三四五六日天1-7]|星期|礼拜|周末|hours?|\bopen|close|when'),
    ('price', r'多少钱|价格|价钱|几块|贵|便宜|怎么卖|咋卖|多少一|要钱|收费|免费|price|how much|cost'),
    ('products', r'卖什么|卖啥|有什么|有啥|有哪些|推荐|招牌|菜单|商品|种类|menu|sell|recommend'),
)
TOPIC_PATTERNS = {'keep': r'冷藏|保存|喝完|吃完|放', 'rain': r'雨', 'reserve': r'预订|预定|定制|订做|提前',
                  'delivery': r'寄|邮|送|外卖|配送', 'deal': r'减|优惠|折|送|免费|套餐'}
STOP_PHRASES = re.compile(r'多少钱|多少|怎么样|怎么|什么|多久|几点|哪里|可以|能不能|有没有|是不是|一下|请问|老板|你们|你家|这个|那个'
                          r'|出摊|摆摊|营业|开门|在不在|买到|买得到')
STOP_CHARS = set('的了吗呢啊呀吧是有在要能会不没你我他她们这那个些么吗？?，,。!！ 还')


def mentioned_products(q, products):
    """问题里点到的所有商品：整名出现的（去掉被更长名字包含的），或有两个字以上的独有片段对得上。"""
    qc = compact(q)
    cores = {p['name']: compact(re.sub(r'（.*?）', '', p['name'])) for p in products}
    full = [n for n, c in cores.items() if c and c in qc]
    full = [n for n in full if not any(n != m and cores[n] in cores[m] for m in full)]
    out = []
    for p in products:
        n, c = p['name'], cores[p['name']]
        if n in full:
            out.append(p)
            continue
        sub = _lcs_sub(c, qc)
        others = [cores[m] for m in cores if m != n]
        if len(sub) >= 2 and not any(sub in cores[m] for m in full) and not any(sub in o for o in others):
            out.append(p)
    return out


def is_en(q):
    return bool(re.search(r'[A-Za-z]{3,}', q)) and not re.search(r'[一-鿿]', q)


def _content(text, product_chars=frozenset()):
    t = STOP_PHRASES.sub('', compact(text))
    return ''.join(ch for ch in t if ch not in STOP_CHARS and ch not in product_chars and not ch.isdigit())


def _lcs_sub(a, b):
    best = ''
    for i in range(len(a)):
        for j in range(i + len(best) + 1, len(a) + 1):
            if a[i:j] in b:
                best = a[i:j]
            else:
                break
    return best


def _score(q, text, product_chars):
    """问题和一条资料有多贴：共有的实词字数 + 连续相同片段加分（片段只含商品名的字不加分）。"""
    qc = set(_content(q, product_chars))
    shared = qc & set(compact(text))
    sub = _lcs_sub(_content(q), _content(text))
    bonus = 0.5 * len(sub) if len(sub) >= 2 and any(ch not in product_chars for ch in sub) else 0
    return len(shared) + bonus


def _price(p, en=False):
    if p.get('price') is None:
        return 'price not set' if en else '价格摊主没说'
    if en:
        unit = UNIT_EN.get(p.get('unit'), '')
        return f"¥{fmt_num(p['price'])}" + (f' per {unit}' if unit else '') + (' and up' if p.get('priceNote') else '')
    return f"{fmt_num(p['price'])} 元" + (f"/{p['unit']}" if p.get('unit') else '') + (p.get('priceNote') or '')


def product_line(p, en=False):
    if en:
        return f"{p['name']}: {_price(p, True)}."
    s = f"{p['name']} {_price(p)}"
    if p.get('deal'):
        s += f"，{p['deal']}"
    if p.get('desc'):
        s += f"。{p['desc']}"
    return strip_punct(s) + '。'


def _days_en(days):
    if not days or sorted(days) == list(range(1, 8)):
        return 'Daily'
    days = sorted(days)
    if len(days) == 6:
        return 'Daily except ' + WEEK_EN[(set(range(1, 8)) - set(days)).pop() - 1]
    if days == list(range(days[0], days[-1] + 1)) and len(days) >= 3:
        return f'{WEEK_EN[days[0] - 1]}–{WEEK_EN[days[-1] - 1]}'
    return ', '.join(WEEK_EN[d - 1] for d in days)


def hours_en(shop):
    return '; '.join(f"{_days_en(s.get('days'))} {s['start']}–{s['end']}" for s in shop.get('hours') or [])


def facts(shop, now=None):
    now = now or store.now_bj()
    st = store.open_status(shop, now)
    state = '不确定' if st['open'] is None else ('在营业' if st['open'] else '不在营业')
    lines = [f"店名：{shop['shopName']}", f"摊主：{shop.get('owner') or '（没说）'}",
             f"介绍：{shop.get('intro') or '（没说）'}", f"位置：{shop.get('stall') or MARKET}",
             f"出摊时间：{shop.get('hoursText') or '摊主没说'}",
             f"当前时间：周{WEEK_CN[now.isoweekday() - 1]} {now:%H:%M}；按出摊时间现在{state}（{st['text']}）",
             f"付款方式：{'、'.join(shop.get('payment') or []) or '摊主没说'}", '商品：']
    for p in shop.get('products', []):
        extra = '；'.join(x for x in (p.get('deal'), p.get('desc')) if x)
        lines.append(f"- {p['name']}：{_price(p)}" + (f'；{extra}' if extra else ''))
    if shop.get('notes'):
        lines.append('须知：' + '；'.join(shop['notes']))
    faq_all = shop.get('faq', []) + shop.get('knowledge', [])
    if faq_all:
        lines.append('常见问答：')
        lines += [f"- 问：{f['q']} 答：{f['a']}" for f in faq_all]
    if shop.get('sentences'):
        lines.append('摊主原话：' + ' / '.join(shop['sentences']))
    return '\n'.join(lines)


SYSTEM = """你是「{name}」的店铺智能体，替摊主{owner}在手机上回答顾客。
规则：
1. 只根据【店铺资料】回答。资料里没有的，直接说“摊主没提到”，并说问题已转告摊主、可以到摊位当面问；绝不猜测。
2. 不编造价格、优惠、库存、配送、做法、原料、功效；数字只能用资料里出现过的。
3. 只说资料里的事实，不添加资料里没有的细节、原因或心情（例如“在家歇着”“很多人喜欢”“口感很好”都不要说）。
4. 不夸大：不用“最、第一、绝对、100%、必买”等说法，不做健康功效承诺。
5. 回答 1–3 句，口语、亲切、简短。顾客用英文问就用英文答，价格写成 ¥15。
6. 问“现在开没开、今天在不在”，按【当前时间】和出摊时间判断。
7. 不索要顾客的电话、住址等个人信息。
只输出 JSON：{{"answer": "回答", "known": true 或 false（资料里找得到答案为 true）}}"""


def check_answer(text, shop, q, facts_text):
    """AI 回答的出厂检查：没有资料外的数字，没有夸大说法。"""
    if not text or len(text) > 400:
        return False, '回答为空或过长'
    extra = numbers(text) - numbers(facts_text) - numbers(q) - {'1', '2'}
    if extra:
        return False, '回答里有资料外的数字'
    if redline.check(text, absolute_only=True):
        return False, '回答里有夸大说法'
    return True, ''


def answer(shop, question, use_ai=True):
    q = soft(question).strip()[:200]
    started = time.time()
    rule = rule_answer(shop, q)
    rule.update(source='rule', model=None)
    if use_ai and ai.configured():
        fx = facts(shop)
        try:
            data, model = ai.chat_json(
                SYSTEM.format(name=shop['shopName'], owner=shop.get('owner') or '摊主'),
                f'【店铺资料】\n{fx}\n\n【顾客问题】\n{q}', max_tokens=500, temperature=0.1, timeout=20)
            text = soft(str(data.get('answer') or '')).strip()
            ok, why = check_answer(text, shop, q, fx)
            if ok:
                known = data.get('known')
                known = known if isinstance(known, bool) else not re.search(r'没提到|没说|不清楚|不确定|hasn.t mentioned|not sure', text)
                return {'answer': text, 'known': known, 'source': 'ai', 'model': model,
                        'ms': int((time.time() - started) * 1000)}
            rule['checked'] = why + '，已改用规则回答'
        except ai.AIError as e:
            rule['aiError'] = str(e)
    rule['ms'] = int((time.time() - started) * 1000)
    return rule


def _unknown(shop, en, topic=''):
    owner = shop.get('owner') or '摊主'
    if en:
        return {'answer': f"Sorry, the owner hasn't mentioned that, so I won't guess. I've passed your question on — you can also ask {owner} at the stall.", 'known': False}
    what = f'「{topic}」' if topic else '这个'
    return {'answer': f'{what}{owner}没提到，我不乱说。问题已经转告摊主，也可以到摊位当面问问{owner}。', 'known': False}


def _known(text):
    return {'answer': text, 'known': True}


def _day_answer(shop, days, en, label=None):
    out = []
    for d in sorted(days):
        segs = [s for s in shop.get('hours') or [] if not s.get('days') or d in s['days']]
        name = label or (WEEK_EN[d - 1] if en else f'周{WEEK_CN[d - 1]}')
        if segs:
            t = '、'.join(f"{s['start']}–{s['end']}" for s in segs)
            out.append(f'{name}: open {t}.' if en else f'{name}在，{t}。')
        else:
            out.append(f'{name}: not at the market.' if en else f'{name}不出摊。')
    tail = f" Hours: {hours_en(shop)}." if en else f"出摊时间：{shop.get('hoursText')}。"
    return _known(' '.join(out) + tail if en else ''.join(out) + tail)


def rule_answer(shop, q):
    en = is_en(q)
    products = shop.get('products', [])
    faq_all = shop.get('faq', []) + shop.get('knowledge', [])
    names = [p['name'] for p in products]
    pchars = frozenset(ch for n in names for ch in compact(n))
    hits = [k for k, pat in INTENTS if re.search(pat, q, re.I)]
    owner = shop.get('owner') or '摊主'
    st = store.open_status(shop)

    if 'greet' in hits:
        return _known(f"Hi! This is {shop['shopName']}. Ask me about prices, hours or payment." if en
                      else f"你好！这里是{shop['shopName']}。{shop.get('intro') or ''}想问价格、出摊时间、怎么付款都可以。")

    # 1. 和常见问答几乎一样的问题（摊主补充的回答优先）。商品名之外的字要对得上，问的事也要一样。
    qa = set(_content(q, pchars))
    tp = target_product(q, names)
    for f in sorted(faq_all, key=lambda f: 0 if f.get('by') == 'owner' else 1):
        if target_product(f['q'], names) != tp:
            continue
        fa = set(_content(f['q'], pchars))
        if qa or fa:
            same = len(qa & fa) >= 2 and len(qa & fa) / len(qa | fa) >= 0.75
        else:
            fh = {k for k, pat in INTENTS if re.search(pat, f['q'], re.I)}
            same = bool(tp) and bool(fh) and fh == set(hits)
        if same:
            return _known(f['a'])

    # 2. 明显说到了某条资料（描述、优惠、须知、常见问答）
    cands = []
    for p in products:
        for field in ('desc', 'deal'):
            if p.get(field):
                cands.append((_score(q, p[field], pchars), product_line(p, en)))
    for n in shop.get('notes', []):
        cands.append((_score(q, n, pchars), n + '。'))
    for f in faq_all:
        cands.append((_score(q, f['q'], pchars), f['a']))
    topics = [k for k in TOPIC_PATTERNS if k in hits]
    if topics:  # 问的是具体的事，资料里得有对应说法才算贴边，“画”“房子”这类泛词不算
        cands = [c for c in cands if any(re.search(TOPIC_PATTERNS[k], c[1]) for k in topics)]
    cands.sort(key=lambda x: -x[0])
    best = cands[0] if cands else (0, '')
    if best[0] >= 3 and not en:
        return _known(best[1])

    # 3. 按意图回答
    if 'history' in hits and shop.get('intro'):
        return _known(shop['intro'])
    for key, pat in TOPIC_PATTERNS.items():
        if key in hits:
            found = [n for n in shop.get('notes', []) if re.search(pat, n)]
            if key == 'deal':
                found = [product_line(p) for p in products if p.get('deal')] + found
            if found:
                return _known(('The owner says: ' if en else '') + '；'.join(strip_punct(x) for x in found) + '。')
            return _unknown(shop, en)
    if 'payment' in hits:
        pay = shop.get('payment') or []
        only = [n for n in shop.get('notes', []) if re.search(r'只收|仅收|不收', n)]
        asked = [name for name, pat in PAY_ASK if re.search(pat, q, re.I)]
        if not pay:
            return _unknown(shop, en)
        if en:
            return _known('Payment: ' + ', '.join(PAY_EN.get(x, x) for x in pay) + '.')
        missing = [a for a in asked if a not in pay]
        if missing:
            said = only[0] if only else '支持' + '、'.join(pay)
            return _known(f"{owner}说的是{strip_punct(said)}，没提到{'、'.join(missing)}，建议当面问问。")
        if asked:
            return _known(f"可以，支持{'、'.join(pay)}。")
        return _known((strip_punct(only[0]) + '。') if only else f"支持{'、'.join(pay)}。")
    days = parse_days(q)
    rel = re.search(r'今天|今晚|明天|后天|today|tonight|tomorrow', q, re.I)
    if shop.get('hours') and (days and len(days) < 7 or rel):
        if rel and not days:
            offset = {'今': 0, 'to': 0, '明': 1, '后': 2}.get(rel.group(0)[:1].lower(), 0)
            if rel.group(0).lower().startswith('tomorrow'):
                offset = 1
            if offset == 0:
                return _known(f"{st['text']}. Hours: {hours_en(shop)}." if en else f"{st['text']}。出摊时间：{shop.get('hoursText')}。")
            day = (store.now_bj() + timedelta(days=offset)).isoweekday()
            return _day_answer(shop, {day}, en, label=('Tomorrow' if en else rel.group(0)))
        return _day_answer(shop, days, en)
    if 'open' in hits and shop.get('hours'):
        return _known(f"{st['text']}. Hours: {hours_en(shop)}." if en else f"{st['text']}。出摊时间：{shop.get('hoursText')}。")
    if 'hours' in hits:
        if not shop.get('hours'):
            return _unknown(shop, en)
        return _known(f"Hours: {hours_en(shop)}. {st['text']}." if en else f"出摊时间：{shop.get('hoursText')}。现在{st['text']}。")
    if 'location' in hits:
        stall = shop.get('stall') or MARKET
        return _known(f"We're at Lihuangpi Road OPC Market ({stall})." if en else f'在{stall}。')
    if 'price' in hits:
        many = mentioned_products(q, products)
        if len(many) >= 2:
            return _known(('; ' if en else '；').join(strip_punct(product_line(p, en)) for p in many) + ('.' if en else '。'))
        tp = target_product(q, names)
        if tp:
            return _known(product_line(next(p for p in products if p['name'] == tp), en))
        if best[0] >= 2 and not en:
            return _known(best[1])
        rest = _content(q, pchars)
        if len(rest) >= 2 and not en:
            listing = '；'.join(f"{p['name']} {_price(p)}" for p in products)
            return {'answer': f'「{rest}」{owner}没提到。在售的有：{listing}。', 'known': False}
        return _known(('Prices: ' if en else '价格：') + ('; ' if en else '；').join(
            f"{p['name']} {_price(p, en)}" for p in products) + ('.' if en else '。'))
    if 'products' in hits:
        return _known(('We sell: ' if en else '在售：') + ('; ' if en else '；').join(
            f"{p['name']} {_price(p, en)}" for p in products) + ('.' if en else '。'))

    # 4. 说到了某件商品：问题里除了商品名没有别的内容，就介绍这件商品；还问了别的（如“什么纸做的”），资料里没有就如实说。
    if best[0] >= 2 and not en:
        return _known(best[1])
    rest = _content(q, pchars)
    for p in sorted(products, key=lambda p: -len(p['name'])):
        core = compact(re.sub(r'（.*?）', '', p['name']))
        if core and (core in compact(q) or _lcs_len(core, compact(q)) / len(core) > 0.5):
            return _known(product_line(p, en)) if len(rest) < 2 else _unknown(shop, en)
    return _unknown(shop, en)
