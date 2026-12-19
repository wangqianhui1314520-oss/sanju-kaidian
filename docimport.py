"""三句开店 · 资料导入：把各种格式的文件读成纯文本（零第三方依赖）。

- 纯文本类：txt / md / csv / tsv / json / xml / html / eml / rtf / yaml / ini / log …
- Word（.docx）、Excel（.xlsx）、PPT（.pptx）：直接用标准库解开 zip 里的 XML
- PDF：装了 PyMuPDF 时读得最全；没装时用标准库做轻量文字层提取
- 图片（png / jpg / jpeg / bmp / webp / gif / tif）：调用 Windows 自带中文 OCR（不联网）
- zip：把里面的文件逐个读出来
"""
import base64
import html as _html
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import zipfile
import zlib
import xml.etree.ElementTree as ET

MAX_CHARS = 16000          # 单个文件最多读这么多字，超出截断（避免撑爆模型上下文）
MAX_FILES = 8              # 一次最多导入几个文件
MAX_BYTES = 20 * 1024 * 1024  # 单个文件上限 20MB

TEXT_EXT = {'.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.xml', '.html', '.htm',
            '.eml', '.rtf', '.log', '.yaml', '.yml', '.ini', '.cfg', '.srt', '.vtt'}
DOCX_EXT = {'.docx', '.docm'}
XLSX_EXT = {'.xlsx', '.xlsm'}
PPTX_EXT = {'.pptx', '.pptm'}
PDF_EXT = {'.pdf'}
IMAGE_EXT = {'.png', '.jpg', '.jpeg', '.bmp', '.webp', '.gif', '.tif', '.tiff'}
ZIP_EXT = {'.zip'}
SUPPORTED = TEXT_EXT | DOCX_EXT | XLSX_EXT | PPTX_EXT | PDF_EXT | IMAGE_EXT | ZIP_EXT


def _local(tag):
    return tag.rsplit('}', 1)[-1]


def _clean(text):
    text = (text or '').replace('\r\n', '\n').replace('\r', '\n').replace('\u3000', ' ').replace('\ufeff', '')
    lines = [re.sub(r'[ \t]+', ' ', ln).strip() for ln in text.split('\n')]
    out, blank = [], False
    for ln in lines:
        if not ln:
            if not blank and out:
                out.append('')
            blank = True
        else:
            out.append(ln)
            blank = False
    return '\n'.join(out).strip()


def _decode(data):
    if data[:3] == b'\xef\xbb\xbf':
        return data[3:].decode('utf-8', 'replace')
    if data[:2] in (b'\xff\xfe', b'\xfe\xff'):
        return data.decode('utf-16', 'replace')
    for enc in ('utf-8', 'gb18030', 'big5'):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode('utf-8', 'replace')


def _html_text(s):
    s = re.sub(r'(?is)<(script|style|noscript)[^>]*>.*?</\1>', ' ', s)
    s = re.sub(r'(?i)<br\s*/?>|</p>|</div>|</tr>|</h[1-6]>|</li>|</table>', '\n', s)
    s = re.sub(r'(?i)</t[dh]>', '\t', s)
    s = re.sub(r'<[^>]+>', '', s)
    return _html.unescape(s)


def _rtf_text(s):
    s = re.sub(r'\\par[d]?', '\n', s)
    s = re.sub(r'\\u(-?\d+)\??', lambda m: chr(int(m.group(1)) % 65536), s)
    s = re.sub(r'\\[a-zA-Z]+-?\d* ?', '', s)
    s = s.replace('{', '').replace('}', '')
    return s


_W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'


def _docx_text(data):
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ValueError('不是有效的 Word（.docx）文件')
    with z:
        names = z.namelist()
        part = 'word/document.xml' if 'word/document.xml' in names else None
        if not part:
            raise ValueError('这个 Word 文件里没找到正文（.doc 老格式请另存为 .docx）')
        try:
            root = ET.fromstring(z.read(part))
        except ET.ParseError:
            raise ValueError('这个 Word 文件打不开，可能已损坏')
        lines = []
        for p in root.iter(_W + 'p'):
            buf = []
            for node in p.iter():
                if node.tag == _W + 't':
                    buf.append(node.text or '')
                elif node.tag == _W + 'tab':
                    buf.append('\t')
                elif node.tag == _W + 'br':
                    buf.append('\n')
            t = ''.join(buf).strip()
            if t:
                lines.append(t)
        return '\n'.join(lines)


def _xlsx_text(data):
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ValueError('不是有效的 Excel（.xlsx）文件')
    with z:
        names = z.namelist()
        shared = []
        if 'xl/sharedStrings.xml' in names:
            try:
                root = ET.fromstring(z.read('xl/sharedStrings.xml'))
                for si in root:
                    if _local(si.tag) == 'si':
                        shared.append(''.join(t.text or '' for t in si.iter() if _local(t.tag) == 't'))
            except ET.ParseError:
                pass
        sheets = sorted([n for n in names if re.match(r'xl/worksheets/sheet\d+\.xml$', n)],
                        key=lambda n: int(re.search(r'(\d+)\.xml$', n).group(1)))
        if not sheets:
            raise ValueError('这个 Excel 文件里没找到工作表（.xls 老格式请另存为 .xlsx）')
        out = []
        for n in sheets:
            try:
                root = ET.fromstring(z.read(n))
            except ET.ParseError:
                continue
            for row in root.iter():
                if _local(row.tag) != 'row':
                    continue
                vals = []
                for c in row:
                    if _local(c.tag) != 'c':
                        continue
                    t = c.get('t') or ''
                    v = None
                    for ch in c:
                        if _local(ch.tag) == 'v':
                            v = ch.text
                        elif _local(ch.tag) == 'is':
                            v = ''.join(x.text or '' for x in ch.iter() if _local(x.tag) == 't')
                    if v is None:
                        continue
                    if t == 's':
                        try:
                            v = shared[int(v)]
                        except (ValueError, IndexError):
                            pass
                    vals.append(str(v).strip())
                if any(vals):
                    out.append('\t'.join(vals))
        return '\n'.join(out)


def _pptx_text(data):
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ValueError('不是有效的 PPT（.pptx）文件')
    with z:
        slides = sorted([n for n in z.namelist() if re.match(r'ppt/slides/slide\d+\.xml$', n)],
                        key=lambda n: int(re.search(r'(\d+)\.xml$', n).group(1)))
        if not slides:
            raise ValueError('这个 PPT 文件里没找到幻灯片（.ppt 老格式请另存为 .pptx）')
        out = []
        for i, n in enumerate(slides, 1):
            try:
                root = ET.fromstring(z.read(n))
            except ET.ParseError:
                continue
            lines = []
            for p in root.iter():
                if _local(p.tag) != 'p':
                    continue
                buf = ''.join(t.text or '' for t in p.iter() if _local(t.tag) == 't').strip()
                if buf:
                    lines.append(buf)
            if lines:
                out.append(f'【第 {i} 页】\n' + '\n'.join(lines))
        return '\n'.join(out)


def _pdf_naive(data):
    """没装 PyMuPDF 时的兜底：只读内容流里 BT…ET 之间的文字字面量（简单 PDF）。"""
    parts = []
    for m in re.finditer(rb'stream\r?\n(.*?)\r?\nendstream', data, re.S):
        raw = m.group(1)
        try:
            chunk = zlib.decompress(raw)
        except Exception:
            chunk = raw
        for seg in re.finditer(rb'BT(.*?)ET', chunk, re.S):
            body = seg.group(1)
            buf = []
            for s in re.finditer(rb'\((?:\\.|[^\\()])*\)', body):
                t = s.group(0)[1:-1]
                t = t.replace(rb'\(', b'(').replace(rb'\)', b')').replace(rb'\\', b'\\')
                try:
                    buf.append(t.decode('utf-8'))
                except UnicodeDecodeError:
                    buf.append(t.decode('latin-1'))
            if buf:
                parts.append(''.join(buf))
    return '\n'.join(parts)


def _pdf_text(data):
    try:
        import fitz  # PyMuPDF（可选依赖：有就用，读得最全）
    except Exception:
        fitz = None
    if fitz is not None:
        try:
            doc = fitz.open(stream=data, filetype='pdf')
            try:
                text = '\n'.join(page.get_text('text') for page in doc)
                if text.strip():
                    return text
            finally:
                doc.close()
        except Exception:
            pass
    return _pdf_naive(data)


_OCR_PS = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $null = $task.Wait(-1); $task.Result }
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('zh-Hans-CN'))
if ($engine -eq $null) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
$max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
$out = @()
foreach ($p in ($env:SANTOU_OCR_FILES | ConvertFrom-Json)) {
  try {
    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile])
    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $w = $dec.OrientedPixelWidth; $h = $dec.OrientedPixelHeight; $s = 1.0
    if ($w -gt $max -or $h -gt $max) { $s = [Math]::Min($max / $w, $max / $h) }
    if ([Math]::Max($w, $h) -le 2000) { $s = [Math]::Min(2.0, $max / [Math]::Max($w, $h)) }
    $tf = New-Object Windows.Graphics.Imaging.BitmapTransform
    $tf.ScaledWidth = [uint32][Math]::Max(1, [Math]::Floor($dec.PixelWidth * $s)); $tf.ScaledHeight = [uint32][Math]::Max(1, [Math]::Floor($dec.PixelHeight * $s))
    $bmp = Await ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tf, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    $lines = @($res.Lines | ForEach-Object { $_.Text })
    $out += [pscustomobject]@{ path = $p; text = ($lines -join [Environment]::NewLine) }
    $stream.Dispose()
  } catch { $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }; $out += [pscustomobject]@{ path = $p; text = $null; error = $e.Message } }
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($out) -Compress -Depth 3))
"""


def _ocr_spaces(text):
    """Windows 中文 OCR 会在每个字之间加空格：中文行里只保留两个英文字母之间的空格。"""
    lines = []
    for line in str(text or '').splitlines():
        if len(re.findall(r'[\u4e00-\u9fff]', line)) < 2:
            lines.append(line)
            continue
        def repl(m):
            i, j = m.start(), m.end()
            if i > 0 and j < len(line) and re.match(r'[A-Za-z]', line[i - 1]) and re.match(r'[A-Za-z]', line[j]):
                return ' '
            return ''
        lines.append(re.sub(r' +', repl, line))
    return '\n'.join(lines)


def _image_text(data, ext):
    if sys.platform != 'win32':
        raise ValueError('当前系统不能做图片文字识别，请把图片里的文字复制成文本再导入')
    suffix = ext if ext in ('.png', '.jpg', '.jpeg', '.bmp', '.webp', '.gif', '.tif', '.tiff') else '.png'
    fd, path = tempfile.mkstemp(suffix=suffix, prefix='santou-ocr-')
    try:
        with os.fdopen(fd, 'wb') as fh:
            fh.write(data)
        env = dict(os.environ, SANTOU_OCR_FILES=json.dumps([path]))
        flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
        try:
            r = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', _OCR_PS],
                               capture_output=True, timeout=90, env=env,
                               creationflags=flags if sys.platform == 'win32' else 0)
        except (subprocess.TimeoutExpired, OSError):
            raise ValueError('图片文字识别超时，请把图片里的文字复制成文本再导入')
        raw = (r.stdout or b'').decode('utf-8', 'ignore').strip()
        try:
            data_json = json.loads(raw[raw.index('['):])
        except Exception:
            raise ValueError('本机图片文字识别不可用，请把图片里的文字复制成文本再导入')
        item = data_json[0] if isinstance(data_json, list) and data_json else {}
        text = _ocr_spaces(item.get('text') or '')
        if not text.strip():
            raise ValueError('图片里没有认出文字' + ('（' + str(item.get('error')) + '）' if item.get('error') else '，请换一张清晰些的图或复制成文本'))
        return text
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass


def _zip_text(data, depth=0):
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ValueError('不是有效的 zip 压缩包')
    parts = []
    with z:
        for info in z.infolist():
            if info.is_dir() or info.file_size > MAX_BYTES:
                continue
            base = os.path.basename(info.filename)
            if not base or base.startswith('.') or '__MACOSX' in info.filename or base.startswith('~$'):
                continue
            ext = os.path.splitext(base)[1].lower()
            if ext not in SUPPORTED or (ext in ZIP_EXT and depth >= 1):
                continue
            try:
                sub = _text_of(base, z.read(info), depth + 1)
            except ValueError:
                continue
            if sub.strip():
                parts.append(f'【{base}】\n{sub.strip()}')
            if len(parts) >= 20:
                break
    return '\n\n'.join(parts)


def _text_of(name, data, depth=0):
    ext = os.path.splitext(name)[1].lower()
    if ext in TEXT_EXT:
        text = _decode(data)
        if ext in ('.html', '.htm'):
            text = _html_text(text)
        elif ext == '.rtf':
            text = _rtf_text(text)
        return text
    if ext in DOCX_EXT:
        return _docx_text(data)
    if ext in XLSX_EXT:
        return _xlsx_text(data)
    if ext in PPTX_EXT:
        return _pptx_text(data)
    if ext in PDF_EXT:
        return _pdf_text(data)
    if ext in IMAGE_EXT:
        return _image_text(data, ext)
    if ext in ZIP_EXT:
        return _zip_text(data, depth)
    # 没有扩展名时按内容猜一猜（纯文本 / zip）
    if ext == '':
        if data[:2] == b'PK':
            return _zip_text(data, depth)
        try:
            data.decode('utf-8')
            return _decode(data)
        except UnicodeDecodeError:
            raise ValueError('看不出这是什么格式的文件')
    raise ValueError('暂不支持这种格式（支持 Word / Excel / PPT / PDF / 图片 / txt / md / csv / json / html / zip 等）')


def read_file(name, data):
    """单个文件 → {'name','ok','chars','text','note'}；读不出来抛 ValueError（中文原因）。"""
    ext = os.path.splitext(name)[1].lower()
    text = _clean(_text_of(name, data))
    if not text.strip():
        hint = '（如果这是扫描件 PDF，请截成图片再导入）' if ext == '.pdf' else ''
        raise ValueError('文件里没有读到文字' + hint)
    note = ''
    if len(text) > MAX_CHARS:
        text = text[:MAX_CHARS]
        note = f'内容较长，只读了前 {MAX_CHARS} 字'
    return {'name': name, 'ok': True, 'chars': len(text), 'text': text, 'note': note,
            'ext': ext.lstrip('.') or '文本'}


def read_files(files):
    """files: [{'name': 文件名, 'data': base64 字符串}] → (合并后的纯文本, 每个文件的结果列表)。"""
    results, parts = [], []
    for f in (files or [])[:MAX_FILES]:
        name = os.path.basename(str((f or {}).get('name') or '未命名'))
        if not name:
            name = '未命名'
        try:
            b64 = str((f or {}).get('data') or '')
            if b64.startswith('data:') and ',' in b64:
                b64 = b64.split(',', 1)[1]
            raw = base64.b64decode(b64)
        except Exception:
            results.append({'name': name, 'ok': False, 'error': '文件内容不是有效的 base64'})
            continue
        if not raw:
            results.append({'name': name, 'ok': False, 'error': '文件是空的'})
            continue
        if len(raw) > MAX_BYTES:
            results.append({'name': name, 'ok': False, 'error': '文件超过 20MB，太大了'})
            continue
        try:
            item = read_file(name, raw)
            results.append(item)
            parts.append(f'【文件：{name}】\n{item["text"]}')
        except ValueError as e:
            results.append({'name': name, 'ok': False, 'error': str(e)})
        except Exception as e:  # noqa: BLE001 — 单个文件坏了不影响其它文件
            results.append({'name': name, 'ok': False, 'error': '读取失败：' + type(e).__name__})
    combined = _clean('\n\n'.join(parts))
    return combined, results