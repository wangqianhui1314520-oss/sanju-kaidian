"""配置云端大模型：密钥用隐藏输入，只写进本目录的 .env（不会上传、不进交付包）。"""
import getpass
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENV = ROOT / '.env'
DEFAULTS = {'LLM_BASE_URL': 'https://llm.markyin.com/v1', 'LLM_MODEL': 'deepseek-v4.1-flash-1214',
            'LLM_FALLBACK_MODELS': 'deepseek-v4.1-flash,qwen3.8-flash', 'IMAGE_MODEL': 'qwen-image-2.0',
            'IMAGE_FALLBACK_MODELS': 'wan2.7-image', 'PUBLIC_BASE_URL': ''}


def read():
    env = dict(DEFAULTS)
    if ENV.exists():
        for line in ENV.read_text(encoding='utf-8-sig').splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                k, v = line.split('=', 1)
                env[k.strip()] = v.strip()
    return env


def main():
    env = read()
    print('三句开店 · 配置云端大模型（OpenAI 兼容接口）')
    base = input(f"接口地址 [{env['LLM_BASE_URL']}]：").strip() or env['LLM_BASE_URL']
    key = getpass.getpass('API 密钥（输入时不显示，直接回车保留原来的）：').strip() or env.get('LLM_API_KEY', '')
    if not base.startswith('https://') or not key:
        print('接口地址要以 https:// 开头，密钥不能为空。没有保存。')
        return
    env.update(LLM_BASE_URL=base.rstrip('/'), LLM_API_KEY=key)
    lines = ['# 三句开店 · 云端大模型配置（勿上传、勿打包）'] + [f'{k}={env.get(k, "")}' for k in
             ('LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL', 'LLM_FALLBACK_MODELS', 'IMAGE_MODEL', 'IMAGE_FALLBACK_MODELS', 'PUBLIC_BASE_URL')]
    ENV.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print('已保存到 .env。正在试连一次…')
    try:
        req = urllib.request.Request(env['LLM_BASE_URL'] + '/models', headers={'Authorization': 'Bearer ' + key})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=15) as r:
            ids = [m.get('id') for m in json.load(r).get('data', [])]
        ok = env['LLM_MODEL'] in ids
        print('连接成功。' + ('文字模型可用。' if ok else f"列表里没有 {env['LLM_MODEL']}，会自动改用备用模型。"))
    except Exception as e:  # noqa: BLE001
        print('试连没有成功（', type(e).__name__, '），请检查网络和密钥。程序照样能用规则模式运行。')


if __name__ == '__main__':
    main()
