/**
 * The page inside the WebView. It is fixed: text arrives as data through messages and is only ever
 * set as text, never as HTML, so nothing in an imported file can run or load anything. All
 * decisions are made in the app; the page lays out text and reports taps. See bridge.ts for the
 * messages.
 */
const STYLE = String.raw`
:root { --size: 20px; --text: #000; --background: #fff; --secondary: #666; --accent: #06c;
  --highlight: #cde; --panel: #eee; }
html { background: var(--background); overflow-x: clip; }
body { margin: 0; padding: 0 24px; color: var(--text); font: var(--size)/1.7 sans-serif;
  overflow-wrap: anywhere; user-select: none; -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent; -webkit-text-size-adjust: none; }
#content { position: relative; isolation: isolate; padding-bottom: 50vh; }
.k { margin: 0 0 0.8em; white-space: pre-line; text-align: start; }
.heading { font-weight: bold; line-height: 1.4; margin-top: 1.2em; }
.l1 { font-size: 1.5em; } .l2 { font-size: 1.3em; } .l3 { font-size: 1.15em; }
.list-item { margin-inline-start: 1.6em; }
.marker { display: inline-block; min-width: 1.6em; margin-inline-start: -1.6em; color: var(--secondary); }
.time { display: block; width: fit-content; min-height: 32px; margin: 0; padding: 4px 12px 0 0; border: 0;
  background: none; color: var(--accent); font: 14px/28px sans-serif; direction: ltr; }
.current { box-shadow: -4px 0 0 var(--background), -8px 0 0 var(--accent); }
.current[dir=rtl] { box-shadow: 4px 0 0 var(--background), 8px 0 0 var(--accent); }
.quote { margin-inline: 1.2em; }
.notice { color: var(--secondary); font-size: 0.85em; text-align: center; }
.image { text-align: center; }
.image img { max-width: 100%; max-height: 80vh; }
.b { font-weight: bold; } .i { font-style: italic; }
.mark { position: absolute; z-index: -1; background: var(--highlight); border-radius: 3px; }
.handle { position: absolute; width: 48px; height: 48px; touch-action: none; }
.handle::after { content: ''; position: absolute; top: 0; width: 22px; height: 22px;
  background: var(--accent); }
.handle.left::after { right: 8px; border-radius: 50% 0 50% 50%; }
.handle.right::after { left: 8px; border-radius: 0 50% 50% 50%; }
#toolbar { position: absolute; display: flex; background: var(--panel); border-radius: 12px;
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
  var content = document.getElementById('content');
  var toolbar = document.getElementById('toolbar');
  var root = document.documentElement;
  var chunks = [];
  var size = 20;
  var overlayOpen = false;
  var touched = false;
  var anchor = null;
  var selection = null;
  var selectionId = 0;
  var marks = [];
  var drag = null;
  var current = null;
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
    if (data.id === current) block.classList.add('current');
    if (data.time) {
      var time = element('button', 'time', block);
      time.textContent = data.time;
      time.setAttribute('aria-label', 'Play from ' + data.time);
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
          word = element('span', 'w', block);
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

  /** A guess, corrected once the text is there. The browser keeps the visible text in place. */
  function estimate(chunk) {
    var perLine = Math.max(8, content.clientWidth / (size * 0.52));
    return Math.max(20, Math.ceil(chunk.length / perLine) * size * 1.95);
  }

  function fill(index, blocks) {
    var chunk = chunks[index];
    if (!chunk || chunk.loaded) return;
    chunk.loaded = true;
    chunk.requested = false;
    chunk.node.style.height = '';
    blocks.forEach(function (block) { chunk.node.appendChild(buildBlock(block)); });
    if (!touched && anchor) restore(anchor);
    // A text that fits on the screen is never scrolled, but it has been read.
    else if (!touched) reportPosition();
    drawSelection();
  }

  function empty(chunk) {
    if (!chunk.loaded || holdsSelection(chunk)) return;
    chunk.node.style.height = chunk.node.offsetHeight + 'px';
    chunk.node.textContent = '';
    chunk.loaded = false;
  }

  function request(index) {
    var chunk = chunks[index];
    if (!chunk || chunk.loaded || chunk.requested) return;
    chunk.requested = true;
    post({ type: 'need', index: index });
  }

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      var index = Number(entry.target.dataset.index);
      if (entry.isIntersecting) request(index);
      else empty(chunks[index]);
    });
  }, { rootMargin: '300% 0px' });

  function open(message) {
    size = message.size;
    applyColors(message.colors);
    root.style.setProperty('--size', size + 'px');
    observer.disconnect();
    selection = null;
    chunks.forEach(function (chunk) { chunk.node.remove(); });
    chunks = message.chunks.map(function (length, index) {
      var node = element('div', 'chunk', content);
      node.dataset.index = index;
      return { length: length, node: node, loaded: false, requested: false };
    });
    chunks.forEach(function (chunk) { chunk.node.style.height = estimate(chunk) + 'px'; });
    touched = false;
    anchor = message.anchor;
    if (anchor && chunks[anchor.chunk]) {
      window.scrollTo(0, chunks[anchor.chunk].node.offsetTop);
    }
    chunks.forEach(function (chunk) { observer.observe(chunk.node); });
  }

  function applyColors(colors) {
    Object.keys(colors).forEach(function (name) { root.style.setProperty('--' + name, colors[name]); });
  }

  // What is being said -----------------------------------------------------------------------

  var lastTouch = 0;
  document.addEventListener('touchstart', function () { lastTouch = Date.now(); }, { passive: true });

  function setCurrent(message) {
    var old = current && findBlock(current);
    if (old) old.classList.remove('current');
    current = message.block;
    var block = current && findBlock(current);
    if (block) block.classList.add('current');
    // Not while the user is looking at something else.
    if (!message.scroll || !current || selection || Date.now() - lastTouch < 5000) return;
    var target = block || (chunks[message.chunk] && chunks[message.chunk].node);
    if (!target) return;
    var rect = target.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > window.innerHeight * 0.85) {
      touched = true;
      window.scrollBy({ top: rect.top - window.innerHeight * 0.2, behavior: block ? 'smooth' : 'auto' });
    }
  }

  // Reading position -------------------------------------------------------------------------

  function findBlock(id) { return content.querySelector('.k[data-id="' + CSS.escape(id) + '"]'); }
  function findWord(place) {
    var block = findBlock(place.block);
    return block && block.querySelector('.w[data-w="' + Number(place.word) + '"]');
  }

  function firstVisible() {
    for (var c = 0; c < chunks.length; c++) {
      if (!chunks[c].loaded || chunks[c].node.getBoundingClientRect().bottom <= 1) continue;
      var blocks = chunks[c].node.children;
      for (var b = 0; b < blocks.length; b++) {
        if (blocks[b].getBoundingClientRect().bottom <= 1) continue;
        var words = blocks[b].querySelectorAll('.w');
        var low = 0;
        var high = words.length;
        while (low < high) {
          var middle = (low + high) >> 1;
          if (words[middle].getBoundingClientRect().bottom > 1) high = middle;
          else low = middle + 1;
        }
        var found = words[low] || blocks[b];
        return { block: blocks[b].dataset.id, word: words[low] ? low : 0,
          offset: found.getBoundingClientRect().top };
      }
      return null;
    }
    return null;
  }

  function restore(place) {
    var target = findWord(place) || findBlock(place.block);
    if (!target) return;
    window.scrollBy(0, target.getBoundingClientRect().top - place.offset);
  }

  function reportPosition() {
    var place = firstVisible();
    if (!place) return;
    if (touched) anchor = null;
    post({ type: 'position', block: place.block, word: place.word, offset: place.offset,
      end: window.scrollY + window.innerHeight >= root.scrollHeight - window.innerHeight / 2 });
  }

  function keepingPlace(change) {
    // The same place for several changes in a row, or it would drift by a little every time.
    var place = (!touched && anchor) || firstVisible();
    anchor = place;
    touched = false;
    change();
    if (place) {
      restore(place);
      // The text above is still being measured, so the place is checked again afterwards.
      requestAnimationFrame(function () { restore(place); drawSelection(); reportPosition(); });
    }
  }

  function setSize(next) {
    if (next === size) return;
    keepingPlace(function () {
      size = next;
      root.style.setProperty('--size', size + 'px');
      chunks.forEach(function (chunk) {
        if (!chunk.loaded) chunk.node.style.height = estimate(chunk) + 'px';
      });
    });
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
    var handle = element('div', 'handle', content);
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
      handle.hidden = false;
      handle.className = 'handle ' + (place.left ? 'left' : 'right');
      handle.style.left = place.x - origin.left - (place.left ? 40 : 8) + 'px';
      handle.style.top = place.bottom - origin.top + 'px';
    });
    if (!toolbar.hidden) placeToolbar();
  }

  function placeToolbar() {
    var rects = lineRects();
    if (rects.length === 0 || toolbar.hidden) return;
    var top = Math.min.apply(null, rects.map(function (rect) { return rect.top; }));
    var bottom = Math.max.apply(null, rects.map(function (rect) { return rect.bottom; }));
    var center = (rects[0].left + rects[0].right) / 2;
    var width = toolbar.offsetWidth;
    var height = toolbar.offsetHeight;
    var origin = content.getBoundingClientRect();
    var x = Math.max(8, Math.min(window.innerWidth - width - 8, center - width / 2));
    var y = top - height - 8;
    if (y < 4) y = bottom + 32;
    if (y > window.innerHeight - height - 4) y = Math.max(4, Math.min(window.innerHeight - height - 4, (window.innerHeight - height) / 2));
    toolbar.style.left = x - origin.left + 'px';
    toolbar.style.top = y - origin.top + 'px';
  }

  function beginDrag(event, handle, role) {
    var words = ends();
    if (!words) return;
    event.preventDefault();
    touched = true;
    handle.setPointerCapture(event.pointerId);
    var own = edge(role === 'start' ? words.start : words.end, role === 'start');
    drag = { handle: handle, fixed: role === 'start' ? selection.end : selection.start,
      dx: own.x + (own.left ? 4 : -4) - event.clientX, dy: (own.top + own.bottom) / 2 - event.clientY,
      x: event.clientX, y: event.clientY, timer: setInterval(scrollWhileDragging, 16) };
    toolbar.hidden = true;
  }

  function scrollWhileDragging() {
    if (!drag) return;
    var y = drag.y + drag.dy;
    var step = y < 30 ? -6 : drag.y > window.innerHeight - 40 ? 6 : 0;
    if (step === 0) return;
    window.scrollBy(0, step);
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
    y = Math.max(1, Math.min(window.innerHeight - 1, y));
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

  // A click only follows a tap, never a scroll.
  document.addEventListener('click', function (event) {
    if (toolbar.contains(event.target) || handles.indexOf(event.target) >= 0) return;
    touched = true;
    var time = event.target.closest && event.target.closest('.time');
    if (time) return post({ type: 'time', block: time.closest('.k').dataset.id });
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

  document.addEventListener('touchmove', function () {
    touched = true;
    if (!overlayOpen || drag) return;
    overlayOpen = false;
    post({ type: 'dismiss' });
  }, { passive: true });
  document.addEventListener('contextmenu', function (event) { event.preventDefault(); });

  document.addEventListener('keydown', function (event) {
    var words = ends();
    if (!words) return;
    if (event.key === 'Escape') return clearSelection();
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    var all = Array.prototype.slice.call(content.querySelectorAll('.w'));
    var forward = (event.key === 'ArrowLeft') === (words.end.closest('.k').dir === 'rtl');
    var next = all[all.indexOf(words.end) + (forward ? 1 : -1)];
    if (!next || (event.shiftKey && isBefore(next, words.start))) return;
    select(event.shiftKey ? words.start : next, next);
    next.scrollIntoView({ block: 'nearest' });
    announce();
  });

  var idle;
  window.addEventListener('scroll', function () {
    clearTimeout(idle);
    idle = setTimeout(function () {
      if (!drag) placeToolbar();
      if (touched) reportPosition();
    }, 200);
  }, { passive: true });
  window.addEventListener('resize', function () {
    keepingPlace(function () {});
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
    keepingPlace(function () {
      blocks.forEach(function (data) {
        var old = findBlock(data.id);
        if (old) old.replaceWith(buildBlock(data));
      });
      drawSelection();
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
    else if (message.type === 'current') setCurrent(message);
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
<body><div id="content">${TOOLBAR}</div><script nonce="${nonce}">${SCRIPT}</script></body></html>`;
