"""三句开店 · 云端大模型网关（OpenAI 兼容接口）。

只调用 .env 里配置的云端模型，不使用本地模型。
不记录密钥、请求原文和回答；界面只能看到模型名、成败和耗时。
"""
import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from http.client import HTTPException
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENV_FILE = ROOT / '.env'
KEYS = ('LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL', 'LLM_FALLBACK_MODELS',
        'IMAGE_MODEL', 'IMAGE_FALLBACK_MODELS', 'PUBLIC_BASE_URL', 'SANTOU_ALLOW_ORIGIN')
DEFAULT_CHAT = 'deepseek-v4.1-flash-1214'
DEFAULT_IMAGE = 'qwen-image-2.0'

disabled = False  # server.py --no-ai 时置为 True


class AIError(Exception):
    """只携带可以给界面看的原因，不含密钥或原文。"""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    # 带密钥的请求不跟随跳转，避免把 Authorization 头送到别的主机。
    def redirect_request(self, *args, **kwargs):
        return None


_api = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())
_download = urllib.request.build_opener(urllib.request.ProxyHandler({}))
_lock = threading.Lock()
_chat_slots = threading.BoundedSemaphore(4)
_image_slots = threading.BoundedSemaphore(4)
_cache = {'mtime': None, 'env': {}}
_stats = {'requests': 0, 'ok': 0, 'fail': 0, 'images': 0,
          'lastModel': None, 'lastMs': None, 'lastError': None}

_REASONS = {400: '模型参数未被接受', 401: '密钥未通过验证', 402: '账户余额不足',
            403: '账户无访问权限', 404: '模型不可用', 422: '模型参数未被接受',
            429: '请求太频繁'}


def config():
    """读取 .env（文件改动后自动重读），环境变量优先。"""
    try:
        mtime = ENV_FILE.stat().st_mtime
    except OSError:
        mtime = None
    with _lock:
        if mtime != _cache['mtime']:
            env = {}
            if mtime is not None:
                for line in ENV_FILE.read_text(encoding='utf-8-sig').splitlines():
                    line = line.strip()
                    if not line or line.startswith('#') or '=' not in line:
                        continue
                    k, v = line.split('=', 1)
                    env[k.strip()] = v.strip().strip('"').strip("'")
            _cache.update(mtime=mtime, env=env)
        env = dict(_cache['env'])
    for k in KEYS:
        if os.environ.get(k):
            env[k] = os.environ[k]
    return env


def _model_list(env, primary, fallback, default):
    out = []
    for m in [env.get(primary) or default] + (env.get(fallback) or '').split(','):
        m = m.strip()
        if m and m not in out:
            out.append(m)
    return out


def chat_models(env=None):
    env = env or config()
    return _model_list(env, 'LLM_MODEL', 'LLM_FALLBACK_MODELS', DEFAULT_CHAT)


def image_models(env=None):
    env = env or config()
    return _model_list(env, 'IMAGE_MODEL', 'IMAGE_FALLBACK_MODELS', DEFAULT_IMAGE)


def configured():
    env = config()
    return (not disabled) and bool(env.get('LLM_BASE_URL', '').startswith('https://')
                                   and env.get('LLM_API_KEY'))


def status():
    env = config()
    ok = configured()
    with _lock:
        s = dict(_stats)
    s.update(configured=ok, disabled=disabled,
             model=chat_models(env)[0] if ok else None,
             imageModel=image_models(env)[0] if ok else None)
    return s


def _record(ok, model, started, error=None, image=False):
    with _lock:
        _stats['requests'] += 1
        _stats['ok' if ok else 'fail'] += 1
        if ok and image:
            _stats['images'] += 1
        _stats['lastModel'] = model
        _stats['lastMs'] = int((time.time() - started) * 1000)
        _stats['lastError'] = None if ok else error


def _post(env, path, body, timeout):
    url = env['LLM_BASE_URL'].rstrip('/') + path
    req = urllib.request.Request(
        url, data=json.dumps(body, ensure_ascii=False).encode('utf-8'),
        headers={'Authorization': 'Bearer ' + env['LLM_API_KEY'],
                 'Content-Type': 'application/json'})
    with _api.open(req, timeout=timeout) as r:
        raw = r.read(4_000_000)
    return json.loads(raw)


def _reason(exc):
    if isinstance(exc, urllib.error.HTTPError):
        if exc.code >= 500:
            return '模型服务暂时不可用'
        return _REASONS.get(exc.code, '模型请求失败')
    if isinstance(exc, (urllib.error.URLError, TimeoutError, OSError, HTTPException)):
        return '网络不通或超时'
    return '模型返回格式不对'


_FENCE = re.compile(r'^\s*```(?:json)?\s*|\s*```\s*$', re.I)


def parse_json(text):
    """解析模型输出的 JSON；兼容 ```json 围栏和前后多余文字。"""
    text = _FENCE.sub('', (text or '').strip()).strip()
    try:
        return json.loads(text)
    except ValueError:
        pass
    a, b = text.find('{'), text.rfind('}')
    if a != -1 and b > a:
        return json.loads(text[a:b + 1])
    raise ValueError('no json object')


def chat_json(system, user, *, max_tokens=1500, temperature=0.2, timeout=30):
    """返回 (dict, 模型名)。依次尝试主模型和备用模型，全部失败抛 AIError。"""
    if not configured():
        raise AIError('未配置云端模型')
    env = config()
    last = '模型不可用'
    for model in chat_models(env):
        started = time.time()
        body = {'model': model, 'temperature': temperature, 'max_tokens': max_tokens,
                'response_format': {'type': 'json_object'},
                'messages': [{'role': 'system', 'content': system},
                             {'role': 'user', 'content': user}]}
        try:
            with _chat_slots:
                try:
                    d = _post(env, '/chat/completions', body, timeout)
                except urllib.error.HTTPError as exc:
                    if exc.code != 429:
                        raise
                    time.sleep(1.5)  # 网关限流：稍等再试一次同一个模型
                    d = _post(env, '/chat/completions', body, timeout)
            data = parse_json(d['choices'][0]['message'].get('content') or '')
            if not isinstance(data, dict):
                raise ValueError('not an object')
            _record(True, model, started)
            return data, model
        except Exception as exc:  # noqa: BLE001 — 任何失败都换下一个模型
            last = _reason(exc)
            _record(False, model, started, last)
    raise AIError(last)


def _is_image(data):
    return (data[:8] == b'\x89PNG\r\n\x1a\n' or data[:3] == b'\xff\xd8\xff'
            or (data[:4] == b'RIFF' and data[8:12] == b'WEBP'))


def image(prompt, *, size='1024x1024', timeout=150):
    """生成一张图，返回 (图片字节, 模型名)。"""
    if not configured():
        raise AIError('未配置云端模型')
    env = config()
    last = '图片模型不可用'
    for model in image_models(env):
        started = time.time()
        try:
            with _image_slots:
                d = _post(env, '/images/generations',
                          {'model': model, 'prompt': prompt, 'size': size, 'n': 1}, timeout)
                item = (d.get('data') or [{}])[0]
                if item.get('b64_json'):
                    data = base64.b64decode(item['b64_json'])
                elif str(item.get('url', '')).startswith('https://'):
                    with _download.open(item['url'], timeout=60) as r:
                        data = r.read(15_000_000)
                else:
                    raise ValueError('no image')
            if not _is_image(data):
                raise ValueError('not an image')
            _record(True, model, started, image=True)
            return data, model
        except Exception as exc:  # noqa: BLE001
            last = _reason(exc)
            _record(False, model, started, last)
    raise AIError(last)
