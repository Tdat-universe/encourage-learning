// Chế độ "Đọc dạng chữ": rút chữ khỏi PDF rồi dàn lại như sách điện tử.
// Cỡ chữ to hơn → app tự chia lại trang → số trang tăng lên.

// Tăng số này nếu đổi cách tách chữ (để app tách lại thay vì dùng bản đã lưu)
export const TEXT_VERSION = 3;

const TERMINAL = /[.!?…:;"”»)\]]$/;
// Tiêu đề: 'Chương 1', 'PHẦN MỘT', 'Hồi thứ ba', 'Chapter IV'… – phải có số/thứ tự đi kèm,
// để câu thường như 'quyển sách này…' không bị nhận nhầm.
const HEADING_WORD = /^(chương|phần|hồi|quyển|tập|chapter|part)\s+([0-9]+|[ivxlcdm]+|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|cuối|thứ\s+\S+)(\s*[:.\-–—]|\s*$)/i;
const isUpper = (t) => t === t.toUpperCase() && /\p{L}{2}/u.test(t);
// Dòng đứng riêng là tiêu đề quen thuộc
const HEADING_LINE = /^(mục lục|lời (nói đầu|giới thiệu|tựa|bạt)|phụ lục|prologue|epilogue|vào truyện)\s*$/i;

// ---------- Tách chữ thành đoạn văn ----------
// Trả về [{ t: 'nội dung', p: trang PDF (0-based), h: 1 nếu là tiêu đề }]
export async function extractParagraphs(pdf, onProgress) {
  const n = pdf.numPages;
  const pages = [];

  // 1) Gom các mảnh chữ thành từng dòng (theo toạ độ y)
  for (let p = 1; p <= n; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const lines = [];
    let cur = null;
    const push = () => { if (cur) { cur.t = cur.t.replace(/\s+/g, ' ').trim(); if (cur.t) lines.push(cur); } cur = null; };
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const [, , c, d, x, y] = it.transform;
      const hh = Math.hypot(c, d) || it.height || 10;
      if (cur && Math.abs(y - cur.y) > Math.max(hh, cur.h) * 0.5) push();
      if (it.str) {
        if (!cur) cur = { t: '', x, y, h: hh, right: x };
        // Chèn dấu cách nếu 2 mảnh chữ cách nhau
        if (cur.t && !/\s$/.test(cur.t) && !/^\s/.test(it.str) && x - cur.right > hh * 0.12) cur.t += ' ';
        cur.t += it.str;
        cur.x = Math.min(cur.x, x);
        cur.right = Math.max(cur.right, x + (it.width || 0));
        cur.h = Math.max(cur.h, hh);
      }
      if (it.hasEOL) push();
    }
    push();
    pages.push(lines);
    page.cleanup();
    if (p % 5 === 0 || p === n) onProgress?.(p, n);
  }

  // 2) Bỏ tiêu đề/chân trang lặp lại (tên sách, số trang, địa chỉ web…)
  const key = (t) => t.toLowerCase().replace(/\d+/g, '').replace(/\s+/g, ' ').trim();
  const freq = new Map();
  for (const lines of pages) {
    for (const l of [...lines.slice(0, 2), ...lines.slice(-2)]) {
      const k = key(l.t);
      freq.set(k, (freq.get(k) || 0) + 1);
    }
  }
  const minRepeat = Math.max(3, Math.floor(n * 0.25));
  for (const lines of pages) {
    for (const idx of [0, 1, lines.length - 2, lines.length - 1]) {
      const l = lines[idx];
      if (!l) continue;
      const k = key(l.t);
      if (/^[\divxlc\s\-–—/.]+$/i.test(l.t) && l.t.length < 12) l.drop = true; // số trang
      else if (k && freq.get(k) >= minRepeat) l.drop = true;
    }
  }

  // Cỡ chữ thân bài (trung vị) để nhận ra tiêu đề chữ to
  const hs = pages.flat().map((l) => l.h).sort((a, b) => a - b);
  const bodyH = hs[Math.floor(hs.length / 2)] || 10;

  // 3) Ghép dòng thành đoạn
  const paras = [];
  let para = null, prev = null;
  const flush = () => { if (para?.t.trim()) paras.push(para); para = null; };

  pages.forEach((all, p) => {
    const lines = all.filter((l) => !l.drop);
    if (!lines.length) return;
    // Lề trái thường gặp và lề phải xa nhất của trang
    const xs = lines.map((l) => Math.round(l.x)).sort((a, b) => a - b);
    const left = xs[Math.floor(xs.length * 0.2)];
    const rights = lines.map((l) => l.right).sort((a, b) => a - b);
    const right = rights[Math.floor(rights.length * 0.9)];

    lines.forEach((l, i) => {
      const isHeading = l.t.length < 80 && (l.h > bodyH * 1.25 || HEADING_WORD.test(l.t) || HEADING_LINE.test(l.t)
        || (isUpper(l.t) && /^(chương|phần|hồi|quyển|tập|chapter|part)\s/i.test(l.t)));
      const indented = l.x > left + bodyH * 0.8;
      const prevShort = prev && prev.right < right - bodyH * 2.5;
      const bigGap = i > 0 && prev && (prev.y - l.y) > prev.h * 1.9;
      const newPara = !para || isHeading || prev?.heading || indented || bigGap
        || (prevShort && (i > 0 || TERMINAL.test(prev.t)));

      if (newPara) {
        flush();
        para = { t: l.t, p };
        if (isHeading) para.h = 1;
      } else if (/[A-Za-z]-$/.test(para.t) && /^[a-z]/.test(l.t)) {
        para.t = para.t.slice(0, -1) + l.t; // nối chữ bị ngắt bằng gạch nối
      } else {
        para.t += ' ' + l.t;
      }
      prev = { ...l, heading: isHeading };
    });
  });
  flush();
  // Ghép dấu thanh rời (vd. 'ê' + dấu huyền) thành chữ hoàn chỉnh 'ề' để hiển thị đúng
  for (const pa of paras) pa.t = pa.t.replace(/\s+(\p{M})/gu, '$1').normalize('NFC');
  return paras;
}

// ---------- Màn hình đọc dạng chữ ----------
export class TextView {
  // root: #text-view; cb: { onChange(page, total, paraIndex), onTap() }
  constructor(root, cb) {
    this.root = root;
    this.vp = root.querySelector('.tv-viewport');
    this.content = root.querySelector('.tv-content');
    this.cb = cb;
    this.els = [];
    this.layout = 'paged';
    this.page = 1;
    this.total = 1;
    this.step = 1;
    this.pad = 20;
    this.bindTouch();
    this.vp.addEventListener('scroll', () => {
      if (this.layout !== 'scroll' || this.raf) return;
      this.raf = requestAnimationFrame(() => { this.raf = 0; this.updateFromScroll(); });
    }, { passive: true });
  }

  setParas(paras) {
    const frag = document.createDocumentFragment();
    this.els = paras.map((pa, i) => {
      const el = document.createElement(pa.h ? 'h3' : 'p');
      el.textContent = pa.t;
      el.dataset.i = i;
      frag.append(el);
      return el;
    });
    this.content.replaceChildren(frag);
  }

  clear() { this.content.replaceChildren(); this.els = []; }

  setStyle({ fs, lh, ff }) {
    const s = this.content.style;
    s.fontSize = `${fs}px`;
    s.lineHeight = String(lh);
    this.content.dataset.font = ff;
  }

  setLayout(layout) {
    this.layout = layout;
    this.root.classList.toggle('tv-paged', layout === 'paged');
    this.root.classList.toggle('tv-scroll', layout === 'scroll');
  }

  // Dàn trang lại (sau khi đổi cỡ chữ, xoay máy…) và giữ đoạn đang đọc
  relayout(keepPara = 0) {
    const vp = this.vp, c = this.content, pad = this.pad;
    c.style.transition = 'none';
    if (this.layout === 'paged') {
      const w = vp.clientWidth - pad * 2;
      c.style.width = `${w}px`;
      c.style.height = `${vp.clientHeight}px`;
      c.style.columnWidth = `${w}px`;
      c.style.columnGap = `${pad * 2}px`;
      this.step = vp.clientWidth;
      // Số trang = số cột
      this.total = Math.max(1, Math.round((c.scrollWidth + pad * 2) / this.step));
    } else {
      c.style.width = c.style.height = c.style.columnWidth = c.style.columnGap = '';
      c.style.transform = '';
      this.total = Math.max(1, Math.ceil(c.scrollHeight / vp.clientHeight));
    }
    this.goToPara(keepPara);
  }

  // Trang (1-based) chứa đầu đoạn i
  pageOfPara(i) {
    const el = this.els[i];
    if (!el) return 1;
    if (this.layout === 'paged') {
      // Lấy vị trí dòng chữ đầu tiên thật sự (offsetLeft có thể trỏ về cuối cột trước
      // khi đoạn bắt đầu ngay đầu cột mới)
      const rect = [...el.getClientRects()].find((r) => r.height > 1 && r.width > 1);
      if (!rect) return Math.floor((el.offsetLeft - this.pad + 2) / this.step) + 1;
      const x = rect.left - this.content.getBoundingClientRect().left;
      return Math.floor((x + 2) / this.step) + 1;
    }
    return Math.floor(el.offsetTop / this.vp.clientHeight) + 1;
  }

  // Đoạn đang ở đầu trang hiện tại (tìm nhị phân)
  currentPara() {
    if (!this.els.length) return 0;
    let lo = 0, hi = this.els.length - 1;
    if (this.layout === 'paged') {
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (this.pageOfPara(mid) <= this.page) lo = mid; else hi = mid - 1;
      }
      // lùi về đoạn đầu tiên có mặt trên trang này
      while (lo > 0 && this.pageOfPara(lo - 1) === this.page) lo--;
    } else {
      const y = this.vp.scrollTop + 4;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (this.els[mid].offsetTop <= y) lo = mid; else hi = mid - 1;
      }
    }
    return lo;
  }

  goToPara(i) {
    i = Math.max(0, Math.min(i, this.els.length - 1));
    if (this.layout === 'paged') this.goToPage(this.pageOfPara(i), false, i);
    else {
      this.vp.scrollTop = Math.max(0, (this.els[i]?.offsetTop || 0) - 8);
      this.updateFromScroll(true);
    }
  }

  // para: đoạn đang đọc (nếu biết sẵn) – giữ nguyên để đổi cỡ chữ nhiều lần không bị trôi
  goToPage(n, animate = false, para = null) {
    n = Math.max(1, Math.min(Math.round(n) || 1, this.total));
    if (this.layout === 'scroll') {
      this.vp.scrollTop = (n - 1) * this.vp.clientHeight;
      this.updateFromScroll(true);
      return;
    }
    this.page = n;
    const c = this.content;
    c.style.transition = animate ? 'transform 0.3s cubic-bezier(.25,.1,.25,1)' : 'none';
    c.style.transform = `translateX(${-(n - 1) * this.step}px)`;
    this.cb.onChange(this.page, this.total, para ?? this.currentPara());
  }

  next() { if (this.page < this.total) this.goToPage(this.page + 1, true); }
  prev() { if (this.page > 1) this.goToPage(this.page - 1, true); }

  updateFromScroll(force) {
    const p = Math.floor((this.vp.scrollTop + 4) / this.vp.clientHeight) + 1;
    if (force || p !== this.page) {
      this.page = Math.min(p, this.total);
      this.cb.onChange(this.page, this.total, this.currentPara());
    }
  }

  // Vuốt ngang để lật trang, chạm để ẩn/hiện thanh công cụ
  bindTouch() {
    let sw = null;
    this.vp.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { sw = null; return; }
      const t = e.touches[0];
      sw = { x: t.clientX, y: t.clientY, t: Date.now() };
    }, { passive: true });
    this.vp.addEventListener('touchend', (e) => {
      if (!sw || this.layout !== 'paged' || !e.changedTouches.length) { sw = null; return; }
      const t = e.changedTouches[0];
      const dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      const fast = Date.now() - sw.t < 300;
      if (Math.abs(dx) > (fast ? 30 : 50) && Math.abs(dx) > Math.abs(dy) * 1.3) {
        if (dx < 0) this.next(); else this.prev();
      }
      sw = null;
    }, { passive: true });
    this.vp.addEventListener('click', () => this.cb.onTap());
  }
}
