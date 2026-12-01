// Trình đọc PDF: cuộn dọc / lật trang, zoom (pinch + nút), tìm kiếm,
// chế độ sáng/tối/sepia, render lười và giải phóng canvas ngoài màn hình.
import { db } from './db.js';
import { openPdf, pdfjsLib } from './pdf.js';
import * as timer from './timer.js';
import { $, h, debounce, toast } from './util.js';
import { TextView, extractParagraphs, TEXT_VERSION } from './textview.js';

const MIN_ZOOM = 0.5, MAX_ZOOM = 5;
const MAX_CANVAS_PX = 6_000_000; // giới hạn điểm ảnh mỗi canvas (iOS hạn chế bộ nhớ canvas)
const GAP = 8;                    // khoảng cách giữa các trang (px)

const S = {
  book: null, pdf: null,
  pageEls: [],        // các khung trang (giữ chỗ)
  base: [],           // kích thước trang ở scale=1 {w,h}
  rendered: new Map(),// trang đang có canvas: i -> {scale, token, task, canvas}
  visible: new Set(), // trang đang nằm trong vùng IntersectionObserver
  io: null,
  scale: 1, zoom: 1, layout: 'paged', layoutChosen: false, mode: 'auto', current: 1,
  textCache: new Map(), hlQuery: '', searchRun: 0,
  // Chế độ đọc dạng chữ
  view: 'pdf',                          // 'pdf' | 'text'
  tset: { fs: 20, lh: 1.6, ff: 'serif' }, // cỡ chữ, giãn dòng, kiểu chữ
  tpara: null,                          // đoạn đang đọc
  tpage: 1,
  paras: null,
};
let tv = null; // màn hình chữ (TextView)

const els = {};
function grab() {
  Object.assign(els, {
    view: $('#view-reader'), scroller: $('#scroller'), pages: $('#pages'),
    title: $('#reader-title'), slider: $('#page-slider'), pageInput: $('#page-input'),
    pageTotal: $('#page-total'), zoomLabel: $('#zoom-label'), loading: $('#reader-loading'),
    searchPanel: $('#search-panel'), searchInput: $('#search-input'),
    searchStatus: $('#search-status'), searchResults: $('#search-results'),
    settingsPanel: $('#settings-panel'),
    textView: $('#text-view'), loadingText: $('#loading-text'),
  });
}

// ---------- Mở / đóng sách ----------

export async function openReader(id) {
  await closeReader();
  const book = await db.getBook(id);
  const blob = book && !book.missingFile && await db.getFile(id);
  if (!blob) {
    try { localStorage.removeItem('openBook'); } catch { /* bỏ qua */ }
    toast('Không tìm thấy file sách');
    location.hash = '#/';
    return;
  }

  S.book = book;
  S.ready = false; // chưa khôi phục xong vị trí: chưa được lưu (tránh ghi đè bằng trang 1)
  els.title.textContent = book.name;
  els.loading.hidden = false;
  try {
    S.pdf = await openPdf(blob);
  } catch (e) {
    console.error(e);
    els.loading.hidden = true;
    try { localStorage.removeItem('openBook'); } catch { /* bỏ qua */ }
    toast('Không mở được file PDF');
    location.hash = '#/';
    return;
  }
  if (S.book !== book) return; // người dùng đã thoát trong lúc đang mở

  const n = S.pdf.numPages;
  if (n !== book.pageCount) db.updateBook(id, { pageCount: n });
  const vp1 = (await S.pdf.getPage(1)).getViewport({ scale: 1 });
  // Giả định mọi trang cùng cỡ trang 1; trang khác cỡ sẽ được sửa khi render tới
  S.base = Array.from({ length: n }, () => ({ w: vp1.width, h: vp1.height }));

  const p = readBackupPos(book) || book.progress || {};
  S.zoom = p.zoom || 1;
  // Mặc định là lật trang; chỉ giữ cuộn dọc nếu người dùng đã tự chọn cho sách này
  S.layoutChosen = !!p.layoutChosen;
  S.layout = S.layoutChosen && p.layout ? p.layout : 'paged';
  S.mode = p.mode || 'auto';
  S.current = Math.min(Math.max(1, p.page || 1), n);
  S.view = 'pdf'; // dựng PDF trước, chuyển sang dạng chữ (nếu lần trước dùng) ở cuối
  const wantText = p.view === 'text';
  // Mở thẳng vào dạng chữ: ẩn khung PDF để không tốn công vẽ trang PDF
  els.scroller.hidden = wantText;
  S.tset = { fs: p.tfs || 20, lh: p.tlh || 1.6, ff: p.tff || 'serif' };
  S.tpara = Number.isInteger(p.tpara) ? p.tpara : null;

  S.pageEls = S.base.map((_, i) => h('div', { class: 'page', 'data-i': i }, h('div', { class: 'hl' })));
  els.pages.replaceChildren(...S.pageEls);

  S.io = new IntersectionObserver(onIntersect, { root: els.scroller, rootMargin: '100% 0px' });
  S.pageEls.forEach((el) => S.io.observe(el));

  els.slider.max = n;
  els.pageTotal.textContent = n;
  els.pageInput.max = n;
  applyMode();
  applyLayout(false);
  computeScale();
  layoutPages();
  goTo(S.current);
  if (wantText) await enterText();
  syncViewUI();
  els.loading.hidden = true;
  els.loadingText.textContent = 'Đang mở sách…';
  S.ready = true;
  timer.startReading(id);
  // Nhớ sách đang mở: lần sau mở app sẽ vào thẳng sách này
  try { localStorage.setItem('openBook', id); } catch { /* bỏ qua */ }
}

// Sách đang đọc dở lúc app bị tắt (nếu có)
export function lastOpenBook() {
  try { return localStorage.getItem('openBook'); } catch { return null; }
}

export async function closeReader() {
  if (!S.book) return;
  saveProgress.flush();
  S.ready = false;
  // Người dùng chủ động về thư viện: lần sau mở app không tự vào sách nữa
  try { localStorage.removeItem('openBook'); } catch { /* bỏ qua */ }
  await timer.stopReading();
  S.searchRun++;
  if (S.view === 'text') leaveTextDom();
  Object.assign(S, { view: 'pdf', paras: null, tpara: null });
  S.io?.disconnect();
  for (const i of [...S.rendered.keys()]) releasePage(i);
  els.pages.replaceChildren();
  const pdf = S.pdf;
  Object.assign(S, { book: null, pdf: null, pageEls: [], base: [], io: null, hlQuery: '' });
  S.visible.clear();
  S.textCache.clear();
  els.searchResults.replaceChildren();
  els.searchStatus.textContent = '';
  els.searchInput.value = '';
  closePanels();
  els.view.classList.remove('immersive');
  pdf?.destroy();
}

// ---------- Lưu tiến độ (debounce) ----------

// Lưu 2 nơi:
//  - localStorage: ghi ngay lập tức (đồng bộ), nên kể cả kill app ngay sau khi lật vẫn còn
//  - IndexedDB: ghi sau 300ms (gộp nhiều lần lật nhanh thành 1 lần ghi)
const posKey = (id) => `pos:${id}`;

function currentProgress() {
  return {
    page: S.current, zoom: S.zoom, mode: S.mode, layout: S.layout, layoutChosen: S.layoutChosen,
    view: S.view, tfs: S.tset.fs, tlh: S.tset.lh, tff: S.tset.ff, tpara: S.tpara,
  };
}

function backupPos() {
  if (!S.book) return;
  try { localStorage.setItem(posKey(S.book.id), JSON.stringify({ ...currentProgress(), t: Date.now() })); }
  catch { /* chế độ riêng tư / hết chỗ: vẫn còn IndexedDB */ }
}

// Vị trí dự phòng trong localStorage, chỉ dùng nếu mới hơn bản trong IndexedDB
function readBackupPos(book) {
  try {
    const p = JSON.parse(localStorage.getItem(posKey(book.id)));
    if (p && p.t > (book.lastReadAt || 0)) return p;
  } catch { /* bỏ qua */ }
  return null;
}

const saveToDb = debounce(() => {
  if (!S.book) return;
  const progress = currentProgress();
  S.book.progress = progress;
  db.updateBook(S.book.id, { progress, lastReadAt: Date.now() });
}, 300);

function saveProgress() { if (S.ready) { backupPos(); saveToDb(); } }
saveProgress.flush = () => { if (S.ready) { backupPos(); saveToDb.flush(); } };

// ---------- Bố cục & tỉ lệ ----------

// Chiều cao thanh trên/dưới (nằm đè lên vùng đọc) – dùng làm lề cho trang
function bars() {
  const top = $('.reader-top').offsetHeight, bot = $('.reader-bottom').offsetHeight;
  els.pages.style.paddingTop = `${top + GAP}px`;
  els.pages.style.paddingBottom = `${bot + GAP}px`;
  return { top, bot };
}

// Tính vùng hiển thị; S.scale là tỉ lệ của trang 1 (dùng để so sánh khi zoom)
function computeScale() {
  const { top, bot } = bars();
  S.availW = els.scroller.clientWidth - GAP * 2;
  S.availH = els.scroller.clientHeight - top - bot - GAP * 2;
  S.scale = pageScale(0);
  updateZoomLabel();
}

// Mỗi trang có tỉ lệ riêng để vừa khung (trang ngang/dọc lẫn lộn vẫn vừa màn hình)
function pageScale(i) {
  const b = S.base[i];
  let fit = S.availW / b.w;
  if (S.layout === 'paged') fit = Math.min(fit, S.availH / b.h);
  return Math.max(0.1, fit * S.zoom);
}

function sizePage(i) {
  const el = S.pageEls[i];
  const s = pageScale(i);
  el.style.width = `${Math.floor(S.base[i].w * s)}px`;
  el.style.height = `${Math.floor(S.base[i].h * s)}px`;
}

function layoutPages() {
  S.pageEls.forEach((_, i) => sizePage(i));
  // Trang đang hiển thị cần vẽ lại theo tỉ lệ mới
  for (const i of S.visible) renderPage(i);
}

function applyLayout(relayout = true) {
  els.scroller.classList.toggle('paged', S.layout === 'paged');
  document.querySelectorAll('button[data-layout]').forEach((b) =>
    b.classList.toggle('active', b.dataset.layout === S.layout));
  if (relayout && S.view === 'text') {
    tv.setLayout(S.layout);
    tv.relayout(S.tpara ?? 0);
    return;
  }
  if (relayout) {
    const cur = S.current;
    computeScale();
    layoutPages();
    goTo(cur);
  }
}

function applyMode() {
  const dark = S.mode === 'dark' || (S.mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const m = S.mode === 'sepia' ? 'sepia' : dark ? 'dark' : 'light';
  els.view.dataset.mode = m;
  document.querySelectorAll('button[data-mode]').forEach((b) =>
    b.classList.toggle('active', b.dataset.mode === S.mode));
}

// Sửa cỡ thật của một trang khác cỡ; giữ nguyên chỗ đang đọc
function setBase(i, w, hgt) {
  const old = S.base[i];
  if (Math.abs(old.w - w) < 0.5 && Math.abs(old.h - hgt) < 0.5) return;
  const oldH = S.pageEls[i].offsetHeight;
  S.base[i] = { w, h: hgt };
  sizePage(i);
  if (S.layout === 'scroll' && i < S.current - 1) {
    els.scroller.scrollTop += S.pageEls[i].offsetHeight - oldH;
  }
}

// ---------- Render lười ----------

function onIntersect(entries) {
  for (const e of entries) {
    const i = +e.target.dataset.i;
    if (e.isIntersecting) { S.visible.add(i); renderPage(i); }
    else { S.visible.delete(i); if (!inKeep(i)) releasePage(i); } // giữ trang kề bên khi lật trang
  }
}

async function renderPage(i) {
  const prev = S.rendered.get(i);
  if (prev && prev.scale === pageScale(i)) return; // đã vẽ đúng tỉ lệ
  prev?.task?.cancel();
  const token = {};
  const st = { scale: pageScale(i), token, task: null, canvas: prev?.canvas };
  S.rendered.set(i, st);

  const pdf = S.pdf;
  let page;
  try { page = await pdf.getPage(i + 1); } catch { return; }
  if (S.rendered.get(i)?.token !== token || S.pdf !== pdf) return;

  const vp1 = page.getViewport({ scale: 1 });
  setBase(i, vp1.width, vp1.height);
  st.scale = pageScale(i); // cỡ thật có thể khác ước tính
  const vp = page.getViewport({ scale: st.scale });

  // Độ nét theo màn hình (iPhone 11 Pro Max là 3x), giảm nếu canvas quá lớn
  let out = Math.min(window.devicePixelRatio || 1, 3);
  const area = vp.width * vp.height;
  if (area * out * out > MAX_CANVAS_PX) out = Math.sqrt(MAX_CANVAS_PX / area);

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width * out);
  canvas.height = Math.floor(vp.height * out);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  st.task = page.render({
    canvasContext: ctx,
    viewport: vp,
    transform: out !== 1 ? [out, 0, 0, out, 0, 0] : null,
  });
  try {
    await st.task.promise;
  } catch {
    freeCanvas(canvas); // bị huỷ (do zoom/cuộn đi) – bỏ qua
    return;
  }
  if (S.rendered.get(i)?.token !== token) { freeCanvas(canvas); return; }

  // Thay canvas cũ bằng canvas mới (không bị nháy trắng khi zoom)
  const el = S.pageEls[i];
  if (st.canvas) { st.canvas.remove(); freeCanvas(st.canvas); }
  st.canvas = canvas;
  st.task = null;
  el.prepend(canvas);
  el.classList.add('ready');
  drawHighlights(i, page);
}

function releasePage(i) {
  const st = S.rendered.get(i);
  if (!st) return;
  st.task?.cancel();
  if (st.canvas) { st.canvas.remove(); freeCanvas(st.canvas); }
  S.rendered.delete(i);
  const el = S.pageEls[i];
  if (el) { el.classList.remove('ready'); el.querySelector('.hl').replaceChildren(); }
}

// iOS chỉ trả bộ nhớ canvas khi đặt kích thước về 0
function freeCanvas(c) { c.width = 0; c.height = 0; }

// ---------- Điều hướng ----------

export function goTo(n) {
  if (!S.pdf) return;
  if (S.view === 'text') { tv.goToPara(paraForPage(n)); return; } // vd. bấm kết quả tìm kiếm
  n = Math.min(Math.max(1, Math.round(n) || 1), S.pdf.numPages);
  const changed = n !== S.current;
  if (S.layout === 'paged') {
    S.pageEls[S.current - 1]?.classList.remove('active');
    S.pageEls[n - 1].classList.add('active');
    els.scroller.scrollTop = 0;
    els.scroller.scrollLeft = 0;
    S.current = n;
    prerenderNeighbors();
  } else {
    S.pageEls.forEach((el) => el.classList.remove('active'));
    els.scroller.scrollTop = S.pageEls[n - 1].offsetTop - bars().top - GAP;
  }
  setCurrent(n, changed);
}

// Chế độ lật trang: vẽ sẵn trang trước/sau (đang ẩn) để lật không bị trắng,
// các trang khác thì giải phóng
function inKeep(i) {
  return S.layout === 'paged' && Math.abs(i - (S.current - 1)) <= 1;
}
function prerenderNeighbors() {
  const c = S.current - 1;
  for (const i of [c + 1, c - 1]) if (i >= 0 && i < S.pageEls.length) renderPage(i);
  for (const i of [...S.rendered.keys()]) if (!inKeep(i) && !S.visible.has(i)) releasePage(i);
}

function setCurrent(n, changed = n !== S.current) {
  S.current = n;
  els.slider.value = n;
  if (document.activeElement !== els.pageInput) els.pageInput.value = n;
  saveProgress();
  // Mỗi lần sang trang mới: chốt thời gian đã đọc vào DB rồi tính tiếp
  if (changed) timer.flush().then(() => timer.activity());
}

// Ở chế độ cuộn: tìm trang chứa điểm 1/3 trên màn hình
let scrollRaf = 0;
function onScroll() {
  if (scrollRaf || S.layout !== 'scroll' || !S.pdf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    if (!S.pdf) return;
    const sc = els.scroller;
    const topBar = $('.reader-top').offsetHeight;
    const y = sc.scrollTop + topBar + Math.min(sc.clientHeight / 3, S.pageEls[0].offsetHeight / 2);
    let lo = 0, hi = S.pageEls.length - 1;
    while (lo < hi) { // tìm nhị phân
      const mid = (lo + hi + 1) >> 1;
      if (S.pageEls[mid].offsetTop <= y) lo = mid; else hi = mid - 1;
    }
    if (lo + 1 !== S.current) setCurrent(lo + 1);
    timer.activity();
  });
}

const next = () => turnPage(1);
const prev = () => turnPage(-1);

// ---------- Hiệu ứng lật sách ----------
// Bật/tắt lưu chung cho mọi sách. Chưa chọn bao giờ thì mặc định bật,
// trừ khi máy bật "Giảm chuyển động". Người dùng tự chọn thì luôn theo lựa chọn đó.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let flipFx = (() => {
  let v = null;
  try { v = localStorage.getItem('flipFx'); } catch { /* bỏ qua */ }
  return v ? v === 'on' : !reduceMotion.matches;
})();
let flipAnim = null;

const FLIP_MS = 520;

// Chép canvas của trang i thành một "tờ giấy" nổi, đặt đúng chỗ trang đang hiện.
// (Trang i có thể đang ẩn nên lấy vị trí từ trang đang hiện, cỡ từ chính trang i.)
function makeSheet(i, anchorEl, extraClass = '') {
  const src = S.rendered.get(i)?.canvas;
  const el = S.pageEls[i];
  if (!src || !src.width || !el.classList.contains('ready')) return null;
  const r = anchorEl.getBoundingClientRect();
  const w = parseFloat(el.style.width) || r.width;
  const hh = parseFloat(el.style.height) || r.height;
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  const sheet = h('div', {
    class: `flip-sheet page ready ${extraClass}`,
    style: `left:${r.left + (r.width - w) / 2}px;top:${r.top + (r.height - hh) / 2}px;width:${w}px;height:${hh}px`,
  }, c, h('div', { class: 'flip-shade' }), h('div', { class: 'flip-back' }));
  return { sheet, canvas: c };
}

function turnPage(dir) {
  if (!S.pdf) return;
  if (S.view === 'text') { if (dir > 0) tv.next(); else tv.prev(); return; }
  flipAnim?.finish(); // đang lật dở thì cho xong ngay
  const from = S.current, to = from + dir;
  if (to < 1 || to > S.pdf.numPages) return;

  const curEl = S.pageEls[from - 1];
  const animate = S.layout === 'paged' && flipFx;
  // Trang sau: tờ hiện tại lật sang trái, lộ trang mới bên dưới.
  // Trang trước: tờ trước đó lật từ trái về, phủ lên trang hiện tại
  //   (giữ một ảnh tĩnh của trang hiện tại ở dưới cho tới khi bị phủ kín).
  const moving = animate && (dir > 0 ? makeSheet(from - 1, curEl) : makeSheet(to - 1, curEl));
  const under = moving && dir < 0 ? makeSheet(from - 1, curEl, 'flip-under') : null;

  // Đổi trang NGAY (lưu tiến độ, số trang) – không phụ thuộc hiệu ứng có chạy xong hay không
  goTo(to);
  if (!moving) return;

  const { sheet, canvas } = moving;
  if (under) els.view.append(under.sheet);
  els.view.append(sheet);

  const opts = { duration: FLIP_MS, easing: 'cubic-bezier(.3,.1,.25,1)', fill: 'both' };
  const frames = [
    { transform: 'perspective(2200px) rotateY(0deg)' },
    { transform: 'perspective(2200px) rotateY(-90deg)', offset: 0.5 },
    { transform: 'perspective(2200px) rotateY(-180deg)' },
  ];
  if (dir < 0) frames.reverse();
  const shade = sheet.querySelector('.flip-shade').animate(
    dir > 0 ? [{ opacity: 0 }, { opacity: 0.45 }] : [{ opacity: 0.45 }, { opacity: 0 }], opts);
  const anim = sheet.animate(frames, opts);
  flipAnim = anim;
  // Phòng khi trình duyệt tạm dừng hiệu ứng (tiết kiệm pin, app bị ẩn): tự dọn sau một lúc
  const guard = setTimeout(() => anim.finish(), FLIP_MS + 300);
  anim.onfinish = anim.oncancel = () => {
    clearTimeout(guard);
    shade.cancel();
    sheet.remove();
    canvas.width = canvas.height = 0;
    if (under) { under.sheet.remove(); under.canvas.width = under.canvas.height = 0; }
    if (flipAnim === anim) flipAnim = null;
  };
}

// ---------- Zoom ----------

// Zoom quanh điểm (ax, ay) tính theo toạ độ trong khung cuộn
function setZoom(z, ax, ay) {
  z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  if (!S.pdf || Math.abs(z - S.zoom) < 0.001) return;
  const sc = els.scroller;
  ax ??= sc.clientWidth / 2;
  ay ??= sc.clientHeight / 2;
  const old = S.scale;
  const cx = sc.scrollLeft + ax, cy = sc.scrollTop + ay;
  S.zoom = z;
  computeScale();
  const k = S.scale / old;
  layoutPages();
  sc.scrollLeft = cx * k - ax;
  sc.scrollTop = cy * k - ay;
  saveProgress();
  timer.activity();
}

// Pinch-to-zoom: trong lúc chụm chỉ phóng bằng CSS transform (mượt),
// buông tay mới render lại với độ nét thật.
let pinch = null, swipe = null;
function onTouchStart(e) {
  if (e.touches.length === 2) {
    const [a, b] = e.touches;
    const r = els.scroller.getBoundingClientRect();
    const mx = (a.clientX + b.clientX) / 2 - r.left;
    const my = (a.clientY + b.clientY) / 2 - r.top;
    pinch = { d0: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), mx, my, s: 1 };
    const ox = els.scroller.scrollLeft + mx - els.pages.offsetLeft;
    const oy = els.scroller.scrollTop + my - els.pages.offsetTop;
    els.pages.style.transformOrigin = `${ox}px ${oy}px`;
    swipe = null;
  } else if (e.touches.length === 1) {
    const t = e.touches[0];
    swipe = { x: t.clientX, y: t.clientY, t: Date.now() };
  }
  timer.activity();
}

function onTouchMove(e) {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  const [a, b] = e.touches;
  const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, S.zoom * (d / pinch.d0)));
  pinch.s = z / S.zoom;
  els.pages.style.transform = `scale(${pinch.s})`;
}

function onTouchEnd(e) {
  if (pinch && e.touches.length < 2) {
    const { s, mx, my } = pinch;
    pinch = null;
    els.pages.style.transform = '';
    setZoom(S.zoom * s, mx, my);
    swipe = null;
    return;
  }
  // Vuốt ngang để lật trang (chế độ lật trang, khi không bị zoom ngang)
  if (swipe && S.layout === 'paged' && e.changedTouches.length) {
    const t = e.changedTouches[0];
    const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    const sc = els.scroller;
    const canScrollX = sc.scrollWidth > sc.clientWidth + 2;
    const atLeft = sc.scrollLeft <= 1, atRight = sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 1;
    // Vuốt ngang đủ dài (hoặc vuốt nhanh) là lật; vuốt chéo/dọc thì bỏ qua
    const fast = Date.now() - swipe.t < 300;
    if (Math.abs(dx) > (fast ? 30 : 50) && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0 && (!canScrollX || atRight)) next();
      if (dx > 0 && (!canScrollX || atLeft)) prev();
    }
  }
  swipe = null;
}

// Chạm vào trang: ẩn/hiện thanh công cụ (lật trang chỉ bằng vuốt)
function onTap() {
  const open = !els.searchPanel.hidden || !els.settingsPanel.hidden;
  closePanels();
  if (!open) els.view.classList.toggle('immersive');
}

// ---------- Tìm kiếm ----------

// Bỏ dấu & chữ hoa nhưng giữ nguyên số ký tự để còn cắt đoạn trích
function fold(chars) {
  return chars.map((c) => {
    const f = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace('đ', 'd');
    return f.length === 1 ? f : c.toLowerCase().charAt(0) || ' ';
  }).join('');
}

async function getText(p) {
  if (!S.textCache.has(p)) {
    const page = await S.pdf.getPage(p);
    const tc = await page.getTextContent();
    S.textCache.set(p, tc.items.filter((it) => 'str' in it));
  }
  return S.textCache.get(p);
}

async function runSearch(q) {
  const run = ++S.searchRun;
  const qf = fold(Array.from(q.trim().normalize('NFC')));
  els.searchResults.replaceChildren();
  S.hlQuery = qf;
  redrawHighlights();
  if (!qf) { els.searchStatus.textContent = ''; return; }

  const n = S.pdf.numPages;
  let count = 0;
  for (let p = 1; p <= n; p++) {
    if (run !== S.searchRun || !S.pdf) return;
    if (p % 10 === 1) els.searchStatus.textContent = `Đang tìm… trang ${p}/${n}`;
    let items;
    try { items = await getText(p); } catch { continue; }
    const chars = Array.from(items.map((it) => it.str).join(' ').normalize('NFC'));
    const folded = fold(chars);
    let idx = folded.indexOf(qf);
    let shown = 0;
    while (idx !== -1 && shown < 3) {
      count++; shown++;
      const a = Math.max(0, idx - 30), b = Math.min(chars.length, idx + qf.length + 40);
      const li = h('li', {},
        h('button', { onclick: () => { goTo(p); closePanels(); } },
          h('b', {}, `Trang ${p}`),
          h('span', {},
            (a > 0 ? '…' : '') + chars.slice(a, idx).join(''),
            h('mark', {}, chars.slice(idx, idx + qf.length).join('')),
            chars.slice(idx + qf.length, b).join('') + (b < chars.length ? '…' : ''))));
      els.searchResults.append(li);
      idx = folded.indexOf(qf, idx + qf.length);
    }
    if (idx !== -1) {
      let more = 0;
      while (idx !== -1) { more++; idx = folded.indexOf(qf, idx + qf.length); }
      count += more;
      els.searchResults.append(h('li', { class: 'more' }, `+${more} kết quả nữa ở trang ${p}`));
    }
  }
  if (run === S.searchRun) {
    els.searchStatus.textContent = count ? `Tìm thấy ${count} kết quả` : 'Không tìm thấy';
    if (count) redrawHighlights();
  }
}

// Tô vàng các đoạn chữ có chứa từ khoá trên trang đã vẽ
async function drawHighlights(i, page) {
  const layer = S.pageEls[i]?.querySelector('.hl');
  if (!layer) return;
  layer.replaceChildren();
  if (!S.hlQuery) return;
  let items;
  try { items = await getText(i + 1); } catch { return; }
  if (!S.rendered.has(i)) return;
  page ??= await S.pdf.getPage(i + 1);
  const ps = pageScale(i);
  const vp = page.getViewport({ scale: ps });
  for (const it of items) {
    if (!fold(Array.from(it.str.normalize('NFC'))).includes(S.hlQuery)) continue;
    const t = pdfjsLib.Util.transform(vp.transform, it.transform);
    const fh = Math.hypot(t[2], t[3]);
    layer.append(h('div', {
      class: 'hl-mark',
      style: `left:${t[4]}px;top:${t[5] - fh}px;width:${it.width * ps}px;height:${fh * 1.15}px`,
    }));
  }
}

function redrawHighlights() {
  for (const i of S.rendered.keys()) drawHighlights(i);
}

// ---------- Chế độ đọc dạng chữ ----------

// Lấy chữ đã tách (lưu sẵn trong máy), chưa có thì tách từ PDF
async function loadParas() {
  const id = S.book.id;
  const cached = await db.getText(id).catch(() => null);
  if (cached?.v === TEXT_VERSION) return cached.paras;
  els.loading.hidden = false;
  els.loadingText.textContent = 'Đang tách chữ… 0%';
  const pdf = S.pdf;
  const paras = await extractParagraphs(pdf, (p, n) => {
    els.loadingText.textContent = `Đang tách chữ… ${Math.round((p / n) * 100)}%`;
  });
  if (S.pdf !== pdf) return null; // đã đóng sách giữa chừng
  db.putText({ id, v: TEXT_VERSION, paras }).catch(() => {});
  return paras;
}

// Đoạn đầu tiên thuộc trang PDF n (để chuyển qua lại giữ đúng chỗ)
function paraForPage(n) {
  const i = S.paras?.findIndex((pa) => pa.p >= n - 1) ?? 0;
  return i < 0 ? S.paras.length - 1 : i;
}

async function enterText() {
  const book = S.book;
  let paras;
  try { paras = await loadParas(); } catch (e) { console.error(e); }
  els.loading.hidden = true;
  els.loadingText.textContent = 'Đang mở sách…';
  if (S.book !== book) return;
  const chars = paras ? paras.reduce((s, pa) => s + pa.t.length, 0) : 0;
  if (!paras || chars < S.pdf.numPages * 15) {
    // Gần như không có chữ: PDF là ảnh scan
    toast('PDF này là ảnh chụp/scan, không có chữ để đọc dạng chữ');
    S.view = 'pdf';
    if (els.scroller.hidden) { // đã ẩn khung PDF lúc mở sách → hiện lại
      els.scroller.hidden = false;
      computeScale();
      layoutPages();
      goTo(S.current);
    }
    return;
  }
  S.paras = paras;
  S.view = 'text';
  // Giải phóng ảnh trang PDF cho nhẹ máy
  for (const i of [...S.rendered.keys()]) releasePage(i);
  els.scroller.hidden = true;
  els.textView.hidden = false;
  tv.setParas(paras);
  applyTextStyle(false);
  tv.setLayout(S.layout);
  setTvBars();
  const start = S.tpara != null && S.tpara < paras.length ? S.tpara : paraForPage(S.current);
  tv.relayout(start);
}

// Chừa chỗ cho thanh công cụ trên/dưới (cao thấp khác nhau khi xoay ngang)
function setTvBars() {
  const { top, bot } = bars();
  els.textView.style.setProperty('--tv-top', `${top}px`);
  els.textView.style.setProperty('--tv-bot', `${bot}px`);
}

function leaveTextDom() {
  tv.clear();
  els.textView.hidden = true;
  els.scroller.hidden = false;
}

function exitText() {
  const pa = S.paras?.[tv.currentPara()];
  const page = pa ? pa.p + 1 : S.current;
  leaveTextDom();
  S.view = 'pdf';
  els.slider.max = S.pdf.numPages;
  els.pageTotal.textContent = S.pdf.numPages;
  els.pageInput.max = S.pdf.numPages;
  computeScale();
  layoutPages();
  goTo(page);
}

// TextView báo đã sang trang mới
function onTextChange(page, total, para) {
  const changed = page !== S.tpage;
  S.tpage = page;
  S.tpara = para;
  S.current = (S.paras?.[para]?.p ?? 0) + 1; // trang PDF tương ứng (để thư viện tính %)
  els.slider.max = total;
  els.slider.value = page;
  els.pageTotal.textContent = total;
  els.pageInput.max = total;
  if (document.activeElement !== els.pageInput) els.pageInput.value = page;
  saveProgress();
  timer.activity();
  if (changed) timer.flush().then(() => timer.activity());
}

function setFontSize(fs) {
  S.tset.fs = Math.max(14, Math.min(40, fs));
  applyTextStyle();
}

function applyTextStyle(relayout = true) {
  tv.setStyle(S.tset);
  document.querySelectorAll('button[data-font]').forEach((b) => b.classList.toggle('active', b.dataset.font === S.tset.ff));
  document.querySelectorAll('button[data-lh]').forEach((b) => b.classList.toggle('active', +b.dataset.lh === S.tset.lh));
  updateZoomLabel();
  if (relayout && S.view === 'text') {
    tv.relayout(S.tpara ?? 0);
    saveProgress();
  }
}

function updateZoomLabel() {
  els.zoomLabel.textContent = S.view === 'text' ? `Cỡ ${S.tset.fs}` : `${Math.round(S.zoom * 100)}%`;
}

// Hiện đúng nút đang chọn + nhóm cài đặt riêng của chế độ chữ
function syncViewUI() {
  document.querySelectorAll('button[data-show]').forEach((b) => b.classList.toggle('active', b.dataset.show === S.view));
  $('#text-settings').hidden = S.view !== 'text';
  $('#flip-setting').hidden = S.view === 'text';
  $('#layout-setting').hidden = S.view === 'text'; // dạng chữ luôn lật trang
  els.view.classList.toggle('text-mode', S.view === 'text');
  updateZoomLabel();
}

// ---------- Bảng tìm kiếm / cài đặt ----------

function closePanels() {
  els.searchPanel.hidden = true;
  els.settingsPanel.hidden = true;
}

function togglePanel(panel) {
  const show = panel.hidden;
  closePanels();
  panel.hidden = !show;
  if (show && panel === els.searchPanel) els.searchInput.focus();
}

// ---------- Gắn sự kiện (chạy 1 lần) ----------

export function initReader() {
  grab();
  const sc = els.scroller;
  sc.addEventListener('scroll', onScroll, { passive: true });
  sc.addEventListener('touchstart', onTouchStart, { passive: true });
  sc.addEventListener('touchmove', onTouchMove, { passive: false });
  sc.addEventListener('touchend', onTouchEnd, { passive: true });
  sc.addEventListener('touchcancel', () => { pinch = null; swipe = null; els.pages.style.transform = ''; });
  sc.addEventListener('click', onTap);
  // Chặn Safari tự phóng to cả trang web khi chụm 2 ngón
  for (const ev of ['gesturestart', 'gesturechange']) {
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  }
  // Ctrl + lăn chuột để zoom trên máy tính
  sc.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const r = sc.getBoundingClientRect();
    setZoom(S.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  $('#btn-back').onclick = () => { location.hash = '#/'; };
  // Chế độ PDF: phóng to trang. Chế độ chữ: đổi cỡ chữ (trang tự chia lại).
  $('#btn-zoom-in').onclick = () => (S.view === 'text' ? setFontSize(S.tset.fs + 1) : setZoom(S.zoom * 1.25));
  $('#btn-zoom-out').onclick = () => (S.view === 'text' ? setFontSize(S.tset.fs - 1) : setZoom(S.zoom / 1.25));
  $('#btn-zoom-reset').onclick = () => (S.view === 'text' ? setFontSize(20) : setZoom(1));
  $('#btn-search').onclick = () => togglePanel(els.searchPanel);
  $('#btn-settings').onclick = () => togglePanel(els.settingsPanel);

  els.slider.addEventListener('input', () => { els.pageInput.value = els.slider.value; });
  // Thanh trượt / ô số trang: ở chế độ chữ là số trang đã chia lại
  const jump = (n) => (S.view === 'text' ? tv.goToPage(n) : goTo(n));
  els.slider.addEventListener('change', () => jump(+els.slider.value));
  els.pageInput.addEventListener('change', () => { jump(+els.pageInput.value); els.pageInput.blur(); });
  els.pageInput.addEventListener('focus', () => els.pageInput.select());

  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    els.searchInput.blur(); // ẩn bàn phím iPhone
    runSearch(els.searchInput.value);
  });

  document.querySelectorAll('button[data-layout]').forEach((b) => b.onclick = () => {
    S.layout = b.dataset.layout;
    S.layoutChosen = true; // người dùng tự chọn: lần sau mở sách này giữ nguyên
    applyLayout();
    saveProgress();
  });
  document.querySelectorAll('button[data-mode]').forEach((b) => b.onclick = () => {
    S.mode = b.dataset.mode;
    applyMode();
    saveProgress();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyMode);

  const syncFlip = () => document.querySelectorAll('button[data-flip]').forEach((b) =>
    b.classList.toggle('active', (b.dataset.flip === 'on') === flipFx));
  document.querySelectorAll('button[data-flip]').forEach((b) => b.onclick = () => {
    flipFx = b.dataset.flip === 'on';
    try { localStorage.setItem('flipFx', flipFx ? 'on' : 'off'); } catch { /* bỏ qua */ }
    syncFlip();
  });
  syncFlip();

  // Chế độ đọc dạng chữ
  tv = new TextView(els.textView, { onChange: onTextChange, onTap });
  document.querySelectorAll('button[data-show]').forEach((b) => b.onclick = async () => {
    if (!S.pdf || b.dataset.show === S.view) return;
    closePanels();
    if (b.dataset.show === 'text') await enterText(); else exitText();
    syncViewUI();
    saveProgress();
  });
  document.querySelectorAll('button[data-font]').forEach((b) => b.onclick = () => {
    S.tset.ff = b.dataset.font; applyTextStyle();
  });
  document.querySelectorAll('button[data-lh]').forEach((b) => b.onclick = () => {
    S.tset.lh = +b.dataset.lh; applyTextStyle();
  });

  // Phím tắt khi dùng máy tính
  document.addEventListener('keydown', (e) => {
    if (!S.pdf || e.target.matches('input')) return;
    if (S.layout === 'paged' && ['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); next(); }
    if (S.layout === 'paged' && ['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); prev(); }
    if (e.key === 'Escape') closePanels();
  });

  // App bị ẩn (về màn hình chính, mở trình chuyển app để kill, khoá máy): lưu ngay
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveProgress.flush();
  });
  window.addEventListener('pagehide', () => saveProgress.flush());

  // Xoay màn hình / đổi cỡ cửa sổ: giữ trang đang đọc
  window.addEventListener('resize', debounce(() => {
    if (!S.pdf) return;
    if (S.view === 'text') { setTvBars(); tv.relayout(S.tpara ?? 0); return; }
    const cur = S.current;
    computeScale();
    layoutPages();
    goTo(cur);
  }, 200));
}
