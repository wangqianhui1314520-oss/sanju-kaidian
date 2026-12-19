"""红线：商品描述不夸大。

三类拦截：
1. 绝对化、夸大和功效用语（不论谁说的，都不上店铺页）；
2. 摊主原话里没有的“背书词”，如手工、祖传、正宗、天然；
3. 摊主原话里没有的数字。
"""
import re
from textutil import clauses, numbers, nfkc, soft, strip_punct, compact

ABSOLUTE = re.compile(
    r'最(?:好|佳|优|棒|强|大|低|高|便宜|实惠|划算|正宗|地道|好吃|好喝|新鲜|受欢迎|火|红|美|全|专业|先进|新|值得|靠谱|出名|有名|牛|具|顶)'
    r'|第一(?![次步天周批口眼站期页章节号个位句])|唯一|首[个家选]|顶级|顶尖|极品|极致|绝对|完美|万能|无敌|史上|全网|全国|全球|全世界'
    r'|全武汉|全市|全城|世界级|国家级|宇宙|王牌|冠军|百分之百|100\s*%|永久|永不|零风险|无副作用|根治|特效|神效|包治|药到病除'
    r'|治疗|疗效|治愈|延年益寿|抗癌|防癌|降血[压糖脂]|减肥|瘦身|美白|祛斑|秒杀|必买|必吃|必喝|必入|必备|爆款|销量冠军'
    r'|天下第一|独一无二|无与伦比|前所未有|闭眼入|吊打|碾压|好吃到哭|无可挑剔|天花板')

NEED_SOURCE = ('祖传', '秘方', '非遗', '老字号', '正宗', '地道', '纯手工', '手工', '纯天然', '天然', '有机',
               '无添加', '零添加', '进口', '原产', '现做', '现磨', '现熬', '现烤', '现炸', '网红', '独家', '限量',
               '明星同款', '匠心', '传承', '百年', '手绘', '原创', '古法', '野生', '农家', '自家', '特级', '精选',
               '新鲜', '健康', '营养', '低糖', '无糖', '零糖')

_SPLIT_END = '，,。；;！!？?、'


def check(text, source=None, extra_numbers=(), absolute_only=False):
    """返回命中列表 [{'word','reason'}]。source 为摊主原话；absolute_only 用于摊主亲手改的字。"""
    text = nfkc(text)
    hits = []
    for m in ABSOLUTE.finditer(text):
        hits.append({'word': m.group(0), 'reason': '属于绝对化或夸大说法'})
    if not absolute_only and source is not None:
        src = compact(source)
        for w in NEED_SOURCE:
            if w in text and w not in src and not any(w in h['word'] for h in hits):
                # “纯手工”命中后，不再重复报“手工”
                if any(w != o and w in o and o in text and o not in src for o in NEED_SOURCE):
                    continue
                hits.append({'word': w, 'reason': '摊主原话里没有这个说法'})
        allowed = numbers(source) | {str(x) for x in extra_numbers}
        for n in sorted(numbers(text) - allowed):
            hits.append({'word': n, 'reason': '摊主原话里没有这个数字'})
    return hits


def sanitize(text, source=None, extra_numbers=(), absolute_only=False):
    """删去含问题说法的小句，返回 (干净文字, 命中列表)。"""
    text = soft(text).strip()
    hits = check(text, source, extra_numbers, absolute_only)
    if not hits:
        return text, []
    kept = []
    for c in clauses(text):
        if not check(c, source, extra_numbers, absolute_only):
            kept.append(c)
    out = ''.join(kept).strip()
    out = strip_punct(out)
    if out and not re.search(r'[。！!？?]$', out):
        out += '。'
    return out, hits


def describe(hits):
    words = '、'.join(dict.fromkeys('「%s」' % h['word'] for h in hits))
    reasons = '；'.join(dict.fromkeys(h['reason'] for h in hits))
    return words, reasons
