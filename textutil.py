"""文本工具：全角转半角、中文数字转阿拉伯数字、取数字、切分句子。只用于核对，不改展示文字。"""
import re
import unicodedata

_DIGIT = {'零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4,
          '五': 5, '六': 6, '七': 7, '八': 8, '九': 9}
_UNIT = {'十': 10, '百': 100, '千': 1000, '万': 10000}
_RUN = re.compile(r'[零〇一二两三四五六七八九十百千万]+')
_NUM = re.compile(r'\d+(?:\.\d+)?')
_CLAUSE = re.compile(r'[^，,。；;！!？?、\n]+[，,。；;！!？?、]?')


def nfkc(text):
    """核对用：全部规范化（会把中文标点变成英文标点，不要用于展示）。"""
    return unicodedata.normalize('NFKC', text or '')


_FW = {i: i - 0xFEE0 for i in list(range(0xFF10, 0xFF1A)) + list(range(0xFF21, 0xFF3B)) + list(range(0xFF41, 0xFF5B))}
_FW[0x3000] = 0x20


def soft(text):
    """展示用：只把全角数字、字母和全角空格变成半角，保留中文标点。"""
    return (text or '').translate(_FW)


def cn_to_int(run):
    """十五→15，二十→20，一百二→120，两千五→2500，一二三→123。"""
    if all(ch in _DIGIT for ch in run):
        return int(''.join(str(_DIGIT[ch]) for ch in run))
    total = section = num = 0
    last_unit = 1
    for ch in run:
        if ch in _DIGIT:
            num = _DIGIT[ch]
            continue
        unit = _UNIT[ch]
        if unit == 10000:
            total += (section + num) * unit
            section = num = 0
        else:
            if num == 0 and unit == 10 and section == 0:
                num = 1
            section += num * unit
            num = 0
        last_unit = unit
    if num and last_unit >= 100 and len(run) >= 2 and run[-2] in ('百', '千'):
        num *= last_unit // 10  # 口语：一百二 = 120，两千五 = 2500
    return total + section + num


def to_digits(text):
    """把中文数字换成阿拉伯数字（只含百/千/万的词如“百合”“千层”不换）。"""
    text = nfkc(text)

    def repl(m):
        run = m.group(0)
        if not any(ch in _DIGIT or ch == '十' for ch in run):
            return run
        try:
            return str(cn_to_int(run))
        except (KeyError, ValueError):
            return run
    return _RUN.sub(repl, text)


def fmt_num(value):
    """15.0→'15'，12.5→'12.5'。"""
    try:
        f = float(value)
    except (TypeError, ValueError):
        return ''
    return str(int(f)) if f == int(f) else ('%g' % f)


def numbers(text):
    """文本里出现的全部数字（中文数字也算），统一成字符串集合。"""
    return {fmt_num(n) for n in _NUM.findall(to_digits(text))}


def clauses(text):
    """按标点切成小句，保留原文和末尾标点。"""
    return [c for c in (m.group(0).strip() for m in _CLAUSE.finditer(soft(text))) if c.strip('，,。；;！!？?、 ')]


def strip_punct(text):
    return (text or '').strip().strip('，,。；;！!？?、 ').strip()


def compact(text):
    return re.sub(r'\s+', '', nfkc(text))
