# -*- coding: utf-8 -*-
"""打包 v2 源码交付包：排除 .env、运行数据 data/、初始密码、缓存。运行：python -B -X utf8 scripts/pack_v2.py"""
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '三句开店_v2_源码.zip'
EXCLUDE_DIRS = {'data', '__pycache__', '.git', '.pytest_cache', 'node_modules'}
EXCLUDE_FILES = {'.env', '.admin_pass'}
EXCLUDE_SUFFIX = {'.pyc', '.pyo', '.log'}


def skip(p: Path) -> bool:
    rel = p.relative_to(ROOT)
    if any(part in EXCLUDE_DIRS for part in rel.parts):
        return True
    if p.name in EXCLUDE_FILES or p.suffix in EXCLUDE_SUFFIX:
        return True
    if p == OUT:
        return True
    return False


def main():
    n = 0
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
        for p in sorted(ROOT.rglob('*')):
            if p.is_file() and not skip(p):
                z.write(p, Path('30-三句开店') / p.relative_to(ROOT))
                n += 1
    print(f'已打包 {n} 个文件 → {OUT}（{OUT.stat().st_size / 1024:.0f} KB）')
    print('已排除：.env、data/、.admin_pass、__pycache__、*.pyc')


if __name__ == '__main__':
    sys.exit(main())