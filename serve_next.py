"""三句开店 · 重构版前端服务。

复用 server.py 的全部接口、登录态和安全头，只把「页面」和「静态资源」换成 web-next/dist；
server.py、web/ 和已交付的源码包一个字都没动，新旧两个前端可以同时开着对比：

    python -B -X utf8 serve_next.py --open           # http://127.0.0.1:8840/
    python -B -X utf8 serve_next.py --lan --open     # 同一 Wi-Fi 下的手机也能扫码

店铺页除了 React 渲染外，这里还会按店铺数据补上标题、描述、Open Graph 卡片、结构化数据和
<script type="application/json"> 形式的店铺数据（页面不用再等一次接口），并给关掉 JavaScript
的访客留一份纯文字兜底。
"""
import argparse
import html
import json
import re
import threading
import webbrowser
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import ai
import server
import store
import v2

DIST = Path(__file__).resolve().parent / 'web-next' / 'dist'
TYPES = {**server.TYPES, '.woff2': 'font/woff2', '.map': 'application/json'}
LONG_CACHE = re.compile(r'^/assets/.+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?)$')
DEFAULT_TITLE = '小店 · 黎黄陂路 OPC 市集'
_pages = {}


def page(name):
    """dist 里的 HTML：构建之后内容不再变，读一次就缓存在内存里"""
    if name not in _pages:
        _pages[name] = (DIST / name).read_text(encoding='utf-8')
    return _pages[name]


def esc(text):
    return html.escape(str(text or ''), quote=True)


def meta_tags(title, desc, url, image=''):
    out = [
        f'<meta name="description" content="{esc(desc)}">',
        '<meta property="og:type" content="website">',
        '<meta property="og:site_name" content="三句开店">',
        f'<meta property="og:title" content="{esc(title)}">',
        f'<meta property="og:description" content="{esc(desc)}">',
        f'<meta property="og:url" content="{esc(url)}">',
        f'<meta name="twitter:title" content="{esc(title)}">',
        f'<meta name="twitter:description" content="{esc(desc)}">',
        f'<meta name="twitter:card" content="{"summary_large_image" if image else "summary"}">',
    ]
    if image:
        out.append(f'<meta property="og:image" content="{esc(image)}">')
        out.append(f'<meta name="twitter:image" content="{esc(image)}">')
    return '\n'.join(out)


def shop_head(sid, view):
    """店铺页的 <head> 补充：分享卡片 + 结构化数据"""
    base = server.share_base()
    title = f"{view['shopName']} · {view.get('marketName') or '黎黄陂路 OPC 市集'}"
    desc = view.get('intro') or '摊主说三句话开的店。扫码看店，问问店铺智能体。'
    url = f'{base}/s/{sid}'
    image = f"{base}/img/{view['banner']}" if view.get('banner') else ''
    ld = {
        '@context': 'https://schema.org',
        '@type': 'Store',
        'name': view['shopName'],
        'description': desc,
        'url': url,
        'address': {'@type': 'PostalAddress', 'streetAddress': view.get('stall') or '', 'addressLocality': '武汉'},
    }
    if image:
        ld['image'] = image
    offers = [{'@type': 'Offer', 'itemOffered': {'@type': 'Product', 'name': p['name']},
               'price': p['price'], 'priceCurrency': 'CNY'} for p in view.get('products', []) if p.get('price') is not None]
    if offers:
        ld['makesOffer'] = offers
    ld_json = json.dumps(ld, ensure_ascii=False).replace('</', '<\\/')
    return title, meta_tags(title, desc, url, image) + f'\n<script type="application/ld+json">{ld_json}</script>'


def shop_noscript(view):
    """关掉 JavaScript 时至少能看到店名、介绍和商品清单"""
    items = ''.join(
        f"<li>{esc(p['name'])}"
        + (f"　¥{p['price']:g}" + (f"/{esc(p['unit'])}" if p.get('unit') else '') if p.get('price') is not None else '　价格面议')
        + (f"　{esc(p['desc'])}" if p.get('desc') else '')
        + '</li>'
        for p in view.get('products', [])
    )
    facts = '　'.join(x for x in (view.get('stall'), view.get('hoursText'), '、'.join(view.get('payment', []))) if x)
    return (
        '<noscript><main><h1>' + esc(view['shopName']) + '</h1>'
        + (f"<p>{esc(view['intro'])}</p>" if view.get('intro') else '')
        + (f'<p>{esc(facts)}</p>' if facts else '')
        + (f'<h2>在售</h2><ul>{items}</ul>' if items else '')
        + '<p>打开 JavaScript 可以问问店铺智能体、留货、扫码分享。</p></main></noscript>'
    )


class NextHandler(server.Handler):
    server_version = 'SantouNext/' + server.VERSION

    def not_found(self):
        if self.path.startswith('/api/'):
            return self.send_json(404, {'error': '没有找到'})
        return self.send_html(page('404.html'), status=404)

    def send_html(self, body, status=200, cache='no-cache'):
        data = body.encode('utf-8')
        self._headers(status, 'text/html; charset=utf-8', len(data), cache)
        self.wfile.write(data)

    def send_dist(self, rel):
        """只允许读 dist 目录里的文件（防目录穿越）"""
        target = (DIST / rel).resolve()
        root = DIST.resolve()
        if root not in target.parents or not target.is_file() or target.suffix.lower() not in TYPES:
            return self.not_found()
        cache = 'max-age=31536000, immutable' if LONG_CACHE.match('/' + rel) else 'no-cache'
        return self.send_file(target, cache)

    # GET：先看是不是重构版的页面或静态资源，其余（接口、图片、日历）交给 server.py 的实现
    def _get(self):
        self._cookie = None
        self._actor = None
        url = urlsplit(self.path)
        path = url.path
        if not (DIST / 'index.html').is_file():
            return self.send_html('重构版前端还没有构建产物：请先在 web-next 目录里运行 npm install 和 npm run build。', status=503)
        if path in ('/', '/index.html'):
            return self.send_html(page('index.html'))
        if path in ('/market', '/market/'):
            return self.send_html(page('market.html'))
        if path in ('/admin', '/admin/'):
            return self.send_html(page('admin.html'))
        m = server.PAGE_PATH.match(path)
        if m:
            return self.shop_page(m.group(1))
        mt = re.match(r'^/s/([a-z0-9-]{4,32})/trace$', path)
        if mt:
            return self.trace_page(mt.group(1))
        if path == '/favicon.ico':
            return self.send_dist('favicon.svg')
        if path.startswith('/assets/'):
            # 旧版把 /assets/ 当作网址前缀（对应 web/ 根目录）；重构版的产物真的在 dist/assets/ 下
            return self.send_dist(path.lstrip('/'))
        rel = path.lstrip('/')
        if rel and (DIST / rel).is_file():
            return self.send_dist(rel)
        return super()._get()

    def shop_page(self, sid):
        shop = store.get(sid)
        if not shop or (shop.get('status') != 'online' and not self.is_staff()):
            return self.not_found()
        view = server.public_view(shop)
        title, head = shop_head(sid, view)
        data = json.dumps(view, ensure_ascii=False).replace('</', '<\\/')
        body = page('shop.html')
        body = body.replace(f'<title>{DEFAULT_TITLE}</title>', f'<title>{esc(title)}</title>', 1)
        body = body.replace('<!--santou-head-->', head, 1)
        body = body.replace('<!--santou-data-->', f'<script type="application/json" id="santou-shop">{data}</script>', 1)
        body = body.replace('<!--santou-noscript-->', shop_noscript(view), 1)
        return self.send_html(body)

    def trace_page(self, sid):
        shop = store.get(sid)
        if not shop or (shop.get('status') != 'online' and not self.is_staff()):
            return self.not_found()
        title = f"{shop['shopName']} · 可信溯源"
        desc = '这家店的每一项内容都对得上摊主原话，这里是逐项核对记录。'
        head = meta_tags(title, desc, f"{server.share_base()}/s/{sid}/trace")
        body = page('trace.html')
        body = body.replace('<title>可信溯源 · 三句开店</title>', f'<title>{esc(title)}</title>', 1)
        body = body.replace('<!--santou-head-->', head, 1)
        return self.send_html(body)


def main():
    ap = argparse.ArgumentParser(description='三句开店 · 重构版前端')
    ap.add_argument('--port', type=int, default=8840, help='默认 8840，和旧版 8830 分开')
    ap.add_argument('--lan', action='store_true', help='同一 Wi-Fi 的手机也能扫码访问')
    ap.add_argument('--open', action='store_true', help='启动后打开浏览器')
    ap.add_argument('--no-ai', action='store_true', help='不调用云端模型，只用规则')
    args = ap.parse_args()
    if not (DIST / 'index.html').is_file():
        print('还没有构建产物：请先在 web-next 目录里运行  npm install  和  npm run build')
        raise SystemExit(1)
    server.CFG.update(port=args.port, lan=args.lan)
    ai.disabled = args.no_ai
    n = store.seed_samples()
    pw = v2.ensure_admin()
    host = '0.0.0.0' if args.lan else '127.0.0.1'
    try:
        httpd = ThreadingHTTPServer((host, args.port), NextHandler)
    except OSError:
        print(f'端口 {args.port} 被占用：可能已经开着一个重构版。直接打开 http://127.0.0.1:{args.port}/ 试试。')
        if args.open:
            webbrowser.open(f'http://127.0.0.1:{args.port}/')
        raise SystemExit(1)
    httpd.daemon_threads = True
    st = ai.status()
    print('三句开店 · 重构版前端（React + TypeScript + Vite）')
    print(f'  摊主开店：http://127.0.0.1:{args.port}/')
    print(f'  市集总览：{server.share_base()}/market')
    print(f'  运营方管理台：{server.share_base()}/admin')
    print('  旧版前端（未改动）：python -B -X utf8 server.py --port 8830')
    if pw:
        print(f'  运营方初始密码：{pw}（账号 admin，已存 data/.admin_pass，仅本机可见）')
    if args.lan:
        print(f'  手机扫码：店铺二维码指向 {server.share_base()}（手机要连同一个 Wi-Fi）')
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
