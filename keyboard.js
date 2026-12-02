'use strict';
/* On-screen keyboard for the game, laid out like a standard Android keyboard: number row,
   QWERTY letters, Shift (tap = one capital, double-tap = caps lock, auto-capital at the start
   and after . ! ?), Backspace (hold to repeat), two symbol pages, comma, space (double space
   types ". "), period and Done. It is always on screen, so the layout never changes size, and the
   phone's own keyboard stays hidden (the answer box uses inputmode="none"). */
(() => {
  const kbd = $('#kbd');
  const NUM = '1234567890'.split('');
  const PAGES = {
    abc:  [NUM, 'qwertyuiop'.split(''), 'asdfghjkl'.split(''), ['SHIFT', ...'zxcvbnm'.split(''), 'BACK'], ['SYM', ',', 'SPACE', '.', 'ENTER']],
    sym:  [NUM, '@#$_&-+()/'.split(''), ['*', '"', "'", ':', ';', '!', '?', '%', '='], ['SYM2', ...'<>[]{}'.split(''), '\\', 'BACK'], ['ABC', ',', 'SPACE', '.', 'ENTER']],
    sym2: [NUM, ['~', '`', '|', '•', '√', 'π', '÷', '×', '¶', '∆'], ['£', '¢', '€', '¥', '^', '°', '©', '®', '™'], ['SYM', '℅', '§', '¿', '¡', '«', '»', '…', 'BACK'], ['ABC', ',', 'SPACE', '.', 'ENTER']]
  };
  const ICONS = {
    SHIFT: '<svg viewBox="0 0 24 24"><path d="M12 4l8 8h-4.5v7h-7v-7H4z"/></svg>',
    BACK: '<svg viewBox="0 0 24 24"><path d="M21 5H9l-6 7 6 7h12z"/><path d="M12 9l6 6M18 9l-6 6"/></svg>'
  };
  let page = 'abc', shift = 'once', lastShift = 0, lastSpace = 0, repeat = null;

  function render() {
    kbd.innerHTML = PAGES[page].map((row, r) => `<div class="krow${r === 0 ? ' num' : ''}${page === 'abc' && r === 2 ? ' mid' : ''}">` + row.map(k => {
      if (k === 'SHIFT') return `<button class="key fn shift ${shift}" data-k="SHIFT" aria-label="Shift">${ICONS.SHIFT}</button>`;
      if (k === 'BACK') return `<button class="key fn" data-k="BACK" aria-label="Backspace">${ICONS.BACK}</button>`;
      if (k === 'SYM') return `<button class="key fn" data-k="SYM">?123</button>`;
      if (k === 'SYM2') return `<button class="key fn" data-k="SYM2">=\\&lt;</button>`;
      if (k === 'ABC') return `<button class="key fn" data-k="ABC">ABC</button>`;
      if (k === 'SPACE') return `<button class="key space" data-k="SPACE" aria-label="Space"></button>`;
      if (k === 'ENTER') return `<button class="key enter" data-k="ENTER">Done</button>`;
      const c = page === 'abc' && shift !== 'off' ? k.toUpperCase() : k;
      return `<button class="key" data-k="${esc(c)}" data-c="${esc(c)}">${esc(c)}</button>`;
    }).join('') + '</div>').join('');
  }

  const before = () => hBox.value.slice(0, hBox.selectionStart ?? hBox.value.length);
  // Android-style auto-capital: at the very start, after a new line, or after . ! ? and a space.
  function autoShift() {
    if (shift === 'lock') return;
    const b = before();
    const next = !b.trim() || /[.!?]\s+$/.test(b) || /\n$/.test(b) ? 'once' : 'off';
    if (next !== shift) { shift = next; render(); }
  }
  function changed() { hBox.dispatchEvent(new Event('input', { bubbles: true })); }

  function insert(t) {
    const v = hBox.value, a = hBox.selectionStart ?? v.length, b = hBox.selectionEnd ?? v.length;
    const room = LIMIT - (v.length - (b - a));
    if (room <= 0) return;
    t = t.slice(0, room);
    hBox.value = v.slice(0, a) + t + v.slice(b);
    hBox.setSelectionRange(a + t.length, a + t.length);
    changed();
  }
  function backspace() {
    const v = hBox.value; let a = hBox.selectionStart ?? v.length; const b = hBox.selectionEnd ?? v.length;
    if (a === b) { if (!a) return; a -= /[\uDC00-\uDFFF]/.test(v[a - 1]) && a > 1 ? 2 : 1; }
    hBox.value = v.slice(0, a) + v.slice(b);
    hBox.setSelectionRange(a, a);
    changed(); autoShift();
  }

  function press(k) {
    if (k === 'SHIFT') {
      const now = Date.now();
      shift = shift === 'lock' ? 'off' : now - lastShift < 350 ? 'lock' : shift === 'off' ? 'once' : 'off';
      lastShift = now; render(); return;
    }
    if (k === 'SYM' || k === 'SYM2' || k === 'ABC') { page = k === 'SYM' ? 'sym' : k === 'SYM2' ? 'sym2' : 'abc'; render(); return; }
    if (k === 'ENTER') { gameEnter(); return; }
    if (!beginDraft()) return;                 // answer already submitted this round
    if (k === 'BACK') { backspace(); return; }
    if (k === 'SPACE') {
      const now = Date.now(), b = before();
      // Double space after a word types ". " like Android does.
      if (now - lastSpace < 450 && /[A-Za-z0-9] $/.test(b)) { backspace(); insert('. '); lastSpace = 0; }
      else { insert(' '); lastSpace = now; }
      autoShift(); return;
    }
    insert(k); lastSpace = 0;
    if (shift === 'once') { shift = 'off'; render(); }
    if (/[.!?]/.test(k)) autoShift();
  }

  const stopRepeat = () => { clearTimeout(repeat); clearInterval(repeat); repeat = null; kbd.querySelectorAll('.pressed').forEach(x => x.classList.remove('pressed')); };
  kbd.addEventListener('pointerdown', e => {
    const key = e.target.closest('.key');
    e.preventDefault();                       // keep focus (and the caret) in the answer box
    if (!key || kbd.classList.contains('off')) return;
    try { navigator.vibrate?.(8); } catch {}
    const k = key.dataset.k;
    stopRepeat();
    key.classList.add('pressed');
    if (key.dataset.c) { key.classList.add('pop'); setTimeout(() => key.classList.remove('pop'), 140); }
    press(k);
    if (k === 'BACK') repeat = setTimeout(() => { repeat = setInterval(backspace, 55); }, 420);   // hold to keep deleting
    const fresh = kbd.querySelector(`[data-k="${CSS.escape(k === 'SHIFT' ? 'SHIFT' : k)}"]`);
    fresh?.classList.add('pressed');
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => kbd.addEventListener(t, stopRepeat));
  kbd.addEventListener('contextmenu', e => e.preventDefault());

  // The keyboard is always live; it only dims (without moving) after you've answered during a round.
  // Each fresh answer starts on letters with a capital.
  const sync = () => {
    if (kbd.classList.contains('off')) stopRepeat();
    if (!hBox.value && (page !== 'abc' || shift !== 'once')) { page = 'abc'; shift = 'once'; render(); }
  };
  new MutationObserver(sync).observe(hBox, { attributes: true, attributeFilter: ['readonly'] });
  hBox.addEventListener('input', () => { if (!hBox.value) sync(); });
  hBox.addEventListener('click', autoShift);   // tapping to move the caret updates auto-capital
  render(); sync();
})();
