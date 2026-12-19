"""智能体准确率评测的公共部分：判断一条回答算不算答对。"""
import re

UNKNOWN = re.compile(r'没提到|没有提到|没说|不清楚|不确定|hasn.t mentioned|not mentioned|didn.t mention|not sure')


def judge(item, res, facts_numbers):
    """返回 (是否答对, 原因)。"""
    text = res['answer']
    for f in item.get('forbid', []):
        if re.search(f, text, re.I):
            return False, f'出现了不该有的「{f}」'
    if item.get('unknown'):
        said_unknown = (not res.get('known', True)) or bool(UNKNOWN.search(text))
        extra = set(re.findall(r'\d+(?:\.\d+)?', text)) - facts_numbers
        if not said_unknown:
            return False, '应当说“摊主没提到”'
        if extra:
            return False, '编了资料外的数字 ' + '、'.join(sorted(extra))
        return True, ''
    miss = [e for e in item['expect'] if not re.search(e, text, re.I)]
    return not miss, ('缺 ' + '、'.join(miss) if miss else '')
