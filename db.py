"""三句开店 · SQLite 存储层（零额外依赖：Python 自带 sqlite3）。

设计取舍
- 单文件库：<数据目录>/santou.db，WAL 模式。
- 线程安全：服务是多线程的，sqlite3 连接本身不能并发用，所以所有操作都走同一把锁，
  查询结果一次取完再返回（不把游标暴露到锁外），避免 "bad parameter or other API misuse"。
- 店铺仍按「整份 JSON 文档」存（shops.doc）：业务字段随便改，不用跟着改表结构；
  另外把 status / owner_id / market_id / sample / updated_at 抽成列，方便查询和统计。
- 图片不进库，仍是 data/images/ 下的文件：二进制塞进库会让备份、迁移和 CDN 缓存都变难。
- 连接按数据目录缓存；测试把 store.DATA 指到临时目录时，会自动换成另一个库。
- 老数据（data/shops/*.json、questions.jsonl、stats.json 等）由 store/v2 首次用库时自动导入，
  也可以用 scripts/migrate_sqlite.py 手动跑一遍，幂等，重复跑不会产生重复数据。
"""
import sqlite3
import threading
from pathlib import Path

DB_NAME = 'santou.db'

SCHEMA = """
CREATE TABLE IF NOT EXISTS shops (
  id         TEXT PRIMARY KEY,
  doc        TEXT NOT NULL,
  status     TEXT,
  owner_id   TEXT,
  market_id  TEXT,
  sample     INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_shops_status ON shops(status);
CREATE INDEX IF NOT EXISTS idx_shops_owner  ON shops(owner_id);

CREATE TABLE IF NOT EXISTS questions (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  shop   TEXT NOT NULL,
  q      TEXT NOT NULL,
  a      TEXT NOT NULL,
  known  INTEGER NOT NULL DEFAULT 0,
  source TEXT,
  at     INTEGER
);
CREATE INDEX IF NOT EXISTS idx_questions_shop ON questions(shop);

CREATE TABLE IF NOT EXISTS views (
  shop  TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS markets (
  id  TEXT PRIMARY KEY,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id  TEXT PRIMARY KEY,
  doc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token   TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role    TEXT NOT NULL,
  name    TEXT,
  exp     REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(exp);

CREATE TABLE IF NOT EXISTS reservations (
  id         TEXT PRIMARY KEY,
  shop       TEXT NOT NULL,
  doc        TEXT NOT NULL,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_reservations_shop ON reservations(shop);

CREATE TABLE IF NOT EXISTS stamp_shops (
  shop   TEXT PRIMARY KEY,
  reward INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stamp_cards (
  shop       TEXT NOT NULL,
  code       TEXT NOT NULL,
  count      INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  PRIMARY KEY (shop, code)
);

CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT
);
"""

_lock = threading.RLock()
_conns = {}


class _Rows:
    """一次取完的查询结果，接口和 sqlite3 游标常用的那几个方法保持一致。"""
    __slots__ = ('_rows', '_i')

    def __init__(self, rows):
        self._rows, self._i = rows, 0

    def fetchone(self):
        if self._i >= len(self._rows):
            return None
        row = self._rows[self._i]
        self._i += 1
        return row

    def fetchall(self):
        return self._rows

    def __iter__(self):
        return iter(self._rows)

    def __len__(self):
        return len(self._rows)

    def __bool__(self):
        return bool(self._rows)


class _Conn:
    """线程安全的连接外壳：所有操作加同一把锁，查询结果在锁内取完。"""

    def __init__(self, conn, lock):
        self._c, self._lock = conn, lock

    def execute(self, sql, params=()):
        with self._lock:
            cur = self._c.execute(sql, params)
            rows = cur.fetchall() if cur.description else []
            cur.close()
            return _Rows(rows)

    def executemany(self, sql, seq):
        with self._lock:
            self._c.executemany(sql, seq)

    def executescript(self, script):
        with self._lock:
            self._c.executescript(script)

    def commit(self):
        with self._lock:
            self._c.commit()

    def close(self):
        with self._lock:
            self._c.close()


def path_of(data_dir):
    return Path(data_dir) / DB_NAME


def connect(data_dir):
    """返回该数据目录的连接；首次调用会建目录、建库、建表。"""
    root = Path(data_dir)
    key = str(root.resolve())
    with _lock:
        c = _conns.get(key)
        if c is None:
            root.mkdir(parents=True, exist_ok=True)
            raw = sqlite3.connect(str(root / DB_NAME), check_same_thread=False, timeout=15)
            raw.row_factory = sqlite3.Row
            raw.execute('PRAGMA journal_mode=WAL')
            raw.execute('PRAGMA synchronous=NORMAL')
            raw.executescript(SCHEMA)
            raw.commit()
            c = _Conn(raw, _lock)
            _conns[key] = c
        return c


def close_all():
    """关掉所有连接（测试收尾、迁移脚本结束时用）。"""
    with _lock:
        for c in list(_conns.values()):
            try:
                c.close()
            except Exception:  # noqa: BLE001 — 关不上也不影响主流程
                pass
        _conns.clear()


def mark(conn, key, value='1'):
    conn.execute('INSERT INTO meta(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', (key, value))
    conn.commit()


def marked(conn, key):
    return conn.execute('SELECT 1 FROM meta WHERE k=?', (key,)).fetchone() is not None


def tables(conn):
    """库里的表名，迁移脚本和自检用。"""
    return [r['name'] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
