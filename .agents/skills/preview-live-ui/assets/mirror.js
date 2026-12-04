const desktop = document.querySelector('.desktop iframe');
const phone = document.querySelector('.phone iframe');
const panes = document.querySelector('.panes');
const controls = [
  'button', 'a[href]', 'summary', 'input:not([type="hidden"]):not([type="file"]):not([type="password"])',
  'textarea', 'select', '[role="button"]', '[role="switch"]', '[role="combobox"]', '[role="menuitem"]', '[role="option"]',
  '[data-preview-key]',
].join(',');
const toggle = 'input[type="checkbox"], input[type="radio"]';
const field = 'textarea, input:not([type="button"]):not([type="submit"]):not([type="reset"])';
let replaying = false;

function controlKey(node) {
  if (node.dataset.previewKey) return JSON.stringify(['key', node.dataset.previewKey]);
  const labelledBy = (node.getAttribute('aria-labelledby') || '').split(/\s+/)
    .map(id => node.ownerDocument.getElementById(id)?.textContent).filter(Boolean).join(' ');
  const labels = Array.from(node.labels || [], label => label.textContent).join(' ');
  const name = node.getAttribute('data-testid') || node.getAttribute('aria-label') || labelledBy ||
    labels || node.name || node.placeholder || node.textContent || node.getAttribute('href') || node.id;
  const kind = node.getAttribute('role') || (node.localName === 'input' ? node.type : node.localName);
  return name?.trim() ? JSON.stringify([kind, name.trim().replace(/\s+/g, ' ')]) : null;
}

function findUniqueControl(doc, key) {
  const matches = Array.from(doc.querySelectorAll(controls)).filter(node =>
    !node.closest('[hidden], [inert], [aria-hidden="true"]') && node.getClientRects().length && controlKey(node) === key
  );
  return matches.length === 1 ? matches[0] : null;
}

function replay(event, source, target) {
  const win = target.ownerDocument.defaultView;
  if (event.type === 'mousedown') {
    target.dispatchEvent(new win.MouseEvent('mousedown', { button: 0, buttons: 1, bubbles: true, cancelable: true }));
    return;
  }
  if (event.type === 'click') {
    if (!source.matches(field + ', select')) target.click();
    return;
  }
  if (source.matches(toggle)) {
    if (event.type === 'change' && source.checked !== target.checked) target.click();
    return;
  }
  if (!source.matches(field + ', select')) return;

  if (event.type === 'focusout') {
    // Trigger blur-to-save handlers without moving the user's keyboard focus to the peer.
    target.dispatchEvent(new win.FocusEvent('blur'));
    target.dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }));
    return;
  }
  if (event.type === 'input' && source.localName === 'select') return;
  if (source.matches('select[multiple]') && target.matches('select[multiple]')) {
    const selected = new Set(Array.from(source.selectedOptions, option => option.value));
    for (const option of target.options) option.selected = selected.has(option.value);
  } else {
    const fieldTypes = { input: win.HTMLInputElement, textarea: win.HTMLTextAreaElement, select: win.HTMLSelectElement };
    const prototype = fieldTypes[target.localName]?.prototype;
    if (!prototype) return;
    // Use the native setter so controlled inputs observe the new value.
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(target, source.value);
  }
  target.dispatchEvent(new win.Event(event.type, { bubbles: true }));
}

function attach(frame, peer) {
  const doc = frame.contentDocument;
  if (!doc) return;
  function mirror(event) {
    if (replaying || (event.type === 'click' && !event.isTrusted)) return;
    const source = event.target.closest?.(controls);
    if (event.type === 'mousedown' && (event.button !== 0 || !source?.matches('[role="combobox"]:not(input, select)'))) return;
    const key = source && controlKey(source);
    const peerDoc = peer.contentDocument;
    if (!key || !peerDoc || findUniqueControl(doc, key) !== source) return;
    const target = findUniqueControl(peerDoc, key);
    if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true') return;
    replaying = true;
    try {
      replay(event, source, target);
    } finally {
      replaying = false;
    }
  }
  for (const type of ['mousedown', 'click', 'input', 'change', 'focusout']) doc.addEventListener(type, mirror, true);
}

function fit(frame) {
  const screen = frame.parentElement;
  if (!screen.clientWidth) return;
  const scale = Math.min(1, screen.clientWidth / Number(frame.width));
  frame.style.transform = 'scale(' + scale + ')';
  screen.style.height = Math.ceil(Number(frame.height) * scale) + 'px';
}

for (const [frame, peer] of [[desktop, phone], [phone, desktop]]) {
  frame.addEventListener('load', () => attach(frame, peer));
  new ResizeObserver(() => fit(frame)).observe(frame.parentElement);
}

document.querySelector('#phone-width').addEventListener('change', event => {
  const width = Number(event.target.value);
  phone.width = width;
  phone.height = width * 2;
  panes.style.setProperty('--phone-width', width + 'px');
  document.querySelector('#phone-size').textContent = width + ' × ' + phone.height;
  fit(phone);
});

const deviceButtons = document.querySelectorAll('.devices button');
for (const button of deviceButtons) {
  button.addEventListener('click', () => {
    panes.dataset.show = button.dataset.device;
    for (const item of deviceButtons) item.setAttribute('aria-pressed', String(item === button));
  });
}

function reopen() {
  const route = document.documentElement.dataset.start;
  desktop.src = route;
  phone.src = route;
}

document.querySelector('#reopen').addEventListener('click', reopen);
reopen();
