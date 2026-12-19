"""测试用：在临时数据目录里启动重构版服务，不碰项目里的真实数据。

    python -B -X utf8 web-next/tests/serve_isolated.py --port 8840

做法：先 import store，把它的数据目录指到临时目录，再启动 serve_next.py。
接口、登录态、安全头、样例店铺都和正式运行一模一样，只是数据落在临时目录里。
"""
import argparse
import pathlib
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

import store  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument('--port', type=int, default=8840)
ap.add_argument('--data', default='', help='指定数据目录（默认新建临时目录）')
args = ap.parse_args()

data = pathlib.Path(args.data) if args.data else pathlib.Path(tempfile.mkdtemp(prefix='santou-next-'))
data.mkdir(parents=True, exist_ok=True)
store.DATA = data
store.SHOPS = data / 'shops'
store.IMAGES = data / 'images'
store.QUESTIONS = data / 'questions.jsonl'
store.STATS = data / 'stats.json'
store.IMAGES.mkdir(exist_ok=True)
print(f'数据目录：{data}')

import serve_next  # noqa: E402

sys.argv = ['serve_next.py', '--port', str(args.port), '--no-ai']
serve_next.main()
