"""店铺存取。每家店一个 JSON 文件；写入先写临时文件再替换，断电也不会写坏。"""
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

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'data'
SHOPS = DATA / 'shops'
IMAGES = DATA / 'images'
QUESTIONS = DATA / 'questions.jsonl'
STATS = DATA / 'stats.json'
SAMPLES = ROOT / 'samples'
BJ = timezone(timedelta(hours=8))  # 北京时间，无夏令时
ID_RE = re.compile(r'^[a-z0-9][a-z0-9-]{3,31}$')
IMG_RE = re.compile(r'^[a-z0-9-]{4,80}\.(?:png|jpg|jpeg|webp)$')
WEEKDAY = '一二三四五六日'
_lock = threading.RLock()


def now_bj():
    return datetime.now(BJ)


def new_id():
    alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
    while True:
        sid = 's' + ''.join(secrets.choice(alphabet) for _ in range(6))
        if not (SHOPS / f'{sid}.json').exists():
            return sid


def _path(sid):
    if not ID_RE.match(sid or ''):
        raise KeyError(sid)
    return SHOPS / f'{sid}.json'


def _atomic_write(path, text):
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
    try:
        p = _path(sid)
    except KeyError:
        return None
    with _lock:
        if not p.exists():
            return None
        return json.loads(p.read_text(encoding='utf-8'))


def save(shop):
    shop['updatedAt'] = int(time.time() * 1000)
    with _lock:
        _atomic_write(_path(shop['id']), json.dumps(shop, ensure_ascii=False, indent=1))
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
        _path(sid).unlink()
        return True


def all_shops():
    with _lock:
        out = []
        for p in SHOPS.glob('*.json'):
            try:
                out.append(json.loads(p.read_text(encoding='utf-8')))
            except (OSError, ValueError):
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
    """首次启动时放入 5 家虚构样例店铺（已有同名文件就不覆盖）。"""
    src_shops = SAMPLES / 'shops'
    if not src_shops.exists():
        return 0
    n = 0
    with _lock:
        SHOPS.mkdir(parents=True, exist_ok=True)
        IMAGES.mkdir(parents=True, exist_ok=True)
        for p in sorted(src_shops.glob('*.json')):
            dst = SHOPS / p.name
            if dst.exists():
                continue
            shop = json.loads(p.read_text(encoding='utf-8'))
            for name in image_names(shop):
                if (SAMPLES / 'images' / name).exists() and not (IMAGES / name).exists():
                    shutil.copyfile(SAMPLES / 'images' / name, IMAGES / name)
            dst.write_text(json.dumps(shop, ensure_ascii=False, indent=1), encoding='utf-8')
            n += 1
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
    rec = {'shop': sid, 'q': question[:200], 'a': answer[:400], 'known': bool(known),
           'source': source, 'at': int(time.time() * 1000)}
    with _lock:
        DATA.mkdir(parents=True, exist_ok=True)
        with QUESTIONS.open('a', encoding='utf-8') as f:
            f.write(json.dumps(rec, ensure_ascii=False) + '\n')


def questions(sid=None, limit=200):
    if not QUESTIONS.exists():
        return []
    with _lock:
        lines = QUESTIONS.read_text(encoding='utf-8').splitlines()
    out = []
    for line in lines:
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if sid is None or rec.get('shop') == sid:
            out.append(rec)
    return out[-limit:]


def bump_view(sid):
    with _lock:
        try:
            stats = json.loads(STATS.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            stats = {}
        stats[sid] = stats.get(sid, 0) + 1
        _atomic_write(STATS, json.dumps(stats, ensure_ascii=False))
        return stats[sid]


def views(sid=None):
    try:
        stats = json.loads(STATS.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        stats = {}
    return stats if sid is None else stats.get(sid, 0)
