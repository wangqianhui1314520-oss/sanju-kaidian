"""v2：三端账号、多市集、商户自定义、经营闭环。

在 v1 零依赖基础上扩展。本机请求（127.0.0.1）保持免登录全权限，兼容比赛版与现场盒子；
远程请求按会话区分运营方（admin）/摊主（owner）/顾客（guest）。
数据仍是 JSON 文件，落在 store.DATA 下，随测试临时目录切换。
"""
import hashlib
import json
import re
import secrets
import time
from datetime import timedelta

import extract
import redline
import store
import textutil

PALETTES = tuple(extract.THEMES.values())
FONTS = ('sans', 'hand', 'serif')
RADII = ('soft', 'sharp')
LAYOUT_TYPES = ('hero', 'facts', 'products', 'ask', 'share', 'said', 'text', 'booking', 'stamp')
DEFAULT_LAYOUT = [{'type': t} for t in ('hero', 'facts', 'products', 'ask', 'share', 'said')]
SESSION_TTL = 7 * 86400
STAMP_REWARD = 6


def _p(name):
    return store.DATA / name


def _load(name, default):
    try:
        return json.loads(_p(name).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return default


def _save(name, data):
    store._atomic_write(_p(name), json.dumps(data, ensure_ascii=False))


# ---------- 市集 ----------

def markets():
    d = _load('markets.json', None)
    if not d:
        d = {'markets': [{'id': 'lihuangpi-opc', 'name': extract.MARKET, 'place': '黎黄陂路',
                          'modules': {'booking': True, 'stamp': True}, 'themeDefault': ''}]}
        _save('markets.json', d)
    return d['markets']


def market(mid):
    return next((m for m in markets() if m['id'] == mid), markets()[0])


def save_market(mid, patch):
    d = _load('markets.json', {'markets': markets()})
    m = next((x for x in d['markets'] if x['id'] == mid), None)
    if not m:
        return None
    if textutil.soft(patch.get('name', '')).strip():
        m['name'] = textutil.soft(patch['name']).strip()[:24]
    if isinstance(patch.get('modules'), dict):
        m['modules'] = {k: bool(patch['modules'].get(k, True)) for k in ('booking', 'stamp')}
    if patch.get('themeDefault') in PALETTES or patch.get('themeDefault') == '':
        m['themeDefault'] = patch['themeDefault']
    _save('markets.json', d)
    return m


def add_market(name, place):
    name = textutil.soft(name).strip()[:24]
    if not name:
        return None
    d = _load('markets.json', {'markets': markets()})
    mid = 'mkt-' + secrets.token_hex(3)
    d['markets'].append({'id': mid, 'name': name, 'place': textutil.soft(place or '').strip()[:24],
                         'modules': {'booking': True, 'stamp': True}, 'themeDefault': ''})
    _save('markets.json', d)
    return mid


# ---------- 账号与会话 ----------

def _hash(password, salt):
    return hashlib.sha256((salt + password).encode('utf-8')).hexdigest()


def users():
    return _load('users.json', {'users': []})['users']


def _save_users(us):
    _save('users.json', {'users': us})


def ensure_admin():
    """首次运行生成运营方账号，初始密码写在本机 data/.admin_pass（不进交付包）。"""
    us = users()
    if any(u['role'] == 'admin' for u in us):
        return None
    pw = secrets.token_urlsafe(9)
    salt = secrets.token_hex(8)
    us.append({'id': 'admin', 'name': '市集运营方', 'phone': 'admin', 'role': 'admin',
               'marketId': markets()[0]['id'], 'salt': salt, 'pass': _hash(pw, salt),
               'createdAt': store.now_bj().isoformat(timespec='seconds')})
    _save_users(us)
    _p('.admin_pass').write_text(pw + '\n', encoding='utf-8')
    return pw


def find_user(phone):
    return next((u for u in users() if u['phone'] == phone), None)


def add_owner(name, phone, market_id=None):
    name = textutil.soft(name).strip()[:12]
    phone = textutil.soft(phone).strip()[:20]
    if not name or not phone or find_user(phone):
        return None
    pw = secrets.token_urlsafe(6)
    salt = secrets.token_hex(8)
    us = users()
    uid = 'u-' + secrets.token_hex(3)
    us.append({'id': uid, 'name': name, 'phone': phone, 'role': 'owner',
               'marketId': market_id or markets()[0]['id'], 'salt': salt, 'pass': _hash(pw, salt),
               'createdAt': store.now_bj().isoformat(timespec='seconds')})
    _save_users(us)
    return {'id': uid, 'name': name, 'phone': phone, 'password': pw}


def remove_owner(uid):
    us = [u for u in users() if not (u['id'] == uid and u['role'] == 'owner')]
    _save_users(us)


def login(phone, password):
    u = find_user(textutil.soft(phone).strip())
    if not u or not secrets.compare_digest(u['pass'], _hash(password or '', u['salt'])):
        return None
    token = secrets.token_urlsafe(24)
    ss = _load('sessions.json', {})
    now = time.time()
    ss = {k: v for k, v in ss.items() if v.get('exp', 0) > now}
    ss[token] = {'userId': u['id'], 'role': u['role'], 'name': u['name'], 'exp': now + SESSION_TTL}
    _save('sessions.json', ss)
    return token, u


def logout(token):
    ss = _load('sessions.json', {})
    ss.pop(token, None)
    _save('sessions.json', ss)


def actor(handler):
    """本机=local 全权限；远程按会话 cookie 定角色。"""
    cookie = handler.headers.get('Cookie', '') or ''
    m = re.search(r'santou_sess=([A-Za-z0-9_\-]+)', cookie)
    if m:
        s = _load('sessions.json', {}).get(m.group(1))
        if s and s.get('exp', 0) > time.time():
            return {'role': s['role'], 'userId': s['userId'], 'name': s.get('name', ''), 'token': m.group(1)}
    if handler.is_owner():
        return {'role': 'local', 'userId': None, 'name': '本机摊主', 'token': None}
    return {'role': 'guest', 'userId': None, 'name': '', 'token': None}


def is_admin(a):
    return a['role'] in ('admin', 'local')


def can_manage(a, shop):
    return is_admin(a) or (a['role'] == 'owner' and shop.get('ownerId') == a['userId'])


# ---------- 自定义：主题 / 版面 / 知识 ----------

def clean_theme(t):
    t = t or {}
    out = {}
    if t.get('palette') in PALETTES:
        out['palette'] = t['palette']
    if t.get('font') in FONTS:
        out['font'] = t['font']
    if t.get('radius') in RADII:
        out['radius'] = t['radius']
    return out


def clean_layout(layout, shop):
    """只接受已知块类型；text 块过红线；按市集模块白名单过滤 booking/stamp。"""
    mods = market(shop.get('marketId')).get('modules', {})
    out, seen = [], set()
    for b in layout or []:
        t = b.get('type')
        if t not in LAYOUT_TYPES or t in seen:
            continue
        if t in ('booking', 'stamp') and not mods.get(t, True):
            continue
        item = {'type': t}
        if t == 'text':
            text = textutil.soft(b.get('text', '')).strip()[:120]
            if redline.check(text, absolute_only=True):
                continue
            item['text'] = text
        seen.add(t)
        out.append(item)
    return out or [dict(b) for b in DEFAULT_LAYOUT]


def clean_knowledge(items):
    out = []
    for f in items or []:
        q = textutil.soft(f.get('q', '')).strip()[:40]
        a = textutil.soft(f.get('a', '')).strip()[:120]
        if not q or not a or redline.check(a, absolute_only=True):
            continue
        if not re.search(r'[？?]$', q):
            q += '？'
        if not re.search(r'[。！!？?]$', a):
            a += '。'
        out.append({'q': q, 'a': a, 'by': 'owner'})
        if len(out) >= 50:
            break
    return out


# ---------- 可信溯源 ----------

def verified_stamp(shop, by):
    return {'at': store.now_bj().isoformat(timespec='seconds'), 'by': by,
            'source': (shop.get('source') or {}).get('source', 'rule')}


def trace_view(shop):
    return {'id': shop['id'], 'shopName': shop['shopName'], 'owner': shop.get('owner', ''),
            'sentences': shop.get('sentences', []), 'verified': shop.get('verified'),
            'source': shop.get('source', {}), 'redlineLog': shop.get('redlineLog', {}),
            'products': [{'name': p['name'], 'price': p.get('price'), 'quote': p.get('quote', '')}
                         for p in shop.get('products', [])]}


# ---------- 出摊日历 ----------

_BYDAY = {1: 'MO', 2: 'TU', 3: 'WE', 4: 'TH', 5: 'FR', 6: 'SA', 7: 'SU'}


def calendar_ics(shop, base_url):
    now = store.now_bj()
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//santou//v2//CN', 'CALSCALE:GREGORIAN',
             'X-WR-CALNAME:' + shop['shopName'] + ' 出摊']
    for i, s in enumerate(shop.get('hours') or []):
        days = s.get('days') or list(range(1, 8))
        byday = ','.join(_BYDAY[d] for d in days)
        # 以本周该日为起点生成一个每周重复事件
        d0 = now.date() - timedelta(days=now.isoweekday() - days[0])
        sh, sm = s['start'].split(':')
        eh, em = s['end'].split(':')
        dtstart = f'{d0:%Y%m%d}T{sh}{sm}00'
        dtend = f'{d0:%Y%m%d}T{eh}{em}00'
        lines += ['BEGIN:VEVENT', f'UID:{shop["id"]}-{i}@santou',
                  f'DTSTAMP:{now:%Y%m%dT%H%M%S}', f'DTSTART;TZID=Asia/Shanghai:{dtstart}',
                  f'DTEND;TZID=Asia/Shanghai:{dtend}', f'RRULE:FREQ=WEEKLY;BYDAY={byday}',
                  'SUMMARY:' + shop['shopName'] + ' 出摊',
                  'LOCATION:' + (shop.get('stall') or extract.MARKET),
                  'URL:' + base_url + '/s/' + shop['id'], 'END:VEVENT']
    lines.append('END:VCALENDAR')
    return '\r\n'.join(lines) + '\r\n'


def subscribe(shop, contact):
    contact = textutil.soft(contact or '').strip()[:40]
    subs = shop.get('subscribers', [])
    if contact and not any(x['contact'] == contact for x in subs):
        subs.append({'contact': contact, 'at': store.now_bj().isoformat(timespec='seconds')})
        shop['subscribers'] = subs[-200:]
        store.save(shop)
    return len(shop.get('subscribers', []))


# ---------- 留货单 ----------

def reservations(sid):
    return _load('reservations.json', {}).get(sid, [])


def _save_reservations(sid, rows):
    d = _load('reservations.json', {})
    d[sid] = rows[-200:]
    _save('reservations.json', d)


def add_reservation(shop, body):
    name = textutil.soft(body.get('product', '')).strip()[:24]
    prod = next((p for p in shop.get('products', []) if p['name'] == name), None)
    if not prod:
        return None, '请选择在售商品'
    try:
        qty = int(body.get('qty', 1))
    except (TypeError, ValueError):
        qty = 1
    qty = max(1, min(20, qty))
    pickup = textutil.soft(body.get('pickup', '')).strip()[:40]
    contact = textutil.soft(body.get('contact', '')).strip()[:40]
    if not pickup or not contact:
        return None, '请填写取货时间和联系方式'
    rows = reservations(shop['id'])
    rid = 'r-' + secrets.token_hex(3)
    rows.append({'id': rid, 'product': name, 'qty': qty, 'pickup': pickup, 'contact': contact,
                 'status': 'pending', 'createdAt': store.now_bj().isoformat(timespec='seconds')})
    _save_reservations(shop['id'], rows)
    return rid, ''


def set_reservation(sid, rid, action):
    rows = reservations(sid)
    r = next((x for x in rows if x['id'] == rid), None)
    if not r or action not in ('confirm', 'done', 'cancel'):
        return None
    r['status'] = {'confirm': 'confirmed', 'done': 'done', 'cancel': 'cancelled'}[action]
    _save_reservations(sid, rows)
    return r


# ---------- 集章 ----------

def _stamps():
    return _load('stamps.json', {})


def stamp_card(sid, code):
    code = re.sub(r'\D', '', code or '')[:6]
    if not code:
        return None
    d = _stamps()
    shop = d.setdefault(sid, {'reward': STAMP_REWARD, 'cards': {}})
    card = shop['cards'].setdefault(code, {'count': 0, 'updatedAt': ''})
    _save('stamps.json', d)
    return {'code': code, 'count': card['count'], 'reward': shop['reward']}


def stamp_confirm(sid, code):
    code = re.sub(r'\D', '', code or '')[:6]
    d = _stamps()
    shop = d.get(sid)
    if not shop or code not in shop['cards']:
        return None
    card = shop['cards'][code]
    card['count'] = min(shop['reward'], card['count'] + 1)
    card['updatedAt'] = store.now_bj().isoformat(timespec='seconds')
    _save('stamps.json', d)
    return {'code': code, 'count': card['count'], 'reward': shop['reward']}


# ---------- 经营洞察：未答问题聚类 ----------

_CLUSTERS = (('price', r'多少钱|价格|几块|价钱|怎么卖|多少', '价格'),
             ('hours', r'几点|什么时候|啥时候|时间|出摊|营业|开门|收摊|周[一二三四五六日天]', '出摊时间'),
             ('payment', r'付款|支付|付钱|微信|支付宝|现金|扫码|刷卡', '付款方式'),
             ('delivery', r'送货|配送|快递|邮寄|外卖|送到|发货', '配送邮寄'),
             ('custom', r'预订|预定|定制|订做|刻字|定做', '预订定制'),
             ('location', r'在哪|哪里|位置|地址|摊位|怎么走', '摊位位置'))


def clusters(questions):
    buckets = {k: {'topic': k, 'label': lab, 'count': 0, 'examples': []} for k, _, lab in _CLUSTERS}
    other = {'topic': 'other', 'label': '其他', 'count': 0, 'examples': []}
    for q in questions:
        text = q.get('q', '')
        hit = next((k for k, pat, _ in _CLUSTERS if re.search(pat, text)), None)
        b = buckets[hit] if hit else other
        b['count'] += 1
        if len(b['examples']) < 3 and text not in b['examples']:
            b['examples'].append(text)
    out = [b for b in list(buckets.values()) + [other] if b['count']]
    out.sort(key=lambda x: -x['count'])
    return out


def shop_questions(sid, limit=500):
    return store.questions(sid, limit)


# ---------- 管理台总览 ----------

def admin_overview(base_url):
    shops = store.all_shops()
    by = {'online': 0, 'draft': 0, 'offline': 0}
    views = questions = 0
    allq = []
    for s in shops:
        by[s.get('status', 'draft')] = by.get(s.get('status', 'draft'), 0) + 1
        views += store.views(s['id'])
        qs = store.questions(s['id'], 500)
        questions += len(qs)
        allq += [q for q in qs if not q.get('known')]
    return {'markets': markets(), 'owners': [u for u in users() if u['role'] == 'owner'],
            'shops': {'total': len(shops), **by}, 'views': views, 'questions': questions,
            'unansweredClusters': clusters(allq),
            'shopList': [{'id': s['id'], 'shopName': s['shopName'], 'owner': s.get('owner', ''),
                          'ownerId': s.get('ownerId'), 'status': s.get('status'), 'sample': s.get('sample', False),
                          'verified': bool(s.get('verified')), 'marketId': s.get('marketId'),
                          'views': store.views(s['id'])} for s in shops]}