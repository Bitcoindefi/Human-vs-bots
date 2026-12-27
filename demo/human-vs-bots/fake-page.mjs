// A page with nothing on it, for node: enough of a DOM for game.js and the
// modules around it to load, play, save and take a match up again. Nothing is
// drawn and nothing is measured; what is played is the real thing.

const nothing = () => {};

// Something that can be called, read and written without end (a canvas context).
function anything() {
  return new Proxy(function () {}, {
    get: (_, name) => (name === Symbol.toPrimitive ? () => 0 : name === 'then' ? undefined : name === 'length' ? 0 : anything()),
    apply: anything,
    set: () => true,
  });
}

class FakeNode {
  constructor(tag = 'div', id = '') {
    const classes = new Set();
    Object.assign(this, {
      tagName: tag.toUpperCase(), nodeType: 1, id, value: '', title: '', textContent: '', innerHTML: '', className: '', hidden: false, disabled: false, isConnected: true,
      dataset: {}, childNodes: [], parentNode: null, listeners: {}, attributes: {},
      clientWidth: 1366, clientHeight: 820, offsetWidth: 100, offsetHeight: 40, width: 1366, height: 820,
      style: new Proxy({}, { get: (own, name) => (/Property$/.test(String(name)) ? nothing : own[name] ?? '') }),
      classList: {
        add: (...names) => names.forEach(name => classes.add(name)),
        remove: (...names) => names.forEach(name => classes.delete(name)),
        contains: name => classes.has(name),
        toggle(name, on = !classes.has(name)) {
          if (on) classes.add(name);
          else classes.delete(name);
          return on;
        },
      },
    });
  }

  get children() { return this.childNodes; }
  get parentElement() { return this.parentNode || this.part('parent'); }
  // A part that is asked for and was never made: it is there, and empty.
  part(name) { return ((this.parts ||= {})[name] ||= new FakeNode(name)); }
  get content() { return this.part('content'); }
  get firstChild() { return this.childNodes[0] || this.part('first'); }
  get firstElementChild() { return this.firstChild; }
  get lastChild() { return this.childNodes.at(-1) || null; }
  get lastElementChild() { return this.lastChild; }
  querySelector(name) { return this.part(name); }
  querySelectorAll() { return []; }
  closest(name) { return name === 'figure' ? this.part(name) : null; }
  matches() { return false; }
  contains() { return false; }
  checkVisibility() { return true; }

  append(...nodes) {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new FakeNode('text') : node;
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }
  appendChild(node) { this.append(node); return node; }
  insertBefore(node) { this.append(node); return node; }
  prepend(...nodes) { this.append(...nodes); }
  replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
  removeChild(node) { this.childNodes = this.childNodes.filter(child => child !== node); }
  remove() { this.parentNode?.removeChild(this); }
  insertAdjacentHTML() {}
  after() {}
  before() {}
  cloneNode() { return new FakeNode(this.tagName); }

  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  removeAttribute(name) { delete this.attributes[name]; }
  hasAttribute(name) { return name in this.attributes; }
  toggleAttribute(name, on = !this.hasAttribute(name)) {
    if (on) this.setAttribute(name, '');
    else this.removeAttribute(name);
    return on;
  }
  // Whoever captures hears it first.
  addEventListener(type, listener, options) { (this.listeners[type] ||= [])[options?.capture ? 'unshift' : 'push'](listener); }
  removeEventListener() {}
  hasPointerCapture() { return false; }
  releasePointerCapture() {}
  dispatchEvent(event) {
    let heard = false;
    const stopImmediatePropagation = () => { heard = true; };
    for (const listener of this.listeners[event.type] || []) {
      if (!heard) listener({ target: this, currentTarget: this, preventDefault: nothing, stopPropagation: nothing, stopImmediatePropagation, detail: 1, ...event });
    }
    return true;
  }
  click() { this.dispatchEvent({ type: 'click' }); }
  focus() {}
  blur() {}
  scrollIntoView() {}
  setPointerCapture() {}
  animate() { return anything(); }
  getContext() { return anything(); }
  getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight }; }
}

// What the lists of the cover say when the page opens (index.html).
const VALUES = { modeSelect: 'human-vs-llm', aiSelect: 'balanced', llmHumanSelect: 'balanced', difficultySelect: 'normal', aiProviderSelect: 'heuristic', mapSizeSelect: 'small' };

/**
 * Puts the page in place of the browser. search: the address after the '?'.
 * kept: what localStorage has, an object that is written as the page goes.
 * values: { id: value } of the controls. Returns { kept, node(id) }.
 */
export function fakePage({ search = '', kept = {}, values = {} } = {}) {
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, new FakeNode('div', id));
    return nodes.get(id);
  };
  for (const [id, value] of Object.entries({ ...VALUES, ...values })) node(id).value = value;
  const doc = Object.assign(new FakeNode('document'), {
    body: new FakeNode('body'),
    head: new FakeNode('head'),
    documentElement: new FakeNode('html'),
    activeElement: null,
    fonts: { ready: Promise.resolve(), load: async () => [], check: () => true, addEventListener: nothing },
    getElementById: node,
    createElement: tag => new FakeNode(tag),
    createElementNS: (_, tag) => new FakeNode(tag),
    createDocumentFragment: () => new FakeNode('fragment'),
  });
  // The news of the page stay up for seconds: no test has to wait for them.
  const wait = globalThis.setTimeout;
  const patient = (run, ms, ...rest) => {
    const timer = wait(run, ms, ...rest);
    if (ms > 1000) timer.unref();
    return timer;
  };
  class Watcher { observe() {} unobserve() {} disconnect() {} }
  const globals = {
    setTimeout: patient,
    window: globalThis,
    parent: globalThis,
    document: doc,
    Element: FakeNode,
    HTMLElement: FakeNode,
    Image: class extends FakeNode { set src(_) { setTimeout(() => this.onload?.(), 0); } },
    Option: class extends FakeNode { constructor(label, value) { super('option'); Object.assign(this, { textContent: label, value }); } },
    Event: class { constructor(type, init) { Object.assign(this, init, { type }); } },
    location: new URL(`http://localhost/demo/human-vs-bots/${search ? `?${search}` : ''}`),
    // A page driven by a test: no motion and no waiting (motion.js).
    navigator: { webdriver: true, languages: ['en'], userAgent: 'node', maxTouchPoints: 0 },
    localStorage: { getItem: name => kept[name] ?? null, setItem: (name, value) => { kept[name] = String(value); }, removeItem: name => { delete kept[name]; } },
    matchMedia: () => ({ matches: false, addEventListener: nothing }),
    getComputedStyle: () => new Proxy({}, { get: (_, name) => (name === 'getPropertyValue' ? () => '' : '') }),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: nothing,
    addEventListener: nothing,
    removeEventListener: nothing,
    ResizeObserver: Watcher,
    MutationObserver: Watcher,
    IntersectionObserver: Watcher,
    Path2D: class {},
    CSS: { escape: text => text },
    devicePixelRatio: 1,
    innerWidth: 1366,
    innerHeight: 820,
  };
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return { kept, node };
}
