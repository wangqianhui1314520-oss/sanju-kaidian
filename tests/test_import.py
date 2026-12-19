"""资料导入自测：python -B -X utf8 -m unittest tests.test_import -v

不调用云端模型：验证各种格式能读出文字、规则兜底能出草稿、读不出来时给中文提示。
"""
import base64
import io
import sys
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import docimport  # noqa: E402
import extract  # noqa: E402


def _zip(parts):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        for name, data in parts.items():
            z.writestr(name, data)
    return buf.getvalue()


def make_docx(lines):
    body = ''.join('<w:p><w:r><w:t>' + ln.replace('&', '&amp;').replace('<', '&lt;') + '</w:t></w:r></w:p>' for ln in lines)
    doc = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
           '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '</w:body></w:document>')
    return _zip({'word/document.xml': doc})


def make_xlsx(rows):
    xml_rows = []
    for r, row in enumerate(rows, 1):
        cells = []
        for c, v in enumerate(row):
            ref = chr(65 + c) + str(r)
            if isinstance(v, (int, float)):
                cells.append(f'<c r="{ref}"><v>{v}</v></c>')
            else:
                cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{v}</t></is></c>')
        xml_rows.append(f'<row r="{r}">' + ''.join(cells) + '</row>')
    sheet = ('<?xml version="1.0" encoding="UTF-8"?>'
             '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
             + ''.join(xml_rows) + '</sheetData></worksheet>')
    return _zip({'xl/worksheets/sheet1.xml': sheet})


class ImportTest(unittest.TestCase):
    def test_text_and_encoding(self):
        raw = '老周糖画\n糖画 15 元一个\n周六周日 14:00-21:00 出摊'.encode('gb18030')
        out = docimport.read_file('糖画菜单.txt', raw)
        self.assertTrue(out['ok'])
        self.assertIn('糖画 15 元一个', out['text'])

    def test_html_strip(self):
        out = docimport.read_file('菜单.html', '<html><style>p{}</style><body><h1>老周糖画</h1><p>糖画15元</p></body></html>'.encode('utf-8'))
        self.assertIn('老周糖画', out['text'])
        self.assertIn('糖画15元', out['text'])
        self.assertNotIn('<', out['text'])

    def test_docx(self):
        data = make_docx(['陈阿婆米酒', '原味米酒 12 元一碗', '周五到周日 15:00-21:00 出摊'])
        out = docimport.read_file('菜单.docx', data)
        self.assertIn('原味米酒 12 元一碗', out['text'])
        self.assertEqual(out['ext'], 'docx')

    def test_xlsx(self):
        data = make_xlsx([['商品', '价格'], ['糖画', 15], ['龙须酥', 10]])
        out = docimport.read_file('价目表.xlsx', data)
        self.assertIn('糖画 15', out['text'])
        self.assertIn('龙须酥 10', out['text'])

    def test_zip(self):
        inner = make_docx(['桂花米酒 15 元一碗'])
        data = _zip({'菜单/米酒.docx': inner, '说明.txt': '可以自带杯子，减 2 元'})
        out = docimport.read_file('资料包.zip', data)
        self.assertIn('桂花米酒 15 元一碗', out['text'])
        self.assertIn('自带杯子', out['text'])

    def test_unsupported_and_empty(self):
        with self.assertRaises(ValueError):
            docimport.read_file('程序.exe', b'MZ\x90\x00\x03\x00')
        with self.assertRaises(ValueError):
            docimport.read_file('空白.txt', b'   \n  ')

    def test_read_files_skips_bad_but_keeps_good(self):
        files = [
            {'name': '坏的.exe', 'data': base64.b64encode(b'MZ\x90\x00\x03').decode()},
            {'name': '好的.txt', 'data': base64.b64encode('糖画 15 元一个'.encode('utf-8')).decode()},
        ]
        text, results = docimport.read_files(files)
        self.assertIn('糖画 15 元一个', text)
        self.assertEqual([r['ok'] for r in results], [False, True])
        self.assertIn('暂不支持', results[0]['error'])

    def test_build_from_material_rule_fallback(self):
        text = '老周糖画\n糖画 15 元一个\n周六周日 14:00-21:00 出摊，微信支付宝都行'
        draft, issues, meta = extract.build_from_material(text, use_ai=False)
        self.assertTrue(meta.get('import'))
        self.assertEqual(meta['source'], 'rule')
        self.assertIn('shopName', draft)
        self.assertTrue(draft.get('hoursText'))
        ss = extract.sentences_from_draft(draft)
        self.assertEqual(len(ss), 3)


if __name__ == '__main__':
    unittest.main()