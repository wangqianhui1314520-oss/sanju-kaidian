import { priceText } from './format';
import { drawQR } from './qr';
import type { Shop } from './schemas';

/* 摊位码海报：1080×1520，可打印贴在摊位上。和旧版画面一致，只把二维码库换成了 npm 的 qrcode。 */

const POSTER_THEME: Record<string, [string, string, string]> = {
  brick: ['#b4442a', '#d8623e', '#fdeee6'],
  amber: ['#d4500f', '#f2a516', '#fff3e3'],
  teal: ['#0d7a87', '#3fb7b0', '#e4f6f5'],
  green: ['#2f8a3e', '#8cc63f', '#ecf8e6'],
  indigo: ['#3b55c9', '#7d93f2', '#edf0ff'],
  rose: ['#c2285e', '#f2759e', '#fff0f5'],
  slate: ['#4f5b66', '#8fa0ad', '#f0f3f5'],
};
const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const ch of text) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = ch;
      if (lines.length === maxLines) break;
    } else {
      line = test;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && lines.join('').length < text.length) {
    let last = lines[maxLines - 1];
    while (last && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = last + '…';
  }
  return lines;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export async function makePoster(shop: Shop, url: string): Promise<Blob> {
  const W = 1080;
  const H = 1520;
  const col = POSTER_THEME[shop.theme] || POSTER_THEME.slate;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('这台设备画不了海报');

  ctx.fillStyle = '#fff9f2';
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, W, 640);
  g.addColorStop(0, col[0]);
  g.addColorStop(1, col[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 640);

  // 遮阳棚的波浪边
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = '#fff';
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.arc(80 + i * 130, 640, 70, Math.PI, 0);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.font = `600 34px ${FONT}`;
  ctx.fillText('黎黄陂路 OPC 市集', 80, 72);
  ctx.fillStyle = '#fff';
  ctx.font = `800 96px ${FONT}`;
  wrap(ctx, shop.shopName, W - 160, 1).forEach((l) => ctx.fillText(l, 80, 128));
  ctx.font = `500 40px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.fillText((shop.owner ? '摊主 · ' + shop.owner + '　' : '') + shop.category, 80, 250);
  ctx.font = `400 34px ${FONT}`;
  wrap(ctx, shop.intro || '', W - 160, 2).forEach((l, k) => ctx.fillText(l, 80, 318 + k * 50));

  const qs = 600;
  const qx = (W - qs) / 2;
  const qy = 470;
  ctx.save();
  ctx.shadowColor = 'rgba(60,30,10,.18)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = '#fff';
  roundRect(ctx, qx - 30, qy - 30, qs + 60, qs + 60, 36);
  ctx.fill();
  ctx.restore();

  const q = await drawQR(document.createElement('canvas'), url, qs, '#1d1410');
  ctx.drawImage(q, qx, qy, qs, qs);

  ctx.fillStyle = col[0];
  ctx.font = `800 52px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('扫码看店 · 问问店铺', W / 2, qy + qs + 70);
  ctx.fillStyle = '#5a4738';
  ctx.font = `500 34px ${FONT}`;
  let y = qy + qs + 150;
  if (shop.hoursText) {
    ctx.fillText('出摊　' + shop.hoursText, W / 2, y);
    y += 54;
  }
  const top = shop.products
    .slice(0, 3)
    .map((p) => p.name + ' ' + priceText(p))
    .join('　');
  if (top) {
    wrap(ctx, top, W - 140, 2).forEach((l) => {
      ctx.fillText(l, W / 2, y);
      y += 50;
    });
  }
  ctx.fillStyle = '#8b7768';
  ctx.font = `400 28px ${FONT}`;
  ctx.fillText(
    '三句开店 · 摊主说三句话开的店　' + (shop.payment.length ? '支持' + shop.payment.join('、') : ''),
    W / 2,
    H - 70,
  );

  return new Promise<Blob>((resolve, reject) => {
    cv.toBlob((b) => (b ? resolve(b) : reject(new Error('海报生成失败'))), 'image/png');
  });
}

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
  } finally {
    ta.remove();
  }
}
