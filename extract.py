"""三句话 → 店铺草稿。

AI 抽取为主，规则兜底。不管谁抽取，都拿摊主原话逐项核对：
商品必须在原话里出现，价格必须是原话里的数字，介绍和描述过一遍夸大检查。
"""
import re
import time

import ai
import redline
import store
from textutil import clauses, compact, fmt_num, nfkc, numbers, soft, strip_punct, to_digits

MARKET = '黎黄陂路 OPC 市集'
CATEGORIES = ('小吃饮品', '手作文创', '花草绿植', '书画文具', '服饰配件', '生活杂货')
THEMES = {'小吃饮品': 'amber', '手作文创': 'teal', '花草绿植': 'green',
          '书画文具': 'indigo', '服饰配件': 'rose', '生活杂货': 'slate'}
CATEGORY_WORDS = [
    ('小吃饮品', '糖画|糖|酥|饼|糕|面|粉|粥|汤|茶|咖啡|拿铁|美式|手冲|饮|奶|酒|果汁|小吃|烧烤|串|卤|包子|饺|豆皮|面窝|甜品|冰|蜂蜜|零食'),
    ('花草绿植', '花|多肉|绿植|盆栽|植物|种子|苔藓|仙人掌'),
    ('书画文具', '明信片|书|本子|贴纸|文具|印章|海报|字帖|画册'),
    ('手作文创', '绣|陶|瓷|皮具|木|银饰|手作|手工|编织|剪纸|蜡烛|香薰|文创|首饰|耳环|胸针|书签'),
    ('服饰配件', '衣|裙|帽|围巾|袜|鞋|饰品|发夹'),
]
UNITS = '个份杯盒张串束盆件本只斤袋瓶套碗根支对副条片块罐包枚把顶双'
PAYMENTS = (('微信', r'微信'), ('支付宝', r'支付宝'), ('现金', r'现金'), ('扫码', r'扫码|二维码|扫一扫'),
            ('银行卡', r'刷卡|银行卡|银联|云闪付'), ('数字人民币', r'数字人民币'))
PAY_WORDS = re.compile('|'.join(p for _, p in PAYMENTS) + r'|付款|支付|付钱')
WEEK = {'一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7,
        '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7}
EMOJI = ((r'糖画|棉花糖|麦芽糖', '🍭'), (r'咖啡|拿铁|美式|手冲', '☕'), (r'茶', '🍵'), (r'米酒|酒', '🍶'),
         (r'蜂蜜', '🍯'), (r'面|粉', '🍜'), (r'酥|饼|糕|点心', '🥮'), (r'包子|馒头|饺', '🥟'), (r'串|烤', '🍢'),
         (r'冰|雪糕', '🍦'), (r'果|橙|橘', '🍊'), (r'奶', '🥛'), (r'多肉|盆栽|绿植|植物', '🪴'), (r'花', '💐'),
         (r'明信片|卡片', '💌'), (r'书签', '🔖'), (r'书|本子', '📚'), (r'帆布袋|袋', '👜'), (r'绣|杯垫', '🧵'),
         (r'胸针|首饰|耳环|戒指|项链', '💍'), (r'画', '🎨'), (r'陶|瓷|杯', '🏺'), (r'帽', '🧢'), (r'衣|裙', '👗'))

PRICE = re.compile(r'(\d+(?:\.\d+)?)\s*(?:元|块钱|块|¥|rmb)', re.I)
UNIT_AFTER = re.compile(r'^\s*(?:/|每|1)?\s*([' + UNITS + r'])')
BUNDLE = re.compile(r'^\d+\s*[' + UNITS + r']$')
SET_NAME = re.compile(r'^1?\s*套')
VARIANT = re.compile(r'^\d+\s*[' + UNITS + r'斤升克两]+\s*装的?$')
NAME_PREFIX = re.compile(r'^(?:还有|另外|另有|以及|还卖|也卖|也有|我们(?:家)?的?|我家的?|主打|招牌是?|主要卖|专卖|卖|有|和|跟|及|是|那个|这个|再加|加上|然后)+')
NAME_SUFFIX = re.compile(r'(?:是|要|卖|只要|仅需|价格|的价格|售价|一律|统一|都是|都)+$')
DESC_ALL = re.compile(r'^(?:都|全都|全部|统统|全是|一律)')
NOTE_WORDS = re.compile(r'免费|可以|提前|预订|预定|定制|订做|代寄|邮费|包邮|外卖|配送|送货|减|优惠|打折|赠|自带|另算|试吃|体验'
                        r'|不出摊|收摊|休息|只收|仅收|不收|冷藏|保存|尽快|喝完|吃完')
PERIOD = r'(凌晨|早上|早晨|清早|上午|中午|午后|下午|傍晚|晚上|夜里|夜间|晚)?'
TIME = PERIOD + r'\s*(\d{1,2})\s*(?:点|时|:)\s*(半|\d{1,2}\s*分?)?'
TIME_RANGE = re.compile(TIME + r'\s*(?:到|至|-|~|—|－|–)\s*' + TIME)
DAY = re.compile(r'(?:周|星期|礼拜)([一二三四五六日天1-7])')
DAY_RANGE = re.compile(r'(?:周|星期|礼拜)([一二三四五六日天1-7])\s*(?:到|至|-|~|—|－|–)\s*(?:周|星期|礼拜)?([一二三四五六日天1-7])')
REST = re.compile(r'休息|不出摊|不营业|歇业|不开门|不开|休市')


def _s(value, limit):
    return strip_punct(soft(str(value or '')).replace('\n', ' '))[:limit] if value is not None else ''


def _num(value):
    try:
        f = float(str(value).replace('元', '').strip())
    except (TypeError, ValueError):
        return None
    return f if 0 < f < 100000 else None


def _join(a, b):
    a, b = strip_punct(a or ''), strip_punct(b or '')
    if not a:
        return b
    if not b or b in a:
        return a
    return f'{a}，{b}'


def _clauses_no_dun(text):
    """商品描述按逗号句号切，不按顿号切（“糯米酿的、没加糖”是一件事）。"""
    return [c for c in re.findall(r'[^，,。；;！!？?\n]+[，,。；;！!？?]?', soft(text)) if strip_punct(c)]


def _lcs_len(a, b):
    best = 0
    for i in range(len(a)):
        for j in range(i + best + 1, len(a) + 1):
            if a[i:j] in b:
                best = j - i
            else:
                break
    return best


def mentions(text, name):
    """text 里是否提到了商品 name（整名或至少两个连续字）。"""
    text, name = compact(text), compact(name)
    if not name:
        return False
    if name in text:
        return True
    return _lcs_len(name, text) >= 2


def emoji_for(name):
    for pat, e in EMOJI:
        if re.search(pat, name):
            return e
    return '🛍️'


def clean_name(s):
    s = strip_punct(s)
    s = NAME_PREFIX.sub('', s)
    s = NAME_SUFFIX.sub('', s)
    s = strip_punct(s)
    return s[-12:] if len(s) > 12 else s


# ---------- 规则抽取 ----------

DISCOUNT = re.compile(r'(?:减|优惠|便宜|少收|省|退|返|押金|邮费|运费|加收|另收|多收|满)\s*$')


def _price_items(c):
    items, cursor = [], 0
    for m in PRICE.finditer(c):
        if DISCOUNT.search(c[cursor:m.start()]):
            return []  # “自带杯子减2元”是优惠，不是商品
        name = clean_name(c[cursor:m.start()])
        pos = m.end()
        um = UNIT_AFTER.match(c[pos:])
        unit = ''
        if um:
            unit, pos = um.group(1), pos + um.end()
        note = ''
        if c[pos:pos + 1] == '起':
            note, pos = '起', pos + 1
        items.append({'name': name, 'price': float(m.group(1)), 'unit': unit, 'priceNote': note})
        cursor = pos
    return items


def _is_hours(c):
    c = to_digits(c)
    return bool(TIME_RANGE.search(c) or DAY.search(c) or re.search(r'每天|天天|周末|工作日|双休', c))


def parse_products(sentences):
    products, notes = [], []
    for sent in sentences:
        sent_products, pending = [], []

        def flush():
            for oc in pending:
                text = strip_punct(oc)
                if not text or _is_hours(oc) or (PAY_WORDS.search(oc) and not re.search(r'只收|仅收|不收', oc)):
                    continue
                hit = [p for p in sent_products if mentions(text, p['name'])]
                if hit:
                    best = max(hit, key=lambda p: _lcs_len(compact(p['name']), compact(text)))
                    best['desc'] = _join(best['desc'], text)
                elif DESC_ALL.match(text) and sent_products:
                    for p in sent_products:
                        p['desc'] = _join(p['desc'], text)
                elif NOTE_WORDS.search(text):
                    notes.append(text)
                elif sent_products:
                    sent_products[-1]['desc'] = _join(sent_products[-1]['desc'], text)
            pending.clear()

        for oc in _clauses_no_dun(sent):
            c = to_digits(oc)
            items = _price_items(c)
            if not items:
                pending.append(oc)
                continue
            for k, it in enumerate(items):
                quote = strip_punct(oc)
                if not it['name'] and k == 0 and pending:
                    cand = clean_name(to_digits(pending[-1]))
                    if cand and not PRICE.search(cand):
                        it['name'] = cand
                        quote = strip_punct(pending.pop()) + '，' + quote
                flush()
                prev = sent_products[-1] if sent_products else (products[-1] if products else None)
                name = it['name']
                if not name:
                    continue
                if BUNDLE.match(name) and prev:          # “三盆30元”是上一件的组合价
                    prev['deal'] = _join(prev.get('deal'), strip_punct(oc))
                    continue
                desc = ''
                if SET_NAME.match(name) and prev:        # “一套十张60元”
                    desc = re.sub(r'\s*[\d零〇一二两三四五六七八九十]+\s*(?:元|块).*$', '', strip_punct(oc))
                    name, it['unit'] = prev['name'] + '套装', it['unit'] or '套'
                elif VARIANT.match(name) and prev:       # “一斤装的25元一瓶”
                    orig = re.match(r'^(.*?装)', strip_punct(oc))
                    name = f"{prev['name']}（{orig.group(1) if orig else name}）"
                p = {'name': name, 'price': it['price'], 'unit': it['unit'], 'priceNote': it['priceNote'],
                     'deal': '', 'desc': desc, 'quote': quote}
                sent_products.append(p)
                products.append(p)
        flush()
    return products, notes


def _to24(period, h, m, inherit=None, after=None):
    h = int(h)
    mm = 30 if m == '半' else int(re.sub(r'\D', '', m or '') or 0)
    p = period or inherit
    if p in ('下午', '傍晚', '晚上', '夜里', '夜间', '晚', '午后') and h < 12:
        h += 12
    elif p == '中午' and h < 11:
        h += 12
    elif p == '凌晨' and h == 12:
        h = 0
    if after is not None and not period and h * 60 + mm <= after and h < 12:
        h += 12
    if h > 24 or mm > 59:
        return None
    return h % 24, mm


def parse_days(chunk):
    c = to_digits(chunk)
    if re.search(r'每天|天天|每日|一周七天|全周', c):
        return set(range(1, 8))
    days = set()
    for a, b in DAY_RANGE.findall(c):
        x, y = WEEK[a], WEEK[b]
        days.update(range(x, y + 1) if x <= y else list(range(x, 8)) + list(range(1, y + 1)))
    for a in DAY.findall(DAY_RANGE.sub('', c)):
        days.add(WEEK[a])
    if re.search(r'周末|双休', c):
        days.update({6, 7})
    if '工作日' in c:
        days.update(range(1, 6))
    return days or None


def parse_hours(sentences):
    segments, pending_days, rest = [], set(), set()
    for sent in sentences:
        for chunk in clauses(sent):
            c = to_digits(chunk)
            days = parse_days(c)
            if REST.search(c) and days and not TIME_RANGE.search(c):
                rest |= days
                continue
            found = False
            for m in TIME_RANGE.finditer(c):
                a = _to24(m.group(1), m.group(2), m.group(3))
                if not a:
                    continue
                b = _to24(m.group(4), m.group(5), m.group(6), inherit=m.group(1), after=a[0] * 60 + a[1])
                if not b:
                    continue
                d = (days or set()) | pending_days
                segments.append({'days': sorted(d) if d else None,
                                 'start': '%02d:%02d' % a, 'end': '%02d:%02d' % b})
                found = True
            if found:
                pending_days = set()
            elif days:
                pending_days |= days
    for s in segments:
        if rest:
            s['days'] = [d for d in (s['days'] or range(1, 8)) if d not in rest]
    return segments


def parse_payment(text):
    return [name for name, pat in PAYMENTS if re.search(pat, text)]


def rule_extract(sentences):
    src = '\n'.join(sentences)
    first = sentences[0] if sentences else ''
    m = re.search(r'(?:我是|我叫|俺是|大家叫我|叫我)\s*([^\s，,。、；;在的]{1,4})', first)
    owner = m.group(1) if m else ''
    m = (re.search(r'(?:店名|摊名|名字|招牌)(?:叫|是)\s*[“"「]?([^，。,；;”"」\s]{2,10})', src)
         or re.search(r'叫[“"「]([^”"」]{2,10})[”"」]', src))
    products, notes = parse_products(sentences)
    if m:
        shop_name, suggested = m.group(1), False
    else:
        mm = (re.search(r'(?:摆|开)了?(?:一个|个)?([^\s，。,、]{2,4}?)小?(?:摊位|摊|铺|店)', first)
              or re.search(r'卖([^\s，。,、在的]{2,4})', first))
        main = mm.group(1) if mm else ''
        if not main or re.match(r'^(?:自己|自家|一些|各种|点|些)', main):
            main = re.sub(r'（.*?）', '', products[0]['name']) if products else ''
        shop_name, suggested = ((owner + main) if owner else (main + '小摊')) or '我的小摊', True
    intro_parts = [strip_punct(c) for c in _clauses_no_dun(first)]
    intro_parts = [c for c in intro_parts if not re.match(r'^(?:我是|我叫|俺是|大家叫我)', c)
                   and not re.search(r'(?:店名|摊名)(?:叫|是)', c)]
    intro = (owner if owner else '') + '，'.join(intro_parts)
    intro = intro + '。' if intro else ''
    stall_no = ''
    sm = re.search(r'(\d+)\s*号(?:摊位|摊|位)|摊位号?(?:是)?\s*(\d+)', to_digits(src))
    if sm:
        stall_no = sm.group(1) or sm.group(2)
    text = to_digits(src)
    for c in clauses(src):
        if re.search(r'只收|仅收|不收', c):
            notes.append(strip_punct(c))
    scores = {cat: len(re.findall(words, ' '.join(p['name'] for p in products) + first))
              for cat, words in CATEGORY_WORDS}
    category = max(scores, key=scores.get) if any(scores.values()) else '生活杂货'
    return {'shopName': shop_name, 'shopNameSuggested': suggested, 'owner': owner, 'category': category,
            'intro': intro, 'stallNo': stall_no, 'products': products, 'hours': parse_hours(sentences),
            'payment': parse_payment(text), 'notes': list(dict.fromkeys(notes)), 'faq': []}


# ---------- AI 抽取 ----------

SYSTEM = """你是「三句开店」的开店助手，帮黎黄陂路 OPC 市集的摊主，把他口述的三句话整理成店铺资料。
硬性规则：
1. 只用摊主原话里的信息。原话没说的就留空（字符串给 ""，数字给 null，列表给 []），不补充、不猜测。
2. 价格必须是原话里出现过的数字；“58元起”写 price=58、priceNote="起"；“三盆30元”这类组合价写进对应商品的 deal。
3. 商品描述 desc 不超过 30 个字，只写原话里的事实（做法、规格、口味、用时等），不要重复商品名和价格；原话没有可写的就给 ""。禁止“最、第一、唯一、顶级、极品、绝对、完美、100%、全网、秒杀、必买、爆款”等绝对化或夸大用语，禁止功效、治疗、养生类说法；原话没提“手工、祖传、秘方、正宗、天然、现做、非遗、独家、新鲜、健康”就不能写。
4. 每个商品的 quote 必须原样摘自摊主原话（连续的一段，一个字都不改）。
5. 店名：原话有就用；没有就用“称呼+主营”组成（如“老周糖画”），并把 shopNameSuggested 设为 true。
6. category 只能从 [小吃饮品, 手作文创, 花草绿植, 书画文具, 服饰配件, 生活杂货] 选一个。
7. hours 用 24 小时制：[{"days":[周一=1…周日=7 的整数；原话没说哪几天给 null],"start":"HH:MM","end":"HH:MM"}]；“周一休息”要从天数里去掉。
8. payment 只能从 [微信, 支付宝, 现金, 扫码, 银行卡, 数字人民币] 里选原话提到的。
9. notes 写原话里的规矩和服务（如“下雨天不出摊”“自带杯子减2元”“盖章免费”），每条不超过 20 字，保留原意；免费的服务写进 notes，不要当商品；休息日已经体现在 hours 里，不必再写进 notes。
10. faq 写 6–10 条顾客最可能问的问题，答案只能用原话里的事实，口语、简短；原话里找不到答案的问题不要写。
11. intro 用第三人称一句话介绍摊主和小摊，不超过 40 字，只写原话里的事实。
只输出 JSON：
{"shopName":"","shopNameSuggested":false,"owner":"","category":"","intro":"","stallNo":"","products":[{"name":"","price":null,"unit":"","priceNote":"","deal":"","desc":"","quote":""}],"hours":[{"days":null,"start":"","end":""}],"payment":[],"notes":[],"faq":[{"q":"","a":""}]}"""


def _hhmm(v):
    m = re.match(r'^\s*(\d{1,2})[:：](\d{2})\s*$', str(v or ''))
    if not m or int(m.group(1)) > 24 or int(m.group(2)) > 59:
        return None
    return '%02d:%02d' % (int(m.group(1)) % 24, int(m.group(2)))


def _from_ai(d, base):
    out = dict(base)
    if _s(d.get('shopName'), 16):
        out['shopName'] = _s(d.get('shopName'), 16)
        out['shopNameSuggested'] = bool(d.get('shopNameSuggested'))
    out['owner'] = _s(d.get('owner'), 8) or base['owner']
    cat = _s(d.get('category'), 8)
    out['category'] = cat if cat in CATEGORIES else base['category']
    out['intro'] = _s(d.get('intro'), 80) or base['intro']
    out['stallNo'] = re.sub(r'\D', '', _s(d.get('stallNo'), 8)) or base['stallNo']
    prods = []
    for p in d.get('products') or []:
        if not isinstance(p, dict) or not _s(p.get('name'), 16):
            continue
        prods.append({'name': _s(p.get('name'), 16), 'price': _num(p.get('price')),
                      'unit': _s(p.get('unit'), 2).lstrip('/每一'),
                      'priceNote': '起' if '起' in str(p.get('priceNote') or '') else '',
                      'deal': _s(p.get('deal'), 30), 'desc': _s(p.get('desc'), 40), 'quote': _s(p.get('quote'), 120)})
    out['products'] = prods or base['products']
    segs = []
    for s in d.get('hours') or []:
        if not isinstance(s, dict):
            continue
        a, b = _hhmm(s.get('start')), _hhmm(s.get('end'))
        days = s.get('days')
        if isinstance(days, list):
            days = sorted({int(x) for x in days if str(x).isdigit() and 1 <= int(x) <= 7}) or None
        else:
            days = None
        if a and b and a != b:
            segs.append({'days': days, 'start': a, 'end': b})
    out['hours'] = segs or base['hours']
    pay = [p for p in d.get('payment') or [] if p in dict(PAYMENTS)]
    out['payment'] = pay or base['payment']
    notes = [_s(n, 30) for n in d.get('notes') or [] if _s(n, 30)]
    out['notes'] = list(dict.fromkeys(notes or base['notes']))[:6]
    faq = []
    for f in d.get('faq') or []:
        if isinstance(f, dict) and _s(f.get('q'), 30) and _s(f.get('a'), 90):
            faq.append({'q': _s(f.get('q'), 30) + ('' if re.search(r'[？?]$', _s(f.get('q'), 30)) else '？'),
                        'a': _s(f.get('a'), 90)})
    out['faq'] = faq[:10]
    return out


# ---------- 用原话核对 ----------

def _hour_numbers(segments):
    out = set()
    for s in segments or []:
        for t in (s['start'], s['end']):
            h, m = (int(x) for x in t.split(':'))
            out |= {str(h), str(h % 12 or 12), '%02d' % h, str(m), '%02d' % m}
    return out


def _period(text):
    text = strip_punct(text)
    return text + '。' if text else ''


def _fix_quote(quote, name, sentences):
    src = compact('\n'.join(sentences))
    if quote and compact(quote) in src:
        return strip_punct(quote)
    for sent in sentences:
        for c in _clauses_no_dun(sent):
            if mentions(c, name):
                return strip_punct(c)
    return ''


def verify(d, sentences):
    """返回 (核对后的草稿, 问题清单)。问题级别：fixed 已自动改正，warn 请摊主确认。"""
    src = '\n'.join(sentences)
    src_c = compact(to_digits(src))
    nums = numbers(src)
    issues = []

    def flag(level, field, text):
        issues.append({'level': level, 'field': field, 'text': text})

    name, hits = redline.sanitize(d['shopName'], src)
    if hits or not name:
        flag('fixed', 'shopName', f"店名里的{redline.describe(hits)[0] or '说法'}不合适，已换成平实的名字")
        d['shopName'], d['shopNameSuggested'] = (d['owner'] + '的小摊') if d['owner'] else '我的小摊', True
    else:
        d['shopName'] = strip_punct(name)

    kept = []
    for i, p in enumerate(d['products']):
        pname = p['name']
        core = re.sub(r'（.*?）|套装$', '', pname)
        if p['price'] is None and re.search(r'免费|不要钱|不收费', (p.get('quote') or '') + (p.get('desc') or '') + pname):
            note = strip_punct(p.get('quote') or p.get('desc') or pname)
            if note and not any(compact(note) in compact(n) for n in d['notes']):
                d['notes'].append(note)
            continue  # 免费服务写进须知，不当商品
        if not mentions(src, core):
            flag('fixed', f'products.{i}', f'原话里没提到「{pname}」，已去掉')
            continue
        if p['price'] is not None and fmt_num(p['price']) not in nums:
            flag('warn', f'products.{i}.price', f'「{pname}」的价格 {fmt_num(p["price"])} 元原话里没找到，已清空，请补上')
            p['price'] = None
        if p['price'] is None:
            flag('warn', f'products.{i}.price', f'「{pname}」还没有价格，可以补一句或在这里填')
        for field in ('desc', 'deal'):
            text, hits = redline.sanitize(p.get(field, ''), src)
            if hits:
                words, reason = redline.describe(hits)
                flag('fixed', f'products.{i}.{field}', f'「{pname}」{"描述" if field == "desc" else "优惠"}里的{words}{reason}，已删去')
            p[field] = strip_punct(text)
        if p.get('desc'):  # 描述里只重复名字和价格的小句不要
            parts = [strip_punct(c) for c in _clauses_no_dun(p['desc'])]
            parts = [c for c in parts if c and not PRICE.search(to_digits(c)) and compact(c) != compact(pname)]
            p['desc'] = '，'.join(parts)
        p['quote'] = _fix_quote(p.get('quote'), core, sentences)
        p['emoji'] = emoji_for(pname)
        p.setdefault('image', None)
        p.setdefault('imageAI', False)
        kept.append(p)
    if not kept:
        flag('warn', 'products', '没认出商品和价格。第二句可以这样说：“糖画15元一个，龙须酥10元一盒”')
    d['products'] = kept

    intro, hits = redline.sanitize(d['intro'], src)
    if hits:
        words, reason = redline.describe(hits)
        flag('fixed', 'intro', f'介绍里的{words}{reason}，已删去')
    d['intro'] = _period(intro)

    def hour_said(t):
        h = int(t.split(':')[0])
        return str(h) in nums or str(h % 12 or 12) in nums or (h == 0 and '24' in nums)

    hour_ok = []
    for s in d['hours']:
        if hour_said(s['start']) and hour_said(s['end']):
            hour_ok.append(s)
        else:
            flag('fixed', 'hours', f"出摊时间 {s['start']}–{s['end']} 原话里对不上，已去掉")
    d['hours'] = hour_ok
    if not hour_ok:
        flag('warn', 'hours', '还不知道什么时候出摊。第三句可以说：“周五到周日下午两点到晚上九点出摊”')
    elif any(not s['days'] for s in hour_ok):
        flag('warn', 'hours', '没说哪几天出摊，店铺页先按每天显示，可以在这里改')

    d['payment'] = [p for p in d['payment'] if re.search(dict(PAYMENTS)[p], src)]
    extra = _hour_numbers(d['hours'])
    notes = []
    for n in d['notes']:
        text, hits = redline.sanitize(n, src, extra)
        if hits:
            words, reason = redline.describe(hits)
            flag('fixed', 'notes', f'须知里的{words}{reason}，已删去')
        if text:
            notes.append(strip_punct(text))
    rest_only = re.compile(r'^(?:每)?(?:周|星期|礼拜)[一二三四五六日天、和]+(?:休息|不出摊|不营业|歇业)$')
    d['notes'] = [n for n in dict.fromkeys(notes) if not rest_only.match(n)]

    faq = []
    for f in d['faq']:
        text, hits = redline.sanitize(f['a'], src, extra | {fmt_num(p['price']) for p in kept if p['price']})
        if hits or not text:
            continue  # 答案里有原话没有的东西，整条不要
        faq.append({'q': f['q'], 'a': _period(text)})
    d['faq'] = faq

    if d.get('stallNo') and d['stallNo'] not in nums:
        d['stallNo'] = ''
    if not src_c:
        flag('warn', 'sentences', '三句话都是空的')
    return d, issues


NOTE_TOPICS = (('rain', r'雨', '下雨天出摊吗？'), ('reserve', r'预订|预定|定制|订做', '可以预订吗？'),
               ('mail', r'寄|邮', '能帮忙寄吗？'), ('deal', r'减|优惠|免费|赠|送', '有什么优惠？'),
               ('keep', r'冷藏|保存|喝完|吃完', '买回去要注意什么？'))
TOPIC_WORDS = {'hours': r'几点|什么时候|啥时候|时间|出摊|营业|开门|收摊|周[一二三四五六日天]',
               'payment': r'付款|支付|付钱|微信|支付宝|现金|扫码|刷卡',
               'location': r'在哪|哪里|位置|地址|摊位|怎么走'}


def rule_faq(d):
    """按资料生成常见问答，每条带 topic 便于和 AI 写的去重。"""
    out = []
    unit = lambda p: ('/' + p['unit']) if p.get('unit') else ''
    for p in d['products'][:8]:
        if p['price'] is not None:
            a = f"{p['name']} {fmt_num(p['price'])} 元{unit(p)}{p.get('priceNote') or ''}。"
            if p.get('deal'):
                a += p['deal'] + '。'
            out.append({'q': f"{p['name']}多少钱？", 'a': a, 'topic': ('price', p['name'])})
    if d['hours']:
        out.append({'q': '什么时候出摊？', 'a': store.hours_text(d['hours']) + '。', 'topic': ('hours',)})
    if d['payment']:
        pay = '支持' + '、'.join(d['payment']) + '。'
        only = [n for n in d['notes'] if re.search(r'只收|仅收|不收', n)]
        out.append({'q': '可以怎么付款？', 'a': (only[0] + '。') if only else pay, 'topic': ('payment',)})
    rest = [n for n in d['notes'] if not re.search(r'只收|仅收|不收', n)]
    for key, pat, q in NOTE_TOPICS:
        group = [n for n in rest if re.search(pat, n)]
        if group:
            out.append({'q': q, 'a': '，'.join(group) + '。', 'topic': ('note', key)})
            rest = [n for n in rest if n not in group]
    if rest:
        out.append({'q': '还有什么要注意的？', 'a': '，'.join(rest) + '。', 'topic': ('note', 'other')})
    out.append({'q': '摊位在哪里？', 'a': stall_text(d) + '。', 'topic': ('location',)})
    return out


def _covered(rule, ai_faq, names):
    topic = rule['topic']
    for g in ai_faq:
        q = g['q']
        if topic[0] == 'price':
            if re.search(r'多少钱|价格|怎么卖|几块|价钱|多少', q) and target_product(q, names) == topic[1]:
                return True
        elif topic[0] in TOPIC_WORDS:
            if re.search(TOPIC_WORDS[topic[0]], q):
                return True
        elif similar(rule['q'], q):
            return True
    return False


def stall_text(d):
    return MARKET + (f" · {d['stallNo']} 号摊位" if d.get('stallNo') else '')


def finalize(d):
    d['theme'] = THEMES.get(d['category'], 'slate')
    d['stall'] = stall_text(d)
    d['hoursText'] = store.hours_text(d['hours'])
    ai_faq = list(d['faq'])
    names = [p['name'] for p in d['products']]
    for f in rule_faq(d):
        if len(d['faq']) >= 12:
            break
        if not _covered(f, ai_faq, names):
            d['faq'].append({'q': f['q'], 'a': f['a']})
    return d


def target_product(text, names):
    """问题说的是哪件商品：整名出现的取最长；否则取公共片段最长（至少两个字）。"""
    full = [n for n in names if compact(re.sub(r'（.*?）', '', n)) in compact(text)]
    if full:
        return max(full, key=len)
    scored = [(_lcs_len(compact(n), compact(text)), -len(n), n) for n in names]
    scored = [x for x in scored if x[0] >= 2]
    return max(scored)[2] if scored else None


def similar(a, b, threshold=0.6):
    a, b = set(compact(a).strip('？?')), set(compact(b).strip('？?'))
    return bool(a and b) and len(a & b) / len(a | b) >= threshold


def build(sentences, use_ai=True):
    """三句话 → (草稿, 问题清单, 元信息)。"""
    sentences = [soft(s).strip()[:300] for s in sentences][:3]
    started = time.time()
    meta = {'source': 'rule', 'model': None, 'aiError': None}
    base = rule_extract(sentences)
    draft = base
    if use_ai and ai.configured():
        user = '摊主的三句话：\n' + '\n'.join(f'{i + 1}. {s}' for i, s in enumerate(sentences))
        try:
            data, model = ai.chat_json(SYSTEM, user, max_tokens=2000)
            draft = _from_ai(data, base)
            meta.update(source='ai', model=model)
        except ai.AIError as e:
            meta['aiError'] = str(e)
    draft, issues = verify(draft, sentences)
    finalize(draft)
    meta['ms'] = int((time.time() - started) * 1000)
    return draft, issues, meta


# ---------- 导入资料（任何格式的文件读成文字后，AI 分析开店） ----------

IMPORT_SYSTEM = """你是「三句开店」的开店助手，帮黎黄陂路 OPC 市集的摊主，把一份店铺资料（价目表、菜单、店铺介绍、宣传单、聊天记录等）整理成店铺资料。
硬性规则：
1. 只用资料里写到的信息。资料没说的就留空（字符串给 ""，数字给 null，列表给 []），不补充、不猜测。资料里的宣传语和夸张说法（“最好吃”“祖传秘方”“全网第一”等）不要照抄。
2. 价格必须是资料里出现过的数字；“58元起”写 price=58、priceNote="起"；“三盆30元”这类组合价写进对应商品的 deal。资料里列出的商品和价格要尽量列全，一个商品一条。
3. 商品描述 desc 不超过 30 个字，只写资料里的事实（做法、规格、口味、用时等），不要重复商品名和价格；资料没有可写的就给 ""。禁止“最、第一、唯一、顶级、极品、绝对、完美、100%、全网、秒杀、必买、爆款”等绝对化或夸大用语，禁止功效、治疗、养生类说法；资料没提“手工、祖传、秘方、正宗、天然、现做、非遗、独家、新鲜、健康”就不能写。
4. 每个商品的 quote 必须原样摘自资料（连续的一段，一个字都不改）。
5. 店名：资料有就用；没有就用“称呼+主营”组成（如“老周糖画”），并把 shopNameSuggested 设为 true。
6. category 只能从 [小吃饮品, 手作文创, 花草绿植, 书画文具, 服饰配件, 生活杂货] 选一个。
7. hours 用 24 小时制：[{"days":[周一=1…周日=7 的整数；资料没说哪几天给 null],"start":"HH:MM","end":"HH:MM"}]；“周一休息”要从天数里去掉。
8. payment 只能从 [微信, 支付宝, 现金, 扫码, 银行卡, 数字人民币] 里选资料提到的。
9. notes 写资料里的规矩和服务（如“下雨天不出摊”“自带杯子减2元”“盖章免费”），每条不超过 20 字，保留原意；免费的服务写进 notes，不要当商品；休息日已经体现在 hours 里，不必再写进 notes。
10. faq 写 6–10 条顾客最可能问的问题，答案只能用资料里的事实，口语、简短；资料里找不到答案的问题不要写。
11. intro 用第三人称一句话介绍摊主和小摊，不超过 40 字，只写资料里的事实。
只输出 JSON：
{"shopName":"","shopNameSuggested":false,"owner":"","category":"","intro":"","stallNo":"","products":[{"name":"","price":null,"unit":"","priceNote":"","deal":"","desc":"","quote":""}],"hours":[{"days":null,"start":"","end":""}],"payment":[],"notes":[],"faq":[{"q":"","a":""}]}"""


def sentences_from_draft(d):
    """把核对后的草稿整理成三句话（写明来自导入资料），用于展示和后续追问。"""
    s1 = ((f"我是{d['owner']}，" if d.get('owner') else '') + (d.get('intro') or '')).strip('，')
    items = []
    for p in d.get('products', []):
        if not p.get('name'):
            continue
        price = '' if p.get('price') is None else ' ' + fmt_num(p['price']) + ' 元' + (p.get('priceNote') or '')
        items.append(p['name'] + price)
    s2 = '卖：' + '、'.join(items) if items else ''
    tail = []
    if d.get('hoursText'):
        tail.append('出摊时间：' + d['hoursText'])
    if d.get('payment'):
        tail.append('付款：' + '、'.join(d['payment']))
    if d.get('notes'):
        tail.append('须知：' + '；'.join(d['notes']))
    s3 = '；'.join(tail)
    return [s1[:300], s2[:300], s3[:300]]


def build_from_material(material, use_ai=True):
    """导入的资料（纯文本）→ (草稿, 问题清单, 元信息)。核对和红线都拿资料原文逐项对照。"""
    material = soft(material).strip()[:20000]
    started = time.time()
    meta = {'source': 'rule', 'model': None, 'aiError': None, 'import': True}
    lines = [ln.strip() for ln in material.splitlines() if ln.strip()]
    try:
        base = rule_extract(lines[:80] or [material])
    except Exception:  # noqa: BLE001 — 规则兜底失败也不影响 AI 路径
        base = {'shopName': '我的小摊', 'shopNameSuggested': True, 'owner': '', 'category': '生活杂货',
                'intro': '', 'stallNo': '', 'products': [], 'hours': [], 'payment': [], 'notes': [], 'faq': []}
    draft = base
    if use_ai and ai.configured():
        user = '摊主提供的店铺资料（从文件导入，原文如下）：\n' + material
        try:
            data, model = ai.chat_json(IMPORT_SYSTEM, user, max_tokens=3000, timeout=60)
            draft = _from_ai(data, base)
            meta.update(source='ai', model=model)
        except ai.AIError as e:
            meta['aiError'] = str(e)
    draft, issues = verify(draft, [material])
    finalize(draft)
    meta['ms'] = int((time.time() - started) * 1000)
    return draft, issues, meta


def review(shop):
    """上线前再查一遍摊主亲手改过的字：只拦绝对化和夸大说法（摊主自己补充的事实算数）。"""
    issues = []
    fields = [('shopName', shop.get('shopName', '')), ('intro', shop.get('intro', ''))]
    for i, p in enumerate(shop.get('products', [])):
        fields += [(f'products.{i}.name', p.get('name', '')), (f'products.{i}.desc', p.get('desc', '')),
                   (f'products.{i}.deal', p.get('deal', ''))]
    fields += [(f'notes.{i}', n) for i, n in enumerate(shop.get('notes', []))]
    fields += [(f'faq.{i}', f.get('a', '')) for i, f in enumerate(shop.get('faq', []))]
    for field, text in fields:
        hits = redline.check(text, absolute_only=True)
        if hits:
            words, reason = redline.describe(hits)
            issues.append({'level': 'block', 'field': field, 'text': f'{words}{reason}，改成平实说法后才能上线'})
    return issues
