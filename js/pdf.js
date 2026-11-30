// Nạp PDF.js từ thư mục lib/ (không dùng CDN để chạy offline)
import * as pdfjsLib from '../lib/pdfjs/pdf.min.mjs';

const base = new URL('../lib/pdfjs/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';

export { pdfjsLib };

// Mở PDF từ Blob. Hỏi mật khẩu nếu file có khoá.
export async function openPdf(blob) {
  const data = new Uint8Array(await blob.arrayBuffer());
  const task = pdfjsLib.getDocument({
    data,
    cMapUrl: base + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: base + 'standard_fonts/',
    isEvalSupported: false,
  });
  task.onPassword = (updatePassword, reason) => {
    const msg = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD
      ? 'Sai mật khẩu, nhập lại:' : 'File PDF có mật khẩu. Nhập mật khẩu:';
    const pw = prompt(msg);
    if (pw === null) task.destroy();
    else updatePassword(pw);
  };
  return task.promise;
}

// Vẽ trang 1 thành ảnh bìa nhỏ (JPEG)
export async function makeCover(pdf, width = 240) {
  const page = await pdf.getPage(1);
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / vp1.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.8));
  canvas.width = canvas.height = 0; // giải phóng bộ nhớ trên iOS
  page.cleanup();
  return blob;
}
