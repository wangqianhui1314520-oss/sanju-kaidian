import QRCode from 'qrcode';

/** 在 canvas 上画二维码：四周留 4 格白边，深色用近黑（不跟主题色，保证扫得出来） */
export async function drawQR(canvas: HTMLCanvasElement, text: string, size: number, dark = '#1d1410'): Promise<HTMLCanvasElement> {
  await QRCode.toCanvas(canvas, text, {
    errorCorrectionLevel: 'M',
    margin: 4,
    width: size,
    color: { dark, light: '#ffffff' },
  });
  // qrcode 库会往 canvas 上写内联宽高（style.width/height），会盖掉类名里的尺寸；这里清掉，显示大小交给 CSS
  canvas.style.width = '';
  canvas.style.height = '';
  return canvas;
}
