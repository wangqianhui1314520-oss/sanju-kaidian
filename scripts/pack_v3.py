# -*- coding: utf-8 -*-
"""打包 v3 源码交付包：排除 .env、运行数据 data/、初始密码、缓存、走查截图与其它压缩包。
运行：python -B -X utf8 scripts/pack_v3.py
产物：三句开店_v3_源码.zip（只有源码、文档、测试与样例，可直接解压双击运行）"""
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '三句开店_v3_源码.zip'
# 整目录排除
EXCLUDE_DIRS = {'data', '__pycache__', '.git', '.pytest_cache', 'node_modules',
                '交付资料/截图', '交付资料/截图_v2', '交付资料/截图_v3', '交付资料/样例店铺'}
EXCLUDE_FILES = {'.env', '.admin_pass'}
EXCLUDE_SUFFIX = {'.pyc', '.pyo', '.log', '.zip'}


def skip(p: Path) -> bool:
    rel = p.relative_to(ROOT)
    rel_posix = rel.as_posix()
    for d in EXCLUDE_DIRS:
        if rel_posix == d or rel_posix.startswith(d + '/'):
            return True
    if p.name in EXCLUDE_FILES or p.suffix in EXCLUDE_SUFFIX:
        return True
    return False


def main():
    files = [p for p in sorted(ROOT.rglob('*')) if p.is_file() and not skip(p)]
    with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
        for p in files:
            z.write(p, Path('30-三句开店') / p.relative_to(ROOT))
    print(f'已打包 {len(files)} 个文件 → {OUT}（{OUT.stat().st_size / 1024:.0f} KB）')
    print('已排除：.env、data/、.admin_pass、__pycache__、*.pyc、*.log、*.zip、'
          '交付资料/截图*/、交付资料/样例店铺/')
    bad = [n for n in z.namelist() if n.endswith(('.env', '.db')) or '/data/' in n]
    print('自检：包内敏感文件', bad if bad else '无')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
