import { PAGINATION } from './pagination';

/**
 * The page inside the WebView. It is fixed: text arrives as data through messages and is only ever
 * set as text, never as HTML, so nothing in an imported file can run or load anything. All
 * decisions are made in the app; the page lays out text and reports taps. See bridge.ts for the
 * messages.
 */
const STYLE = String.raw`
:root { --size: 20px; --text: #000; --background: #fff; --secondary: #666; --accent: #06c;
  --highlight: #cde; --panel: #eee; --saved: #a50; }
html, body { height: 100%; overflow: hidden; touch-action: none; }
html { background: var(--background); }
body { margin: 0; color: var(--text); font: var(--size)/1.7 sans-serif;
  overflow-wrap: anywhere; user-select: none; -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent; -webkit-text-size-adjust: none; }
#content, #measure { position: absolute; top: 0; left: 24px; right: 24px; }
#content { isolation: isolate; }
#measure { visibility: hidden; }
#view { position: fixed; inset: 0; overflow: hidden; }
#cover { position: fixed; bottom: 0; left: 0; right: 0; background: var(--background); }
/* Its height is the same wherever it stands. */
.chunk { display: flow-root; }
.saved { color: var(--saved); }
.k { margin: 0 0 0.8em; white-space: pre-line; text-align: start; }
.heading { font-weight: bold; line-height: 1.4; margin-top: 1.2em; }
.l1 { font-size: 1.5em; } .l2 { font-size: 1.3em; } .l3 { font-size: 1.15em; }
.list-item { margin-inline-start: 1.6em; }
.marker { display: inline-block; min-width: 1.6em; margin-inline-start: -1.6em; color: var(--secondary); }
.quote { margin-inline: 1.2em; }
.notice { color: var(--secondary); font-size: 0.85em; text-align: center; }
.image { text-align: center; }
.image img { max-width: 100%; max-height: 80vh; vertical-align: top; }
.b { font-weight: bold; } .i { font-style: italic; }
.mark { position: absolute; z-index: -1; background: var(--highlight); border-radius: 3px; }
.handle { position: fixed; width: 48px; height: 48px; touch-action: none; }
.handle::after { content: ''; position: absolute; top: 0; width: 22px; height: 22px;
  background: var(--accent); }
.handle.left::after { right: 8px; border-radius: 50% 0 50% 50%; }
.handle.right::after { left: 8px; border-radius: 0 50% 50% 50%; }
#toolbar { position: fixed; display: flex; background: var(--panel); border-radius: 12px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35); z-index: 2; }
#toolbar button { width: 48px; height: 48px; padding: 12px; border: 0; background: none;
  color: var(--text); font: 22px/24px sans-serif; border-radius: 12px; }
#toolbar button[aria-pressed=true] { color: var(--accent); }
#toolbar button:disabled { opacity: 0.35; }
#toolbar button:active { background: var(--highlight); }
#toolbar button.busy { animation: pulse 1s infinite alternate; }
@keyframes pulse { to { opacity: 0.25; } }
#toolbar svg { display: block; width: 24px; height: 24px; fill: currentColor; }
[hidden] { display: none !important; }
`;

const SCRIPT = String.raw`
(function () {
  'use strict';
  ${PAGINATION}
  var pagination = createPagination();
  var content = document.getElementById('content');
  var toolbar = document.getElementById('toolbar');
  var measurer = document.getElementById('measure');
  var cover = document.getElementById('cover');
  var root = document.documentElement;
  /** Pieces of the text. Each has its element while it is on or near the page. */
  var chunks = [];
  var measured = [];
  /** Where each page begins, as far as it is known. */
  var pages = [];
  var complete = false;
  var size = 20;
  var width = 0;
  var height = 0;
  var rtl = false;
  var overlayOpen = false;
  /** Where the user reads: the first word of the page when it was turned to. Survives new sizes. */
  var place = null;
  /** The page on screen: where it begins, and what fits on it. */
  var at = null;
  var page = null;
  /** What to show as soon as its chunks are here. */
  var wanted = null;
  var selection = null;
  var selectionId = 0;
  var marks = [];
  var drag = null;
  var HEBREW = /[\u0590-\u05FF\uFB1D-\uFB4F]/;

  function post(message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
  function element(name, className, parent) {
    var result = document.createElement(name);
    if (className) result.className = className;
    if (parent) parent.appendChild(result);
    return result;
  }

  // Text -------------------------------------------------------------------------------------

  function buildBlock(data) {
    var block = element('div', 'k ' + data.kind + (data.level ? ' l' + data.level : ''));
    block.dataset.id = data.id;
    block.dir = data.dir;
    if (data.kind === 'heading') {
      block.setAttribute('role', 'heading');
      block.setAttribute('aria-level', data.level || 2);
    }
    if (data.marker) element('span', 'marker', block).textContent = data.marker;
    if (data.image && /^data:image\/(jpeg|png|gif|webp);base64,[A-Za-z0-9+\/=]+$/.test(data.image)) {
      var image = element('img', '', block);
      image.src = data.image;
      image.alt = data.pieces.map(function (piece) { return piece.t; }).join('');
      return block;
    }
    var word = null;
    data.pieces.forEach(function (piece) {
      var parent = block;
      if (piece.w !== undefined) {
        if (!word || word.dataset.w !== String(piece.w)) {
          word = element('span', piece.s ? 'w saved' : 'w', block);
          word.dataset.w = piece.w;
        }
        parent = word;
      } else word = null;
      if (piece.b || piece.i) {
        parent = element('span', (piece.b ? 'b ' : '') + (piece.i ? 'i' : ''), parent);
      }
      parent.appendChild(document.createTextNode(piece.t));
    });
    return block;
  }

  // Chunks -----------------------------------------------------------------------------------

  function request(index, display) {
    var chunk = chunks[index];
    if (!chunk) return;
    if (display) chunk.display = true;
    if (chunk.node || chunk.requested) return;
    chunk.requested = true;
    post({ type: 'need', index: index });
  }

  function fill(index, blocks) {
    var chunk = chunks[index];
    if (!chunk || chunk.node) return;
    chunk.requested = false;
    var node = element('div', 'chunk');
    blocks.forEach(function (block) { node.appendChild(buildBlock(block)); });
    var mounted = chunk.display;
    if (mounted) mount(index, node);
    else measurer.appendChild(node);
    var images = node.querySelectorAll('img');
    chunk.images = images.length > 0;
    function done() {
      if (chunks[index] !== chunk) return node.remove();
      // Taken off the page while its pictures were decoded.
      if (mounted && chunk.node !== node) return count();
      measure(index, node);
      arrange();
      if (mounted) chunk.ready = true;
      else {
        node.remove();
        // Asked for while it was only being measured.
        if (chunk.display) request(index, true);
      }
      count();
      showWanted();
      drawSelection();
    }
    if (images.length === 0) return done();
    // Their size is only known when they are decoded.
    Promise.all(Array.prototype.map.call(images, function (image) {
      return image.decode().catch(function () {});
    })).then(done);
  }

  function mount(index, node) {
    var after = null;
    for (var c = index + 1; c < chunks.length && !after; c++) after = chunks[c].node;
    chunks[index].node = node;
    chunks[index].ready = false;
    content.insertBefore(node, after);
    arrange(); // It may stand above the page on screen.
  }

  var lineHeights = {};
  function lineHeight(block) {
    var known = lineHeights[block.className];
    if (!known) known = lineHeights[block.className] = parseFloat(getComputedStyle(block).lineHeight);
    return known;
  }

  /** The lines of a block are equally high, so counting them is enough. */
  function measure(index, node) {
    var base = node.getBoundingClientRect();
    var lines = [];
    Array.prototype.forEach.call(node.children, function (block, b) {
      var rect = block.getBoundingClientRect();
      if (rect.height < 1) return;
      var picture = block.querySelector('img') !== null;
      var number = picture ? 1 : Math.max(1, Math.round(rect.height / lineHeight(block)));
      var each = rect.height / number;
      for (var n = 0; n < number; n++) {
        lines.push({ top: rect.top - base.top + n * each, bottom: rect.top - base.top + (n + 1) * each,
          block: b, heading: block.classList.contains('heading') });
      }
    });
    measured[index] = { height: base.height, lines: lines };
  }

  /** Measures all text, one chunk after the other, to know how many pages there are. */
  function count() {
    if (complete || !at) return;
    complete = pagination.extend(measured, pages, height);
    if (complete) return reportPages();
    for (var c = 0; c < chunks.length; c++) {
      if (measured[c]) continue;
      if (!chunks[c].requested) setTimeout(request, 0, c, false);
      return;
    }
  }

  function open(message) {
    size = message.size;
    rtl = message.rtl;
    applyColors(message.colors);
    root.style.setProperty('--size', size + 'px');
    selection = null;
    chunks.forEach(function (chunk) { if (chunk.node) chunk.node.remove(); });
    chunks = [];
    for (var c = 0; c < message.chunks; c++) chunks.push({ node: null, ready: false, requested: false, display: false, images: false });
    measured = chunks.map(function () { return null; });
    lineHeights = {};
    pages = [];
    complete = false;
    at = null;
    page = null;
    width = window.innerWidth;
    height = window.innerHeight;
    place = message.anchor;
    show(place ? { word: place } : { place: { c: 0, l: 0 } });
  }

  function applyColors(colors) {
    Object.keys(colors).forEach(function (name) { root.style.setProperty('--' + name, colors[name]); });
  }

  // Pages ------------------------------------------------------------------------------------

  function show(next) {
    wanted = next;
    showWanted();
  }

  /** Whether a chunk is on the page and measured. Asks for it if not. */
  function has(index) {
    if (chunks[index].node && chunks[index].ready && measured[index]) return true;
    request(index, true);
    return false;
  }

  function resolve(next) {
    if (next.word) {
      if (!has(next.word.chunk)) return undefined;
      return lineOf(next.word);
    }
    if (next.before) {
      var found = pagination.fillBack(measured, next.before, height);
      if (found !== undefined) return found;
      for (var c = next.before.c; c >= 0; c--) if (!measured[c]) { request(c, true); break; }
      return undefined;
    }
    return next.place;
  }

  function showWanted() {
    if (!wanted || chunks.length === 0 || height < 1) return;
    var start = resolve(wanted);
    if (start === undefined) return;
    if (start === null) { wanted = null; return; }
    // A chunk can be without any lines.
    while (measured[start.c] && !measured[start.c].lines[start.l]) {
      if (start.c + 1 >= chunks.length) { wanted = null; return; }
      start = { c: start.c + 1, l: 0 };
    }
    var next = pagination.fill(measured, start, height);
    if (!next) {
      for (var c = start.c; c < chunks.length; c++) if (!measured[c]) { request(c, true); return; }
      return;
    }
    var here = true;
    for (var m = start.c; m <= next.last.c; m++) here = has(m) && here;
    if (!here) return;

    var turned = wanted;
    wanted = null;
    at = start;
    page = next;
    for (var i = 0; i < chunks.length; i++) {
      if (i >= at.c - 1 && i <= page.last.c + 1) request(i, true);
      else {
        chunks[i].display = false;
        if (chunks[i].node && !holdsSelection(chunks[i])) {
          chunks[i].node.remove();
          chunks[i].node = null;
        }
      }
    }
    arrange();
    if (!turned.word) place = firstWord();
    if (turned.from) slide(turned.from);
    drawSelection();
    if (place) post({ type: 'position', block: place.block, word: place.word, end: page.next === null });
    reportPages();
    count();
  }

  var offset = 0;
  /** Puts the first line of the page at the top, and hides the line that does not fit. */
  function arrange() {
    if (!at || !chunks[at.c].node) return;
    offset = -(chunks[at.c].node.offsetTop + measured[at.c].lines[at.l].top);
    // More exact than offsetTop, which is rounded.
    content.style.transform = 'translateY(' + offset + 'px)';
    offset -= chunks[at.c].node.getBoundingClientRect().top + measured[at.c].lines[at.l].top;
    content.style.transform = 'translateY(' + offset + 'px)';
    cover.style.height = Math.max(0, height - page.bottom) + 'px';
  }

  function slide(from) {
    content.parentNode.animate([
      { transform: 'translateX(' + from * 60 + 'px)', opacity: 0 },
      { transform: 'none', opacity: 1 },
    ], { duration: 140, easing: 'ease-out' });
  }

  function reportPages() {
    if (!at) return;
    var known = complete || (pages.length > 0 && pagination.isBefore(at, pages[pages.length - 1]));
    post({ type: 'pages', page: known ? pagination.pageOf(pages, at) + 1 : 0, pages: complete ? pages.length : 0 });
  }

  function turn(forward, selecting) {
    if (!at) return;
    if (!selecting) clearSelection();
    var known = complete || (pages.length > 0 && pagination.isBefore(at, pages[pages.length - 1]));
    var index = known ? pagination.pageOf(pages, at) : 0;
    var from = forward === rtl ? -1 : 1;
    if (forward) {
      var next = (known && pages[index + 1]) || page.next;
      if (next && page.next) show({ place: next, from: from });
      return;
    }
    if (!known) return show({ before: at, from: from });
    var before = pagination.isBefore(pages[index], at) ? pages[index] : pages[index - 1];
    if (before) show({ place: before, from: from });
  }

  function goTo(number) {
    if (!complete || !pages[number - 1]) return;
    clearSelection();
    show({ place: pages[number - 1] });
  }

  function findBlock(id) { return content.querySelector('.k[data-id="' + CSS.escape(id) + '"]'); }
  function findWord(place) {
    var block = findBlock(place.block);
    return block && block.querySelector('.w[data-w="' + Number(place.word) + '"]');
  }

  function firstWord() {
    var node = chunks[at.c].node;
    var line = measured[at.c].lines[at.l];
    var block = node.children[line.block];
    var words = block.querySelectorAll('.w');
    var top = node.getBoundingClientRect().top + line.top;
    var low = 0;
    var high = words.length;
    while (low < high) {
      var middle = (low + high) >> 1;
      var rects = words[middle].getClientRects();
      // A long word may begin on the line before.
      if (rects.length > 0 && (rects[0].top + rects[0].bottom) / 2 >= top) high = middle;
      else low = middle + 1;
    }
    var word = words[low] || words[words.length - 1];
    return { chunk: at.c, block: block.dataset.id, word: word ? Number(word.dataset.w) : 0 };
  }

  function lineOf(place) {
    var node = chunks[place.chunk].node;
    var lines = measured[place.chunk].lines;
    var block = findBlock(place.block);
    var index = block ? Array.prototype.indexOf.call(node.children, block) : 0;
    var rects = (findWord(place) || block || node).getClientRects();
    var y = rects.length > 0 ? (rects[0].top + rects[0].bottom) / 2 - node.getBoundingClientRect().top : 0;
    var found = 0;
    for (var l = 0; l < lines.length; l++) {
      if (lines[l].block < index) found = l + 1;
      else if (lines[l].block === index && findWord(place) && lines[l].bottom <= y) found = l + 1;
    }
    return { c: place.chunk, l: Math.max(0, Math.min(lines.length - 1, found)) };
  }

  /** After a change of the size of the text or the window. The reading place stays. */
  function layOut(all) {
    if (chunks.length === 0) return;
    if (all) lineHeights = {};
    chunks.forEach(function (chunk, index) {
      if (!all && !chunk.images) return;
      measured[index] = null;
      if (chunk.node && chunk.ready) measure(index, chunk.node);
    });
    recount();
  }

  function recount() {
    pages = [];
    complete = false;
    if (place) show({ word: place });
    else if (at) show({ place: at });
    else showWanted();
  }

  function setSize(next) {
    if (next === size) return;
    size = next;
    root.style.setProperty('--size', size + 'px');
    layOut(true);
  }

  // Selection --------------------------------------------------------------------------------

  function placeOf(word) {
    return { block: word.closest('.k').dataset.id, word: Number(word.dataset.w) };
  }
  function isBefore(a, b) {
    return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  }
  function ends() {
    if (!selection) return null;
    var start = findWord(selection.start);
    var end = findWord(selection.end);
    return start && end ? { start: start, end: end } : null;
  }
  function holdsSelection(chunk) {
    var words = ends();
    if (!words) return false;
    var first = words.start.closest('.chunk');
    var last = words.end.closest('.chunk');
    return chunk.node === first || chunk.node === last || (isBefore(first, chunk.node) && isBefore(chunk.node, last));
  }

  function select(from, to) {
    var ordered = from === to || isBefore(from, to);
    selection = { start: placeOf(ordered ? from : to), end: placeOf(ordered ? to : from) };
    drawSelection();
  }

  function announce() {
    if (!selection) return;
    selectionId++;
    ['saved', 'niqqud'].forEach(function (name) { button(name === 'saved' ? 'save' : name).setAttribute('aria-pressed', 'false'); });
    post({ type: 'select', id: selectionId, start: selection.start, end: selection.end });
    toolbar.hidden = false;
    placeToolbar();
  }

  function clearSelection() {
    if (!selection) return;
    selection = null;
    selectionId++;
    drawSelection();
    post({ type: 'deselect' });
  }

  /** The words that are visible are above this. */
  function pageBottom() { return page ? Math.min(height, page.bottom) : height; }

  function lineRects() {
    var words = ends();
    if (!words) return [];
    var range = document.createRange();
    range.setStartBefore(words.start.firstChild);
    range.setEndAfter(words.end.lastChild);
    return Array.prototype.filter.call(range.getClientRects(), function (rect) {
      // Whole blocks inside the range are listed too, next to the lines in them.
      return rect.width > 0 && rect.height < size * 3.2;
    });
  }

  function edge(word, atStart) {
    var rects = word.getClientRects();
    var rect = rects[atStart ? 0 : rects.length - 1];
    var left = HEBREW.test(word.textContent) !== atStart;
    return { x: left ? rect.left : rect.right, top: rect.top, bottom: rect.bottom, left: left };
  }

  var handles = ['start', 'end'].map(function (role) {
    var handle = element('div', 'handle', document.body);
    handle.hidden = true;
    handle.setAttribute('aria-hidden', 'true');
    handle.addEventListener('pointerdown', function (event) { beginDrag(event, handle, role); });
    handle.addEventListener('pointermove', function (event) {
      if (!drag || drag.handle !== handle) return;
      drag.x = event.clientX;
      drag.y = event.clientY;
      moveDrag();
    });
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
    return handle;
  });

  function drawSelection() {
    marks.forEach(function (mark) { mark.remove(); });
    marks = [];
    var words = ends();
    var origin = content.getBoundingClientRect();
    if (!words) {
      toolbar.hidden = true;
      handles.forEach(function (handle) { handle.hidden = true; });
      return;
    }
    lineRects().forEach(function (rect) {
      var mark = element('div', 'mark', content);
      mark.style.cssText = 'left:' + (rect.left - origin.left - 1) + 'px;top:' + (rect.top - origin.top) +
        'px;width:' + (rect.width + 2) + 'px;height:' + rect.height + 'px';
      marks.push(mark);
    });
    [edge(words.start, true), edge(words.end, false)].forEach(function (place, index) {
      var handle = handles[index];
      // While dragging, the ends may have changed places; the finger keeps its handle.
      // An end can be on another page.
      handle.hidden = !(drag && drag.handle === handle) && (place.bottom < 1 || place.bottom > pageBottom() + 1);
      handle.className = 'handle ' + (place.left ? 'left' : 'right');
      handle.style.left = place.x - (place.left ? 40 : 8) + 'px';
      handle.style.top = place.bottom + 'px';
    });
    if (!toolbar.hidden) placeToolbar();
  }

  function placeToolbar() {
    if (toolbar.hidden) return;
    var rects = lineRects().filter(function (rect) { return rect.bottom > 0 && rect.top < pageBottom(); });
    if (rects.length === 0) return;
    var top = Math.min.apply(null, rects.map(function (rect) { return rect.top; }));
    var bottom = Math.max.apply(null, rects.map(function (rect) { return rect.bottom; }));
    var center = (rects[0].left + rects[0].right) / 2;
    var wide = toolbar.offsetWidth;
    var tall = toolbar.offsetHeight;
    var x = Math.max(8, Math.min(window.innerWidth - wide - 8, center - wide / 2));
    var y = top - tall - 8;
    if (y < 4) y = bottom + 32;
    if (y > window.innerHeight - tall - 4) y = Math.max(4, (window.innerHeight - tall) / 2);
    toolbar.style.left = x + 'px';
    toolbar.style.top = y + 'px';
  }

  function beginDrag(event, handle, role) {
    var words = ends();
    if (!words) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    var own = edge(role === 'start' ? words.start : words.end, role === 'start');
    drag = { handle: handle, fixed: role === 'start' ? selection.end : selection.start,
      dx: own.x + (own.left ? 4 : -4) - event.clientX, dy: (own.top + own.bottom) / 2 - event.clientY,
      x: event.clientX, y: event.clientY, edge: 0, timer: setInterval(turnWhileDragging, 50) };
    toolbar.hidden = true;
  }

  /** Holding a handle at the top or bottom for a moment turns the page, to select across pages. */
  function turnWhileDragging() {
    if (!drag) return;
    var up = drag.y + drag.dy < 4;
    var down = drag.y > height - 12;
    if (!up && !down) { drag.edge = 0; return; }
    if (++drag.edge < 14) return;
    drag.edge = -6;
    turn(down, true);
    moveDrag();
  }

  function moveDrag() {
    var word = wordNear(drag.x + drag.dx, drag.y + drag.dy);
    var fixed = findWord(drag.fixed);
    if (word && fixed) select(fixed, word);
  }

  function endDrag() {
    if (!drag) return;
    clearInterval(drag.timer);
    drag = null;
    announce();
  }

  function wordNear(x, y) {
    x = Math.max(1, Math.min(window.innerWidth - 1, x));
    y = Math.max(1, Math.min(pageBottom() - 1, y));
    var hits = document.elementsFromPoint(x, y);
    var block = null;
    for (var index = 0; index < hits.length; index++) {
      if (hits[index].classList.contains('w')) return hits[index];
      block = block || hits[index].closest('.k');
    }
    if (!block) {
      var closest = Infinity;
      content.querySelectorAll('.k').forEach(function (candidate) {
        var rect = candidate.getBoundingClientRect();
        var distance = Math.max(rect.top - y, y - rect.bottom);
        if (distance < closest && candidate.querySelector('.w')) { closest = distance; block = candidate; }
      });
    }
    if (!block) return null;
    var best = null;
    var least = Infinity;
    block.querySelectorAll('.w').forEach(function (word) {
      Array.prototype.forEach.call(word.getClientRects(), function (rect) {
        var dx = Math.max(rect.left - x, 0, x - rect.right);
        var dy = Math.max(rect.top - y, 0, y - rect.bottom);
        var distance = dx + dy * 20;
        if (distance < least) { least = distance; best = word; }
      });
    });
    return best;
  }

  // A click only follows a tap, never a swipe.
  document.addEventListener('click', function (event) {
    if (toolbar.contains(event.target) || handles.indexOf(event.target) >= 0) return;
    if (overlayOpen) {
      overlayOpen = false;
      post({ type: 'dismiss' });
      return;
    }
    var word = event.target.closest && event.target.closest('.w');
    var words = ends();
    var again = word && words && words.start === word && words.end === word;
    if (!word || again) return clearSelection();
    toolbar.hidden = true;
    select(word, word);
    announce();
  });

  var swipe = null;
  document.addEventListener('touchstart', function (event) {
    var own = toolbar.contains(event.target) || handles.indexOf(event.target) >= 0;
    var touch = event.touches[0];
    swipe = event.touches.length === 1 && !own ? { x: touch.clientX, y: touch.clientY } : null;
  }, { passive: true });
  document.addEventListener('touchend', function (event) {
    if (!swipe || drag) return;
    var touch = event.changedTouches[0];
    var dx = touch.clientX - swipe.x;
    var dy = touch.clientY - swipe.y;
    swipe = null;
    // The next page comes from the side where the text goes on.
    if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) turn(dx > 0 === rtl, false);
  }, { passive: true });
  document.addEventListener('contextmenu', function (event) { event.preventDefault(); });

  document.addEventListener('keydown', function (event) {
    var words = ends();
    if (event.key === 'PageDown' || event.key === 'PageUp') return turn(event.key === 'PageDown', false);
    if (!words) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') turn((event.key === 'ArrowLeft') === rtl, false);
      return;
    }
    if (event.key === 'Escape') return clearSelection();
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    var all = Array.prototype.slice.call(content.querySelectorAll('.w'));
    var forward = (event.key === 'ArrowLeft') === (words.end.closest('.k').dir === 'rtl');
    var next = all[all.indexOf(words.end) + (forward ? 1 : -1)];
    if (!next || (event.shiftKey && isBefore(next, words.start))) return;
    select(event.shiftKey ? words.start : next, next);
    var rect = next.getBoundingClientRect();
    if (rect.bottom > pageBottom() + 1 || rect.top < -1) turn(rect.top > 0, true);
    announce();
  });

  window.addEventListener('resize', function () {
    var wider = window.innerWidth !== width;
    if (!wider && window.innerHeight === height) return;
    width = window.innerWidth;
    height = window.innerHeight;
    // Behind another screen it can be without any size for a moment.
    if (width > 0 && height > 0) layOut(wider);
  });

  // Toolbar ----------------------------------------------------------------------------------

  function button(name) { return toolbar.querySelector('[data-action="' + name + '"]'); }

  toolbar.addEventListener('click', function (event) {
    var target = event.target.closest('button');
    if (target && !target.disabled) post({ type: 'action', name: target.dataset.action, id: selectionId });
  });

  function setToolbar(message) {
    if (message.id !== selectionId) return;
    var save = button('save');
    save.setAttribute('aria-pressed', String(message.saved));
    save.setAttribute('aria-label', message.saved ? 'Saved. Open the entry' : 'Save');
    save.querySelector('.off').toggleAttribute('hidden', message.saved);
    save.querySelector('.on').toggleAttribute('hidden', !message.saved);
    var niqqud = button('niqqud');
    niqqud.setAttribute('aria-pressed', String(message.niqqud));
    niqqud.setAttribute('aria-label', message.niqqud ? 'Remove niqqud' : 'Add niqqud');
    niqqud.disabled = !message.canNiqqud;
    niqqud.classList.toggle('busy', message.busy);
  }

  function replaceBlocks(blocks) {
    var changed = {};
    blocks.forEach(function (data) {
      var old = findBlock(data.id);
      if (!old) return;
      var node = old.closest('.chunk');
      old.replaceWith(buildBlock(data));
      chunks.forEach(function (chunk, index) { if (chunk.node === node) changed[index] = node; });
    });
    Object.keys(changed).forEach(function (index) { measure(Number(index), changed[index]); });
    recount();
  }

  /** Colors the words that are in the dictionary. The lines stay as they are. */
  function setSaved(message) {
    content.querySelectorAll('.k').forEach(function (block) {
      var saved = message.words[block.dataset.id];
      if (!saved) return;
      block.querySelectorAll('.w').forEach(function (word) {
        word.classList.toggle('saved', saved.indexOf(Number(word.dataset.w)) >= 0);
      });
    });
  }

  function receive(event) {
    var message;
    try { message = JSON.parse(event.data); } catch (error) { return; }
    if (!message) return;
    if (message.type === 'open') open(message);
    else if (message.type === 'chunk') fill(message.index, message.blocks);
    else if (message.type === 'blocks') replaceBlocks(message.blocks);
    else if (message.type === 'toolbar') setToolbar(message);
    else if (message.type === 'size') setSize(message.size);
    else if (message.type === 'colors') applyColors(message.colors);
    else if (message.type === 'overlay') overlayOpen = message.open;
    else if (message.type === 'deselect') clearSelection();
    else if (message.type === 'saved') setSaved(message);
    else if (message.type === 'turn') turn(message.forward, false);
    else if (message.type === 'goto') goTo(message.page);
  }
  // react-native-webview delivers messages to the document on Android and to the window on iOS.
  document.addEventListener('message', receive);
  window.addEventListener('message', receive);
  post({ type: 'ready' });
})();
`;

const icon = (path: string, attributes = '') =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" ${attributes}><path d="${path}"/></svg>`;

const BOOKMARK = 'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z';
const TOOLBAR = `<div id="toolbar" role="toolbar" aria-label="Selected text" hidden>
<button data-action="copy" aria-label="Copy">${icon('M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z')}</button>
<button data-action="save" aria-label="Save" aria-pressed="false">${icon('M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2zm0 15l-5-2.18L7 18V5h10v13z', 'class="off"')}${icon(BOOKMARK, 'class="on" hidden')}</button>
<button data-action="niqqud" aria-label="Add niqqud" aria-pressed="false"><span aria-hidden="true">אָ</span></button>
<button data-action="translate" aria-label="Translate">${icon('M12.87 15.07l-2.54-2.51.03-.03c1.74-1.94 2.98-4.17 3.71-6.53H17V4h-7V2H8v2H1v1.99h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z')}</button>
</div>`;

/** `nonce` allows exactly this script. Everything else, and every connection, is forbidden. */
export const buildPage = (nonce: string) => `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>Reader</title><style>${STYLE}</style></head>
<body><div id="view"><div id="measure" aria-hidden="true"></div><div id="content"></div></div><div id="cover"></div>${TOOLBAR}<script nonce="${nonce}">${SCRIPT}</script></body></html>`;
