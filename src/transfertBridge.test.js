import fs from 'fs';
import path from 'path';

// Passerelle de transfert vers FlashMap Plus (public/transfert.html) : script exécuté tel quel,
// avec une fausse page (adresse, stockage, IndexedDB, fenêtre qui l'a ouverte).
const html = fs.readFileSync(path.join(__dirname, '../public/transfert.html'), 'utf8');
const SCRIPT = html.match(/<script id="transfer-bridge">([\s\S]*?)<\/script>/)[1];

const LESSON = { name: 'Photosynthèse', cards: [{ id: 1, front: 'Équation ?', back: '6 CO2 + 6 H2O' }] };
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

/** IndexedDB de la CE : `entries` (leçons avec leur id), ou null si la base n'existe pas. */
function fakeIndexedDB(entries) {
  return {
    open() {
      const request = {};
      setTimeout(() => {
        if (!entries) {
          request.transaction = { abort() {} };
          request.onupgradeneeded();
          request.onerror();
          return;
        }
        request.result = {
          objectStoreNames: { contains: (name) => name === 'lessons' },
          close() {},
          transaction: () => ({
            objectStore: () => ({
              getAll() {
                const all = {};
                setTimeout(() => { all.result = entries; all.onsuccess(); });
                return all;
              },
            }),
          }),
        };
        request.onsuccess();
      });
      return request;
    },
  };
}

function page(url, { entries = [{ id: 'l1', ...LESSON }], storage = {}, opener = { postMessage: jest.fn() } } = {}) {
  const parsed = new URL(url);
  const location = {
    hostname: parsed.hostname, origin: parsed.origin, pathname: parsed.pathname, hash: parsed.hash, replace: jest.fn(),
  };
  const listeners = [];
  const window = { opener, close: jest.fn(), addEventListener: (type, fn) => listeners.push(fn) };
  const status = { textContent: '', hidden: true };
  const document = { getElementById: () => status };
  const localStorage = { getItem: (key) => (key in storage ? storage[key] : null) };
  // eslint-disable-next-line no-new-func
  new Function('location', 'window', 'document', 'localStorage', 'indexedDB', SCRIPT)(
    location, window, document, localStorage, fakeIndexedDB(entries)
  );
  return {
    location, window, status, opener,
    /** Demande d'une page qui intègre la passerelle dans une iframe. */
    request(origin) {
      const source = { postMessage: jest.fn() };
      listeners.forEach((fn) => fn({ origin, source, data: { type: 'flashmap-ce-transfer:request', requestId: 'r1' } }));
      return source.postMessage;
    },
  };
}

const windowUrl = (base, params) => `${base}/transfert.html#${new URLSearchParams(params)}`;

describe('passerelle de transfert, dans une iframe', () => {
  it('répond aux pages de FlashMap, avec les leçons d\'IndexedDB et les dossiers', async () => {
    const folders = { svt: { name: 'SVT', lessonIds: ['l1'] } };
    const bridge = page('https://flashmap.app/transfert.html', {
      storage: { studyQuestData: JSON.stringify({ version: 2, folders }) },
    });
    const reply = bridge.request('https://eie.flashmap.app');
    await flush();
    expect(reply).toHaveBeenCalledWith({
      type: 'flashmap-ce-transfer:data', requestId: 'r1', data: { lessons: { l1: LESSON }, folders, externalModes: {} },
    }, 'https://eie.flashmap.app');
    expect(bridge.status.hidden).toBe(true);
  });

  it('lit l\'ancien format (tout dans localStorage), et répond null sans leçon', async () => {
    const v1 = page('https://flashmap.app/transfert.html', {
      entries: null, storage: { studyQuestData: JSON.stringify({ lessons: { l1: LESSON } }) },
    }).request('https://eie.flashmap.app');
    const none = page('https://flashmap.app/transfert.html', { entries: null }).request('https://eie.flashmap.app');
    await flush();
    expect(v1.mock.calls[0][0].data.lessons).toEqual({ l1: LESSON });
    expect(none.mock.calls[0][0].data).toBeNull();
  });

  it('ignore les autres sites, et localhost quand elle est en ligne', async () => {
    const bridge = page('https://flashmap.app/transfert.html');
    const replies = ['https://exemple.fr', 'https://flashmap.app.exemple.fr', 'http://eie.flashmap.app', 'http://localhost:3000']
      .map((origin) => bridge.request(origin));
    await flush();
    replies.forEach((reply) => expect(reply).not.toHaveBeenCalled());
  });

  it('en développement, répond à localhost', async () => {
    const reply = page('http://localhost:3002/transfert.html').request('http://localhost:3000');
    await flush();
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'r1' }), 'http://localhost:3000');
  });
});

describe('passerelle de transfert, dans une fenêtre', () => {
  const to = 'https://eie.flashmap.app';

  it('envoie ses leçons à FlashMap Plus, puis passe à l\'adresse suivante', async () => {
    const bridge = page(windowUrl('https://flashmap.app', { id: 'w1', to, next: 'https://www.flashmap.app,http://flashmap.app' }));
    expect(bridge.status).toEqual({ textContent: 'Recherche de vos leçons pour FlashMap Plus…', hidden: false });
    await flush();
    expect(bridge.opener.postMessage).toHaveBeenCalledWith({
      type: 'flashmap-ce-transfer:data', requestId: 'w1', data: expect.objectContaining({ lessons: { l1: LESSON } }), last: false,
    }, to);
    expect(bridge.location.replace).toHaveBeenCalledWith(windowUrl('https://www.flashmap.app', { id: 'w1', to, next: 'http://flashmap.app' }));
    expect(bridge.window.close).not.toHaveBeenCalled();
  });

  it('se ferme après la dernière adresse', async () => {
    const bridge = page(windowUrl('http://www.flashmap.app', { id: 'w1', to, next: '' }), { entries: null });
    await flush();
    expect(bridge.opener.postMessage).toHaveBeenCalledWith({ type: 'flashmap-ce-transfer:data', requestId: 'w1', data: null, last: true }, to);
    expect(bridge.location.replace).not.toHaveBeenCalled();
    expect(bridge.window.close).toHaveBeenCalled();
    expect(bridge.status.textContent).toBe('C\'est fait : vous pouvez fermer cette fenêtre.');
  });

  it('ne passe que par les adresses de la Community Edition, jamais deux fois par la même', async () => {
    const next = 'https://exemple.fr,https://flashmap.app,https://eie.flashmap.app,http://www.flashmap.app';
    const bridge = page(windowUrl('https://flashmap.app', { id: 'w1', to, next }));
    await flush();
    expect(bridge.location.replace).toHaveBeenCalledWith(windowUrl('http://www.flashmap.app', { id: 'w1', to, next: '' }));
  });

  it('n\'envoie rien à un autre site que FlashMap, ni sans fenêtre qui l\'a ouverte', async () => {
    const strangers = ['https://exemple.fr', 'http://eie.flashmap.app', 'http://localhost:3000']
      .map((origin) => page(windowUrl('https://flashmap.app', { id: 'w1', to: origin, next: 'https://www.flashmap.app' })));
    const orphan = page(windowUrl('https://flashmap.app', { id: 'w1', to }), { opener: null });
    await flush();
    for (const bridge of [...strangers, orphan]) {
      expect(bridge.opener?.postMessage ?? jest.fn()).not.toHaveBeenCalled();
      expect(bridge.location.replace).not.toHaveBeenCalled();
      expect(bridge.status.textContent).toBe('Ouvrez cette page depuis FlashMap Plus pour y transférer vos leçons.');
    }
  });
});
