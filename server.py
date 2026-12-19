"""三句开店 · 本机服务。

摊主（本机 127.0.0.1）可以开店、改店、上线；顾客（手机扫码）只能看已上线的店、问店铺智能体。
python -B -X utf8 server.py --open          只在本机打开
python -B -X utf8 server.py --lan --open    同一 Wi-Fi 下的手机也能扫码打开
"""
import argparse
import base64
import json
import re
import socket
import threading
import time
import webbrowser
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import agent
import ai
import docimport
import extract
import redline
import store
import v2
from textutil import soft, strip_punct

ROOT = Path(__file__).resolve().parent
WEB = ROOT / 'web'
VERSION = '3.0.0'
TYPES = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
         '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
         '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8',
         '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon'}
CSP = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; "
       "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'")
SHOP_PATH = re.compile(r'^/api/shop/([a-z0-9-]{4,32})(?:/([a-z]+))?$')
PAGE_PATH = re.compile(r'^/s/([a-z0-9-]{4,32})/?$')
CFG = {'port': 8830, 'lan': False}
_rate = defaultdict(deque)
_views = {}
_rate_lock = threading.Lock()
_art_pool = ThreadPoolExecutor(4)


class Error(Exception):
    def __init__(self, status, message, extra=None):
        super().__init__(message)
        self.status, self.message, self.extra = status, message, extra or {}


def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))  # 不发包，只为取本机局域网地址
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return '127.0.0.1'


def share_base():
    pub = ai.config().get('PUBLIC_BASE_URL', '').strip().rstrip('/')
    if pub.startswith(('http://', 'https://')):
        return pub
    host = lan_ip() if CFG['lan'] else '127.0.0.1'
    return f"http://{host}:{CFG['port']}"


def now_ms():
    return int(time.time() * 1000)


def allow_origin():
    """前后端分离部署时，允许前端所在源跨源调接口；在 .env 里配 SANTOU_ALLOW_ORIGIN（留空=只允许同源）。"""
    return (ai.config().get('SANTOU_ALLOW_ORIGIN', '') or '').strip().rstrip('/')


def csp():
    """跨源部署时把前端地址加进 connect-src，否则浏览器会拦掉接口请求。"""
    extra = allow_origin()
    return CSP.replace("connect-src 'self'", f"connect-src 'self' {extra}") if extra else CSP


# ---------- 对外数据 ----------

PUBLIC_PRODUCT = ('name', 'price', 'unit', 'priceNote', 'deal', 'desc', 'emoji', 'image', 'imageAI')


def public_view(shop):
    return {
        'id': shop['id'], 'shopName': shop['shopName'], 'owner': shop.get('owner', ''),
        'category': shop['category'], 'theme': shop.get('theme', 'slate'), 'intro': shop.get('intro', ''),
        'stall': shop.get('stall', ''), 'hours': shop.get('hours', []), 'hoursText': shop.get('hoursText', ''),
        'payment': shop.get('payment', []), 'notes': shop.get('notes', []),
        'products': [{k: p.get(k) for k in PUBLIC_PRODUCT} for p in shop.get('products', [])],
        'faq': [{'q': f['q'], 'a': f['a']} for f in shop.get('faq', [])][:8],
        'banner': shop.get('banner'), 'bannerAI': shop.get('bannerAI', False),
        'sample': shop.get('sample', False), 'status': shop.get('status'),
        'open': store.open_status(shop), 'sentences': shop.get('sentences', []),
        'timing': shop.get('timing'), 'publishedAt': shop.get('publishedAt'),
        'shareUrl': f"{share_base()}/s/{shop['id']}",
        'layout': shop.get('layout') or v2.DEFAULT_LAYOUT,
        'themeOverride': shop.get('themeOverride', {}), 'verified': shop.get('verified'),
        'marketName': shop.get('marketName', ''), 'modules': v2.market(shop.get('marketId')).get('modules', {}),
        'subscribers': len(shop.get('subscribers', [])), 'stampReward': v2.STAMP_REWARD,
        'aiInfo': {'source': (shop.get('source') or {}).get('source', 'rule'),
                   'text': (shop.get('source') or {}).get('model'),
                   'image': shop.get('artModel')},
    }


def unanswered(shop, records):
    out = []
    for r in records:
        if r.get('known'):
            continue
        if any(extract.similar(r['q'], f['q'], 0.7) for f in shop.get('faq', [])):
            continue
        if not any(extract.similar(r['q'], o['q'], 0.8) for o in out):
            out.append({'q': r['q'], 'at': r['at']})
    return out[-10:]


def owner_view(shop):
    v = public_view(shop)
    records = store.questions(shop['id'])
    v.update({
        'products': shop.get('products', []), 'faq': shop.get('faq', []),
        'shopNameSuggested': shop.get('shopNameSuggested', False), 'stallNo': shop.get('stallNo', ''),
        'issues': shop.get('issues', []), 'blocks': extract.review(shop), 'source': shop.get('source', {}),
        'createdAt': shop.get('createdAt'), 'startedAt': shop.get('startedAt'),
        'stats': {'views': store.views(shop['id']), 'questions': len(records),
                  'unknown': sum(1 for r in records if not r.get('known'))},
        'unanswered': unanswered(shop, records),
        'recent': [{'q': r['q'], 'a': r['a'], 'known': r['known'], 'source': r.get('source'), 'at': r['at']}
                   for r in records[-6:]][::-1],
        'knowledge': shop.get('knowledge', []), 'layout': shop.get('layout') or v2.DEFAULT_LAYOUT,
        'themeOverride': shop.get('themeOverride', {}), 'marketId': shop.get('marketId'),
        'ownerId': shop.get('ownerId'), 'marketName': shop.get('marketName', ''),
        'reservations': v2.reservations(shop['id']),
        'insight': v2.clusters([q for q in records if not q.get('known')]),
    })
    return v


def market_card(shop):
    prices = [p['price'] for p in shop.get('products', []) if p.get('price') is not None]
    return {'id': shop['id'], 'shopName': shop['shopName'], 'owner': shop.get('owner', ''),
            'category': shop['category'], 'theme': shop.get('theme', 'slate'), 'intro': shop.get('intro', ''),
            'banner': shop.get('banner'), 'open': store.open_status(shop), 'sample': shop.get('sample', False),
            'hoursText': shop.get('hoursText', ''),
            'top': [{'name': p['name'], 'price': p.get('price'), 'unit': p.get('unit', ''), 'emoji': p.get('emoji'),
                     'priceNote': p.get('priceNote', '')} for p in shop.get('products', [])[:3]],
            'priceRange': [min(prices), max(prices)] if prices else None,
            'count': len(shop.get('products', []))}


# ---------- 摊主修改 ----------

def _clip(value, limit):
    return strip_punct(soft(str(value or '')).replace('\n', ' '))[:limit]


def _hhmm(v):
    m = re.match(r'^(\d{1,2}):(\d{2})$', str(v or '').strip())
    if not m or int(m.group(1)) > 24 or int(m.group(2)) > 59:
        return None
    return '%02d:%02d' % (int(m.group(1)) % 24, int(m.group(2)))


def apply_edit(shop, body):
    if 'shopName' in body:
        shop['shopName'] = _clip(body['shopName'], 16) or shop['shopName']
        shop['shopNameSuggested'] = False
    if 'owner' in body:
        shop['owner'] = _clip(body['owner'], 8)
    if body.get('category') in extract.CATEGORIES:
        shop['category'] = body['category']
    if 'intro' in body:
        shop['intro'] = _clip(body['intro'], 80)
        if shop['intro'] and not re.search(r'[。！？]$', shop['intro']):
            shop['intro'] += '。'
    if 'stallNo' in body:
        shop['stallNo'] = re.sub(r'\D', '', str(body['stallNo']))[:4]
    if isinstance(body.get('hours'), list):
        segs = []
        for s in body['hours'][:4]:
            if not isinstance(s, dict):
                continue
            a, b = _hhmm(s.get('start')), _hhmm(s.get('end'))
            days = s.get('days')
            days = sorted({int(d) for d in days if str(d).isdigit() and 1 <= int(d) <= 7}) if isinstance(days, list) else None
            if a and b and a != b:
                segs.append({'days': days or None, 'start': a, 'end': b})
        shop['hours'] = segs
    if isinstance(body.get('payment'), list):
        shop['payment'] = [p for p in body['payment'] if p in dict(extract.PAYMENTS)]
    if isinstance(body.get('notes'), list):
        shop['notes'] = [n for n in (_clip(n, 30) for n in body['notes'][:6]) if n]
    if isinstance(body.get('products'), list):
        old = {p['name']: p for p in shop.get('products', [])}
        prods = []
        for p in body['products'][:12]:
            if not isinstance(p, dict) or not _clip(p.get('name'), 16):
                continue
            name = _clip(p.get('name'), 16)
            try:
                price = float(p['price']) if p.get('price') not in (None, '') else None
                price = price if price is None or 0 < price < 100000 else None
            except (TypeError, ValueError):
                price = None
            image = p.get('image') if isinstance(p.get('image'), str) else None
            if image and not (store.IMG_RE.match(image) and image.startswith(shop['id'] + '-')
                              and (store.IMAGES / image).exists()):
                image = None
            prev = old.get(name, {})
            prods.append({'name': name, 'price': price, 'unit': _clip(p.get('unit'), 2),
                          'priceNote': '起' if p.get('priceNote') == '起' else '', 'deal': _clip(p.get('deal'), 30),
                          'desc': _clip(p.get('desc'), 40), 'quote': prev.get('quote', p.get('quote', '')),
                          'emoji': extract.emoji_for(name), 'image': image,
                          'imageAI': bool(p.get('imageAI')) if image else False})
        shop['products'] = prods
    if isinstance(body.get('faq'), list):
        faq = []
        for f in body['faq'][:12]:
            if isinstance(f, dict) and _clip(f.get('q'), 30) and _clip(f.get('a'), 90):
                faq.append({'q': _clip(f['q'], 30), 'a': _clip(f['a'], 90), **({'by': 'owner'} if f.get('by') == 'owner' else {})})
        shop['faq'] = faq
    tov = v2.clean_theme(body.get('themeOverride', shop.get('themeOverride')))
    shop['themeOverride'] = tov
    shop['theme'] = tov.get('palette') or extract.THEMES.get(shop['category'], 'slate')
    mkt = v2.market(shop.get('marketId'))
    shop['marketName'] = mkt['name']
    shop['stall'] = mkt['name'] + (f" · {shop['stallNo']} 号摊位" if shop.get('stallNo') else '')
    shop['hoursText'] = store.hours_text(shop['hours'])
    shop['redlineLog'] = {'issues': shop.get('issues', []), 'blocks': extract.review(shop)}
    return shop


def art_prompt(shop, product=None):
    # 明确要“插画、不是照片”：AI 图只作示意，不能让顾客误以为是实拍。
    if product is None:
        goods = '、'.join(p['name'] for p in shop['products'][:3])
        return ("温暖的手绘绘本插画风格，明显是插画、不是照片。画面：武汉黎黄陂路老街的周末市集，"
                f"一个{shop['category']}小摊，木桌上摆着{goods}，红砖老洋房和梧桐树，傍晚暖光，温馨热闹，"
                "宽幅构图，画面里不要招牌、横幅、标签和任何文字，远处行人只画小小的背影、不画脸")
    desc = f"，{product['desc']}" if product.get('desc') else ''
    return (f"手绘水彩风格的商品插画，线条清晰、留白干净，明显是插画而不是照片。画面：{product['name']}{desc}，"
            "放在市集木桌上，浅色背景，主体居中，无文字，无人物")


def _drop_image(shop, name):
    """换图时删掉本店的旧图文件，避免越积越多。"""
    if name and store.IMG_RE.match(name) and name.startswith(shop['id'] + '-'):
        try:
            (store.IMAGES / name).unlink()
        except OSError:
            pass


def make_art(shop, targets, banner):
    jobs = []
    if banner:
        jobs.append(('banner', art_prompt(shop)))
    for i in targets:
        if 0 <= i < len(shop['products']):
            jobs.append((i, art_prompt(shop, shop['products'][i])))
    started = time.time()

    def run(job):
        slot, prompt = job
        try:
            data, model = ai.image(prompt)
            ext = 'png' if data[:4] == b'\x89PNG' else 'webp' if data[:4] == b'RIFF' else 'jpg'
            name = store.save_image(shop['id'], 'b' if slot == 'banner' else f'p{slot}', data, ext)
            return slot, name, model, None
        except ai.AIError as e:
            return slot, None, None, str(e)

    results = list(_art_pool.map(run, jobs))
    fresh = store.get(shop['id']) or shop
    done, failed, model = 0, [], None
    for slot, name, m, err in results:
        if not name:
            failed.append({'slot': slot, 'error': err})
            continue
        model, done = m, done + 1
        if slot == 'banner':
            _drop_image(fresh, fresh.get('banner'))
            fresh['banner'], fresh['bannerAI'] = name, True
        elif slot < len(fresh['products']):
            _drop_image(fresh, fresh['products'][slot].get('image'))
            fresh['products'][slot]['image'] = name
            fresh['products'][slot]['imageAI'] = True
    if model:
        fresh['artModel'] = model  # 记下配图模型，溯源页和店铺页要如实标注
    store.save(fresh)
    return fresh, {'generated': done, 'failed': failed, 'model': model, 'ms': int((time.time() - started) * 1000)}


# ---------- HTTP ----------

class Handler(BaseHTTPRequestHandler):
    server_version = 'SantouKaidian/' + VERSION
    sys_version = ''

    def log_message(self, *args):  # 不记录路径、问题原文和访客地址
        pass

    # 基础收发
    def _headers(self, status, ctype, length, cache='no-store'):
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(length))
        self.send_header('Cache-Control', cache)
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy', csp())
        self.send_header('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)')
        self._cors()
        if getattr(self, '_cookie', None):
            self.send_header('Set-Cookie', self._cookie)
        self.end_headers()

    def _cors(self):
        """只在配置了 SANTOU_ALLOW_ORIGIN 且来源匹配时放行，默认仍然只允许同源。"""
        allow, origin = allow_origin(), (self.headers.get('Origin') or '').rstrip('/')
        if not allow or not origin or (allow != '*' and origin != allow):
            return
        self.send_header('Access-Control-Allow-Origin', '*' if allow == '*' else origin)
        self.send_header('Vary', 'Origin')
        if allow != '*':
            self.send_header('Access-Control-Allow-Credentials', 'true')

    def _sess_cookie(self, token, max_age):
        attrs = f'santou_sess={token}; Path=/; HttpOnly; Max-Age={max_age}'
        if allow_origin() and (self.headers.get('X-Forwarded-Proto') or '').lower() == 'https':
            return attrs + '; SameSite=None; Secure'  # 跨源带会话必须 HTTPS
        return attrs + '; SameSite=Lax'

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Santou')
        self.send_header('Access-Control-Max-Age', '600')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def send_json(self, status, obj):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self._headers(status, 'application/json; charset=utf-8', len(body))
        self.wfile.write(body)

    def send_file(self, path, cache='no-cache', status=200):
        try:
            data = path.read_bytes()
        except OSError:
            return self.not_found()
        self._headers(status, TYPES.get(path.suffix.lower(), 'application/octet-stream'), len(data), cache)
        self.wfile.write(data)

    def not_found(self):
        if self.path.startswith('/api/'):
            return self.send_json(404, {'error': '没有找到'})
        return self.send_file(WEB / '404.html', status=404)

    def redirect(self, where):
        self.send_response(302)
        self.send_header('Location', where)
        self.send_header('Content-Length', '0')
        self.end_headers()

    def is_owner(self):
        host = (self.headers.get('Host') or '').rsplit(':', 1)[0].strip('[]').lower()
        return self.client_address[0] in ('127.0.0.1', '::1') and host in ('127.0.0.1', 'localhost', '::1')

    def need_owner(self):
        if not self.is_owner():
            raise Error(403, '只有摊主本机可以操作')

    def actor(self):
        if getattr(self, '_actor', None) is None:
            self._actor = v2.actor(self)
        return self._actor

    def is_staff(self):
        return self.actor()['role'] in ('local', 'admin', 'owner')

    def need_staff(self):
        if not self.is_staff():
            raise Error(403, '请先登录摊主或运营方账号')

    def can_manage(self, shop):
        return v2.can_manage(self.actor(), shop)

    def send_raw(self, status, body, ctype, cache='no-store'):
        data = body.encode('utf-8') if isinstance(body, str) else body
        self._headers(status, ctype, len(data), cache)
        self.wfile.write(data)

    def _rate_guest(self):
        if self.is_owner():
            return
        ip, now = self.client_address[0], time.time()
        with _rate_lock:
            dq = _rate[ip]
            while dq and now - dq[0] > 3600:
                dq.popleft()
            if len(dq) >= 60 or sum(1 for t in dq if now - t < 60) >= 8:
                raise Error(429, '操作太快啦，稍等一会儿')
            dq.append(now)

    def body(self, limit=64 * 1024):
        if self.headers.get('X-Santou') != '1':
            raise Error(403, '请求来源不对')
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = 0
        if n > limit:
            raise Error(413, '内容太大')
        raw = self.rfile.read(n) if n else b'{}'
        try:
            data = json.loads(raw.decode('utf-8'))
        except (UnicodeDecodeError, ValueError):
            raise Error(400, '格式不对')
        if not isinstance(data, dict):
            raise Error(400, '格式不对')
        return data

    def shop_or_404(self, sid, owner_ok=True):
        shop = store.get(sid)
        if not shop or (shop.get('status') != 'online' and not (owner_ok and self.can_manage(shop))):
            raise Error(404, '这家店不存在或还没上线')
        return shop

    def handle_error(self, fn):
        try:
            fn()
        except Error as e:
            self.send_json(e.status, {'error': e.message, **e.extra})
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    # GET
    def do_GET(self):
        self.handle_error(self._get)

    def _get(self):
        self._cookie = None
        self._actor = None
        url = urlsplit(self.path)
        path = url.path
        if path == '/':
            return self.send_file(WEB / 'index.html')  # 远程访客看到登录门槛，摊主/运营方在此登录
        if path in ('/market', '/market/'):
            return self.send_file(WEB / 'market.html')
        if path in ('/admin', '/admin/'):
            return self.send_file(WEB / 'admin.html')
        m = PAGE_PATH.match(path)
        if m:
            shop = store.get(m.group(1))
            if not shop or (shop.get('status') != 'online' and not self.is_staff()):
                return self.not_found()
            return self.send_file(WEB / 'shop.html')
        mt = re.match(r'^/s/([a-z0-9-]{4,32})/trace$', path)
        if mt:
            shop = store.get(mt.group(1))
            if not shop or (shop.get('status') != 'online' and not self.is_staff()):
                return self.not_found()
            return self.send_file(WEB / 'trace.html')
        mc = re.match(r'^/s/([a-z0-9-]{4,32})/calendar\.ics$', path)
        if mc:
            shop = store.get(mc.group(1))
            if not shop or shop.get('status') != 'online':
                return self.not_found()
            return self.send_raw(200, v2.calendar_ics(shop, share_base()), 'text/calendar; charset=utf-8')
        if path == '/favicon.ico':
            return self.send_file(WEB / 'favicon.svg', 'max-age=86400')
        if path.startswith('/assets/'):
            rel = path[len('/assets/'):]
            target = (WEB / rel).resolve()
            if (WEB.resolve() in target.parents and target.suffix.lower() in TYPES and target.is_file()
                    and not target.name.endswith('.html')):
                return self.send_file(target)
            return self.not_found()
        if path.startswith('/img/'):
            name = path[len('/img/'):]
            if store.IMG_RE.match(name) and (store.IMAGES / name).is_file():
                return self.send_file(store.IMAGES / name, 'max-age=604800')
            return self.not_found()
        if path == '/api/status':
            return self.send_json(200, {'ai': ai.status(), 'shareBase': share_base(), 'lan': CFG['lan'],
                                        'owner': self.is_owner(), 'role': self.actor()['role'],
                                        'market': v2.markets()[0]['name'], 'version': VERSION,
                                        'categories': extract.CATEGORIES, 'payments': [p for p, _ in extract.PAYMENTS],
                                        'now': now_ms()})
        if path == '/api/market':
            shops = [market_card(s) for s in store.all_shops() if s.get('status') == 'online']
            return self.send_json(200, {'market': v2.markets()[0]['name'], 'shops': shops,
                                        'shareUrl': share_base() + '/market'})
        if path == '/api/auth/me':
            a = self.actor()
            return self.send_json(200, {'role': a['role'], 'name': a['name'], 'userId': a['userId']})
        if path == '/api/mine':
            self.need_staff()
            a = self.actor()
            shops = store.all_shops()
            if a['role'] == 'owner':
                shops = [s for s in shops if s.get('ownerId') == a['userId']]
            return self.send_json(200, {'shops': [owner_view(s) for s in shops]})
        if path == '/api/demo':
            self.need_staff()
            data = json.loads((store.SAMPLES / 'sentences.json').read_text(encoding='utf-8'))
            return self.send_json(200, {'demo': data['demo'], 'samples': [
                {'id': s['id'], 'sentences': s['sentences']} for s in data['shops']]})
        if path in ('/api/admin/overview', '/api/admin/markets', '/api/admin/owners'):
            if not v2.is_admin(self.actor()):
                raise Error(403, '需要运营方权限')
            if path == '/api/admin/overview':
                return self.send_json(200, v2.admin_overview(share_base()))
            if path == '/api/admin/markets':
                return self.send_json(200, {'markets': v2.markets()})
            return self.send_json(200, {'owners': [{k: u[k] for k in ('id', 'name', 'phone', 'marketId', 'createdAt')}
                                                   for u in v2.users() if u['role'] == 'owner']})
        m = SHOP_PATH.match(path)
        if m and not m.group(2):
            shop = self.shop_or_404(m.group(1))
            preview = parse_qs(url.query).get('preview') == ['1']
            return self.send_json(200, owner_view(shop) if (self.can_manage(shop) and preview) else public_view(shop))
        if m and m.group(2) == 'trace':
            data = v2.trace_view(self.shop_or_404(m.group(1)))
            st = ai.status()  # 溯源页要如实写明当前配置的模型
            data['models'] = {'configured': st['configured'], 'chat': st['model'], 'image': st['imageModel']}
            return self.send_json(200, data)
        if m and m.group(2) == 'reservations':
            shop = store.get(m.group(1))
            if not shop or not self.can_manage(shop):
                raise Error(403, '只能看自己店的留货单')
            return self.send_json(200, {'reservations': v2.reservations(m.group(1))})
        return self.not_found()

    # POST
    def do_POST(self):
        self.handle_error(self._post)

    def _post(self):
        self._cookie = None
        self._actor = None
        path = urlsplit(self.path).path
        if path == '/api/auth/login':
            body = self.body()
            res = v2.login(body.get('phone'), body.get('password'))
            if not res:
                raise Error(403, '账号或密码不对')
            token, u = res
            self._cookie = self._sess_cookie(token, v2.SESSION_TTL)
            return self.send_json(200, {'role': u['role'], 'name': u['name']})
        if path == '/api/auth/logout':
            self.body()
            a = self.actor()
            if a.get('token'):
                v2.logout(a['token'])
            self._cookie = self._sess_cookie('', 0)
            return self.send_json(200, {'ok': True})
        if path == '/api/draft':
            self.need_staff()
            body = self.body()
            raw = body.get('sentences')
            if raw is not None and not isinstance(raw, list):
                raise Error(400, 'sentences 应为字符串数组')
            sentences = [soft(str(s or '')).strip()[:300] for s in (raw or [])][:3]
            if not any(sentences):
                raise Error(400, '先说一句话吧')
            while len(sentences) < 3:
                sentences.append('')
            started = body.get('startedAt')
            started = started if isinstance(started, int) and now_ms() - 7_200_000 < started <= now_ms() else now_ms()
            draft, issues, meta = extract.build(sentences, use_ai=body.get('useAI', True) is not False)
            a = self.actor()
            mid = v2.markets()[0]['id']
            if a['userId']:
                u = next((x for x in v2.users() if x['id'] == a['userId']), None)
                if u:
                    mid = u.get('marketId') or mid
            mkt = v2.market(mid)
            shop = {**draft, 'id': store.new_id(), 'status': 'draft', 'sample': False, 'createdAt': now_ms(),
                    'startedAt': started, 'sentences': sentences, 'source': meta, 'issues': issues,
                    'banner': None, 'bannerAI': False, 'timing': None, 'publishedAt': None,
                    'ownerId': a['userId'], 'marketId': mid, 'marketName': mkt['name']}
            shop['stall'] = mkt['name'] + (f" · {shop['stallNo']} 号摊位" if shop.get('stallNo') else '')
            store.save(shop)
            return self.send_json(200, owner_view(shop))
        if path == '/api/import':
            self.need_staff()
            body = self.body(limit=30 * 1024 * 1024)
            files = body.get('files')
            if not isinstance(files, list) or not files:
                raise Error(400, '先选择要导入的文件')
            if len(files) > docimport.MAX_FILES:
                raise Error(400, f'一次最多导入 {docimport.MAX_FILES} 个文件')
            text, results = docimport.read_files(files)
            ok_files = [r for r in results if r.get('ok')]
            if not ok_files:
                reason = '；'.join(f"{r['name']}：{r.get('error') or '没读出来'}" for r in results[:3])
                raise Error(400, '没能从文件里读出文字 — ' + reason)
            started = body.get('startedAt')
            started = started if isinstance(started, int) and now_ms() - 7_200_000 < started <= now_ms() else now_ms()
            draft, issues, meta = extract.build_from_material(text, use_ai=body.get('useAI', True) is not False)
            sentences = extract.sentences_from_draft(draft)
            a = self.actor()
            mid = v2.markets()[0]['id']
            if a['userId']:
                u = next((x for x in v2.users() if x['id'] == a['userId']), None)
                if u:
                    mid = u.get('marketId') or mid
            mkt = v2.market(mid)
            meta['files'] = [{'name': r['name'], 'chars': r.get('chars', 0), 'note': r.get('note', '')} for r in ok_files]
            meta['skipped'] = [{'name': r['name'], 'error': r.get('error')} for r in results if not r.get('ok')]
            shop = {**draft, 'id': store.new_id(), 'status': 'draft', 'sample': False, 'createdAt': now_ms(),
                    'startedAt': started, 'sentences': sentences, 'source': meta, 'issues': issues,
                    'banner': None, 'bannerAI': False, 'timing': None, 'publishedAt': None,
                    'ownerId': a['userId'], 'marketId': mid, 'marketName': mkt['name']}
            shop['stall'] = mkt['name'] + (f" · {shop['stallNo']} 号摊位" if shop.get('stallNo') else '')
            store.save(shop)
            view = owner_view(shop)
            view['import'] = {'files': meta['files'], 'skipped': meta['skipped']}
            return self.send_json(200, view)
        if path == '/api/admin/owners':
            if not v2.is_admin(self.actor()):
                raise Error(403, '需要运营方权限')
            body = self.body()
            o = v2.add_owner(body.get('name'), body.get('phone'), body.get('marketId'))
            if not o:
                raise Error(400, '称呼和手机号要填，手机号不能重复')
            return self.send_json(200, o)
        if path.startswith('/api/admin/owners/'):
            if not v2.is_admin(self.actor()):
                raise Error(403, '需要运营方权限')
            self.body()
            v2.remove_owner(path.rsplit('/', 1)[1])
            return self.send_json(200, {'ok': True})
        if path == '/api/admin/markets':
            if not v2.is_admin(self.actor()):
                raise Error(403, '需要运营方权限')
            body = self.body()
            mid = v2.add_market(body.get('name'), body.get('place'))
            if not mid:
                raise Error(400, '市集名要填')
            return self.send_json(200, {'id': mid})
        if path.startswith('/api/admin/market/'):
            if not v2.is_admin(self.actor()):
                raise Error(403, '需要运营方权限')
            m = v2.save_market(path.rsplit('/', 1)[1], self.body())
            if not m:
                raise Error(404, '市集不存在')
            return self.send_json(200, m)
        if path.startswith('/api/admin/shop/'):
            if not v2.is_admin(self.actor()):
                raise Error(403, '需要运营方权限')
            sid, _, act = path[len('/api/admin/shop/'):].partition('/')
            shop = store.get(sid)
            if not shop:
                raise Error(404, '这家店不存在')
            self.body()
            if act == 'offline':
                shop['status'] = 'offline'
            elif act == 'approve':
                blocks = extract.review(shop)
                if blocks:
                    raise Error(409, '还有夸大说法没改', {'blocks': blocks})
                shop['status'], shop['publishedAt'] = 'online', shop.get('publishedAt') or now_ms()
                shop['verified'] = v2.verified_stamp(shop, 'admin')
            else:
                raise Error(404, '未知操作')
            store.save(shop)
            return self.send_json(200, owner_view(shop))
        m = SHOP_PATH.match(path)
        if not m or not m.group(2):
            return self.not_found()
        sid, action = m.group(1), m.group(2)
        if action == 'ask':
            return self.ask(sid)
        if action == 'view':
            return self.view(sid)
        if action == 'reserve':
            return self.reserve(sid)
        if action == 'stamp':
            return self.stamp(sid)
        if action == 'subscribe':
            return self.subscribe(sid)
        shop = store.get(sid)
        if not shop:
            raise Error(404, '这家店不存在')
        if not self.can_manage(shop):
            raise Error(403, '只能管理自己的店')
        if action == 'save':
            apply_edit(shop, self.body())
            store.save(shop)
            return self.send_json(200, owner_view(shop))
        if action == 'art':
            body = self.body()
            if not ai.configured():
                raise Error(503, '没有配置云端图片模型，可以上传实拍照片')
            targets = body.get('targets')
            targets = [i for i in targets if isinstance(i, int)][:12] if isinstance(targets, list) \
                else list(range(len(shop['products'])))
            shop, info = make_art(shop, targets, bool(body.get('banner', True)))
            return self.send_json(200, {**owner_view(shop), 'art': info})
        if action == 'photo':
            body = self.body(limit=8 * 1024 * 1024)
            idx = body.get('index')
            mm = re.match(r'^data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$', str(body.get('dataUrl') or ''))
            if not mm or not isinstance(idx, int) or not 0 <= idx < len(shop['products']):
                raise Error(400, '照片格式不对')
            data = base64.b64decode(mm.group(2))
            if len(data) > 6 * 1024 * 1024 or not ai._is_image(data):
                raise Error(400, '照片格式不对')
            name = store.save_image(sid, f'u{idx}', data, 'jpg' if mm.group(1) == 'jpeg' else mm.group(1))
            _drop_image(shop, shop['products'][idx].get('image'))
            shop['products'][idx]['image'], shop['products'][idx]['imageAI'] = name, False
            store.save(shop)
            return self.send_json(200, owner_view(shop))
        if action == 'publish':
            body = self.body()
            blocks = extract.review(shop)
            if blocks:
                raise Error(409, '还有夸大说法没改，改好才能上线', {'blocks': blocks})
            if body.get('confirm') is not True:
                raise Error(400, '请先勾选“内容都是我说的、没有夸大”')
            if not shop.get('products'):
                raise Error(400, '至少要有一件商品')
            first = shop.get('publishedAt') is None
            shop['status'], shop['publishedAt'] = 'online', now_ms()
            shop['verified'] = v2.verified_stamp(shop, 'admin' if v2.is_admin(self.actor()) else 'owner')
            if first and shop.get('startedAt'):
                shop['timing'] = {'seconds': max(1, round((shop['publishedAt'] - shop['startedAt']) / 1000)),
                                  'startedAt': shop['startedAt'], 'publishedAt': shop['publishedAt']}
            store.save(shop)
            return self.send_json(200, owner_view(shop))
        if action == 'offline':
            self.body()
            shop['status'] = 'offline'
            store.save(shop)
            return self.send_json(200, owner_view(shop))
        if action == 'delete':
            self.body()
            store.delete(sid)
            return self.send_json(200, {'ok': True})
        if action == 'faq':
            body = self.body()
            q, a = _clip(body.get('q'), 30), _clip(body.get('a'), 90)
            if not q or not a:
                raise Error(400, '问题和回答都要填')
            hits = redline.check(a, absolute_only=True)
            if hits:
                words, reason = redline.describe(hits)
                raise Error(409, f'{words}{reason}，换个平实说法')
            shop.setdefault('faq', []).insert(0, {'q': q + ('' if q.endswith(('？', '?')) else '？'), 'a': a, 'by': 'owner'})
            shop['faq'] = shop['faq'][:12]
            store.save(shop)
            return self.send_json(200, owner_view(shop))
        if action == 'layout':
            body = self.body()
            shop['layout'] = v2.clean_layout(body.get('layout'), shop)
            if 'themeOverride' in body:
                shop['themeOverride'] = v2.clean_theme(body['themeOverride'])
                shop['theme'] = shop['themeOverride'].get('palette') or extract.THEMES.get(shop['category'], 'slate')
            store.save(shop)
            return self.send_json(200, owner_view(shop))
        if action == 'knowledge':
            body = self.body()
            shop['knowledge'] = v2.clean_knowledge(body.get('knowledge'))
            store.save(shop)
            return self.send_json(200, owner_view(shop))
        if action == 'reservemanage':
            body = self.body()
            r = v2.set_reservation(sid, body.get('rid'), body.get('action'))
            if not r:
                raise Error(400, '留货单不存在或操作不对')
            return self.send_json(200, {'reservation': r})
        if action == 'stampconfirm':
            body = self.body()
            r = v2.stamp_confirm(sid, body.get('code'))
            if not r:
                raise Error(400, '没有这个集章码，请顾客先出示')
            return self.send_json(200, r)
        return self.not_found()

    def reserve(self, sid):
        body = self.body(limit=4096)
        shop = self.shop_or_404(sid, owner_ok=False)
        if not v2.market(shop.get('marketId')).get('modules', {}).get('booking', True):
            raise Error(403, '本市集未开放留货')
        self._rate_guest()
        rid, err = v2.add_reservation(shop, body)
        if err:
            raise Error(400, err)
        return self.send_json(200, {'id': rid, 'status': 'pending'})

    def stamp(self, sid):
        body = self.body(limit=1024)
        shop = self.shop_or_404(sid, owner_ok=False)
        if not v2.market(shop.get('marketId')).get('modules', {}).get('stamp', True):
            raise Error(403, '本市集未开放集章')
        card = v2.stamp_card(sid, body.get('code'))
        if not card:
            raise Error(400, '集章码不对')
        return self.send_json(200, card)

    def subscribe(self, sid):
        body = self.body(limit=1024)
        shop = self.shop_or_404(sid, owner_ok=False)
        self._rate_guest()
        return self.send_json(200, {'subscribers': v2.subscribe(shop, body.get('contact'))})

    def ask(self, sid):
        body = self.body(limit=4096)
        shop = self.shop_or_404(sid)
        q = soft(str(body.get('q') or '')).strip()
        if not 1 <= len(q) <= 200:
            raise Error(400, '问题写短一点，200 字以内')
        if not self.is_owner():
            ip, now = self.client_address[0], time.time()
            with _rate_lock:
                dq = _rate[ip]
                while dq and now - dq[0] > 3600:
                    dq.popleft()
                if len(dq) >= 60 or sum(1 for t in dq if now - t < 60) >= 8:
                    raise Error(429, '问得太快啦，稍等一会儿再问')
                dq.append(now)
        res = agent.answer(shop, q, use_ai=True)
        store.log_question(sid, q, res['answer'], res['known'], res['source'])
        return self.send_json(200, {k: res.get(k) for k in ('answer', 'known', 'source', 'model', 'ms', 'checked')})

    def view(self, sid):
        self.body(limit=1024)
        shop = self.shop_or_404(sid, owner_ok=False)
        key = (self.client_address[0], sid)
        with _rate_lock:
            if time.time() - _views.get(key, 0) < 600:
                return self.send_json(200, {'ok': True})
            _views[key] = time.time()
        store.bump_view(shop['id'])
        return self.send_json(200, {'ok': True})


def main():
    ap = argparse.ArgumentParser(description='三句开店')
    ap.add_argument('--port', type=int, default=8830)
    ap.add_argument('--lan', action='store_true', help='同一 Wi-Fi 的手机也能扫码访问')
    ap.add_argument('--open', action='store_true', help='启动后打开浏览器')
    ap.add_argument('--no-ai', action='store_true', help='不调用云端模型，只用规则')
    args = ap.parse_args()
    CFG.update(port=args.port, lan=args.lan)
    ai.disabled = args.no_ai
    n = store.seed_samples()
    pw = v2.ensure_admin()
    host = '0.0.0.0' if args.lan else '127.0.0.1'
    try:
        httpd = ThreadingHTTPServer((host, args.port), Handler)
    except OSError:
        print(f'端口 {args.port} 被占用：可能已经开着一个三句开店。直接打开 http://127.0.0.1:{args.port}/ 试试。')
        if args.open:
            webbrowser.open(f'http://127.0.0.1:{args.port}/')
        raise SystemExit(1)
    httpd.daemon_threads = True
    st = ai.status()
    print('三句开店 v2 · 黎黄陂路 OPC 市集')
    print(f'  摊主开店：http://127.0.0.1:{args.port}/')
    print(f'  市集总览：{share_base()}/market')
    print(f'  运营方管理台：{share_base()}/admin')
    if pw:
        print(f'  运营方初始密码：{pw}（账号 admin，已存 data/.admin_pass，仅本机可见）')
    if args.lan:
        print(f'  手机扫码：店铺二维码指向 {share_base()}（手机要连同一个 Wi-Fi）')
    print(f"  云端模型：{st['model'] + ' / 配图 ' + st['imageModel'] if st['configured'] else '未启用（只用规则引擎）'}")
    if n:
        print(f'  已放入 {n} 家虚构样例店铺')
    print('  关闭本窗口即停止服务。')
    if args.open:
        threading.Timer(0.6, lambda: webbrowser.open(f'http://127.0.0.1:{args.port}/')).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
