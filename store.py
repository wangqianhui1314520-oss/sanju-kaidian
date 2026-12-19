"""店铺存取。数据放在 SQLite 单文件库（data/santou.db），图片仍是文件。

老版本的 JSON 文件（data/shops/*.json、questions.jsonl、stats.json）首次用库时会自动导入一次，
导入后不再读写这些文件；图片仍然放在 data/images/ 下。
"""
import json
import os
import re
import secrets
import shutil
import tempfile
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import db

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'data'
SHOPS = DATA / 'shops'          # 老版本的数据目录，只在导入时读
IMAGES = DATA / 'images'
QUESTIONS = DATA / 'questions.jsonl'   # 老版本文件，只在导入时读
STATS = DATA / 'stats.json'            # 老版本文件，只在导入时读
SAMPLES = ROOT / 'samples'
BJ = timezone(timedelta(hours=8))  # 北京时间，无夏令时
ID_RE = re.compile(r'^[a-z0-9][a-z0-9-]{3,31}$')
IMG_RE = re.compile(r'^[a-z0-9-]{4,80}\.(?:png|jpg|jpeg|webp)$')
WEEKDAY = '一二三四五六日'
_lock = threading.RLock()
_legacy_checked = set()


def now_bj():
    return datetime.now(BJ)


def conn():
    """当前数据目录的数据库连接；第一次用某个目录时，顺手把老 JSON 数据导进来。"""
    c = db.connect(DATA)
    key = str(Path(DATA).resolve())
    if key not in _legacy_checked:
        _legacy_checked.add(key)
        import_legacy()
    return c


def _put_shop(c, shop):
    doc = json.dumps(shop, ensure_ascii=False)
    c.execute('INSERT INTO shops(id, doc, status, owner_id, market_id, sample, updated_at) VALUES(?,?,?,?,?,?,?) '
              'ON CONFLICT(id) DO UPDATE SET doc=excluded.doc, status=excluded.status, owner_id=excluded.owner_id, '
              'market_id=excluded.market_id, sample=excluded.sample, updated_at=excluded.updated_at',
              (shop['id'], doc, shop.get('status'), shop.get('ownerId'), shop.get('marketId'),
               1 if shop.get('sample') else 0, shop.get('updatedAt')))


def new_id():
    alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
    c = conn()
    while True:
        sid = 's' + ''.join(secrets.choice(alphabet) for _ in range(6))
        if c.execute('SELECT 1 FROM shops WHERE id=?', (sid,)).fetchone() is None:
            return sid


def _atomic_write(path, text):
    """先写临时文件再替换，断电也不会写坏（现在只有脚本和兼容代码在用）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix='.tmp-')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def get(sid):
    if not ID_RE.match(sid or ''):
        return None
    row = conn().execute('SELECT doc FROM shops WHERE id=?', (sid,)).fetchone()
    if not row:
        return None
    try:
        return json.loads(row['doc'])
    except ValueError:
        return None


def save(shop):
    if not ID_RE.match(shop.get('id') or ''):
        raise KeyError(shop.get('id'))
    shop['updatedAt'] = int(time.time() * 1000)
    with _lock:
        c = conn()
        _put_shop(c, shop)
        c.commit()
    return shop


def delete(sid):
    with _lock:
        shop = get(sid)
        if not shop:
            return False
        for name in image_names(shop):
            try:
                (IMAGES / name).unlink()
            except OSError:
                pass
        c = conn()
        for sql in ('DELETE FROM shops WHERE id=?', 'DELETE FROM questions WHERE shop=?',
                    'DELETE FROM views WHERE shop=?', 'DELETE FROM reservations WHERE shop=?',
                    'DELETE FROM stamp_cards WHERE shop=?', 'DELETE FROM stamp_shops WHERE shop=?'):
            c.execute(sql, (sid,))
        c.commit()
        return True


def all_shops():
    out = []
    for row in conn().execute('SELECT doc FROM shops').fetchall():
        try:
            out.append(json.loads(row['doc']))
        except ValueError:
            continue
    out.sort(key=lambda s: (0 if s.get('sample') else 1, s.get('publishedAt') or s.get('createdAt') or 0))
    return out


def image_names(shop):
    names = []
    if shop.get('banner'):
        names.append(shop['banner'])
    for p in shop.get('products', []):
        if p.get('image'):
            names.append(p['image'])
    return [n for n in names if IMG_RE.match(n)]


def save_image(sid, slot, data, ext):
    """保存图片；本机装了 Pillow 就顺手压成 900 像素 JPEG，没有就原样存。"""
    IMAGES.mkdir(parents=True, exist_ok=True)
    stem = f'{sid}-{slot}-{secrets.token_hex(3)}'
    try:
        from io import BytesIO
        from PIL import Image
        im = Image.open(BytesIO(data))
        im = im.convert('RGB')
        im.thumbnail((900, 900))
        buf = BytesIO()
        im.save(buf, 'JPEG', quality=84, optimize=True, progressive=True)
        data, ext = buf.getvalue(), 'jpg'
    except Exception:  # noqa: BLE001 — 没有 Pillow 或图片打不开就原样保存
        pass
    name = f'{stem}.{ext}'
    (IMAGES / name).write_bytes(data)
    return name


def seed_samples():
    """首次启动时放入 5 家虚构样例店铺（库里已有同名店铺就不覆盖）。"""
    src_shops = SAMPLES / 'shops'
    if not src_shops.exists():
        return 0
    n = 0
    with _lock:
        IMAGES.mkdir(parents=True, exist_ok=True)
        c = conn()
        for p in sorted(src_shops.glob('*.json')):
            try:
                shop = json.loads(p.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                continue
            if not isinstance(shop, dict) or not shop.get('id'):
                continue
            if c.execute('SELECT 1 FROM shops WHERE id=?', (shop['id'],)).fetchone():
                continue
            for name in image_names(shop):
                src = SAMPLES / 'images' / name
                if src.exists() and not (IMAGES / name).exists():
                    shutil.copyfile(src, IMAGES / name)
            _put_shop(c, shop)
            n += 1
        c.commit()
    return n


def import_legacy(data_dir=None):
    """把老版本 JSON 数据导进数据库。每个数据目录只导一次，重复调用直接返回 0。"""
    c = db.connect(data_dir or DATA)
    if db.marked(c, 'legacy_store'):
        return 0
    n = 0
    with _lock:
        for p in sorted(Path(SHOPS).glob('*.json')):
            try:
                shop = json.loads(p.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                continue
            if not isinstance(shop, dict) or not ID_RE.match(shop.get('id') or ''):
                continue
            if c.execute('SELECT 1 FROM shops WHERE id=?', (shop['id'],)).fetchone():
                continue
            _put_shop(c, shop)
            n += 1
        qf = Path(QUESTIONS)
        if qf.is_file():
            for line in qf.read_text(encoding='utf-8').splitlines():
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                c.execute('INSERT INTO questions(shop, q, a, known, source, at) VALUES(?,?,?,?,?,?)',
                          (r.get('shop'), r.get('q', ''), r.get('a', ''), 1 if r.get('known') else 0,
                           r.get('source'), r.get('at')))
                n += 1
        sf = Path(STATS)
        if sf.is_file():
            try:
                stats = json.loads(sf.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                stats = {}
            for sid, count in (stats or {}).items():
                c.execute('INSERT INTO views(shop, count) VALUES(?,?) '
                          'ON CONFLICT(shop) DO UPDATE SET count=excluded.count', (sid, int(count)))
                n += 1
        db.mark(c, 'legacy_store', str(n))
    return n


# ---------- 出摊时间 ----------

def _mins(hhmm):
    h, m = hhmm.split(':')
    return int(h) * 60 + int(m)


def days_text(days):
    if not days:
        return ''
    days = sorted(set(days))
    if days == list(range(1, 8)):
        return '每天'
    if len(days) == 6:
        off = (set(range(1, 8)) - set(days)).pop()
        return f'每天（周{WEEKDAY[off - 1]}休息）'
    if days == [6, 7]:
        return '周六、周日'
    if days == list(range(1, 6)):
        return '周一至周五'
    runs, start = [], days[0]
    for a, b in zip(days, days[1:] + [None]):
        if b != a + 1:
            runs.append((start, a))
            start = b
    parts = []
    for a, b in runs:
        if b - a >= 2:
            parts.append(f'周{WEEKDAY[a - 1]}至周{WEEKDAY[b - 1]}')
        elif b == a + 1:
            parts.append(f'周{WEEKDAY[a - 1]}、周{WEEKDAY[b - 1]}')
        else:
            parts.append(f'周{WEEKDAY[a - 1]}')
    return '、'.join(parts)


def hours_text(segments):
    out = []
    for s in segments or []:
        d = days_text(s.get('days'))
        t = f"{s['start']}–{s['end']}"
        out.append(f'{d} {t}' if d else t)
    return '；'.join(out)


def open_status(shop, now=None):
    """按出摊时间算现在开没开。没说哪几天的时段按每天算。"""
    segs = [s for s in shop.get('hours') or [] if s.get('start') and s.get('end')]
    if not segs:
        return {'open': None, 'text': '出摊时间请问摊主'}
    now = now or now_bj()
    today, cur = now.isoweekday(), now.hour * 60 + now.minute

    def on(seg, day):
        return not seg.get('days') or day in seg['days']

    for s in segs:
        a, b = _mins(s['start']), _mins(s['end'])
        yday = (today + 5) % 7 + 1
        if a < b and on(s, today) and a <= cur < b:
            return {'open': True, 'text': f"营业中 · {s['end']} 收摊"}
        if a > b and ((on(s, today) and cur >= a) or (on(s, yday) and cur < b)):
            return {'open': True, 'text': f"营业中 · {s['end']} 收摊"}
    best = None
    for offset in range(0, 8):
        day = (today - 1 + offset) % 7 + 1
        for s in segs:
            a = _mins(s['start'])
            if on(s, day) and (offset > 0 or a > cur):
                key = (offset, a)
                if best is None or key < best[0]:
                    best = (key, day, s['start'])
    if not best:
        return {'open': False, 'text': '已收摊'}
    (offset, _), day, start = best
    when = '今天' if offset == 0 else '明天' if offset == 1 else f'周{WEEKDAY[day - 1]}'
    return {'open': False, 'text': f'已收摊 · {when} {start} 出摊'}


# ---------- 顾客提问记录与浏览量 ----------

def log_question(sid, question, answer, known, source):
    with _lock:
        c = conn()
        c.execute('INSERT INTO questions(shop, q, a, known, source, at) VALUES(?,?,?,?,?,?)',
                  (sid, question[:200], answer[:400], 1 if known else 0, source, int(time.time() * 1000)))
        c.commit()


def questions(sid=None, limit=200):
    c = conn()
    if sid is None:
        rows = c.execute('SELECT shop, q, a, known, source, at FROM questions ORDER BY id DESC LIMIT ?',
                         (limit,)).fetchall()
    else:
        rows = c.execute('SELECT shop, q, a, known, source, at FROM questions WHERE shop=? ORDER BY id DESC LIMIT ?',
                         (sid, limit)).fetchall()
    out = [{'shop': r['shop'], 'q': r['q'], 'a': r['a'], 'known': bool(r['known']),
            'source': r['source'], 'at': r['at']} for r in rows]
    out.reverse()  # 对外仍然按时间正序，和老版本一致
    return out


def bump_view(sid):
    with _lock:
        c = conn()
        c.execute('INSERT INTO views(shop, count) VALUES(?, 1) ON CONFLICT(shop) DO UPDATE SET count = count + 1',
                  (sid,))
        c.commit()
        return c.execute('SELECT count FROM views WHERE shop=?', (sid,)).fetchone()['count']


def views(sid=None):
    c = conn()
    if sid is not None:
        row = c.execute('SELECT count FROM views WHERE shop=?', (sid,)).fetchone()
        return row['count'] if row else 0
    return {r['shop']: r['count'] for r in c.execute('SELECT shop, count FROM views').fetchall()}
