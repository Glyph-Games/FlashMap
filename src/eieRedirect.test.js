import fs from 'fs';
import path from 'path';

// Script de redirection vers FlashMap EIE, en tête de public/index.html : exécuté tel quel, avec
// un faux navigateur. Les onglets partagent les cookies, chacun a son stockage de session.
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const SCRIPT = html.match(/<script id="eie-redirect">([\s\S]*?)<\/script>/)[1];

function fakeStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

/** Cookies du navigateur : `document.cookie` en lecture (« a=1; b=2 ») et en écriture (Max-Age=0 efface). */
function cookieJar(initial = '') {
  const jar = new Map();
  for (const pair of initial.split(';').map(s => s.trim()).filter(Boolean)) {
    const i = pair.indexOf('=');
    jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
  return {
    get cookie() {
      return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
    },
    set cookie(header) {
      const [pair, ...attributes] = header.split(';').map(s => s.trim());
      const i = pair.indexOf('=');
      if (attributes.includes('Max-Age=0')) jar.delete(pair.slice(0, i));
      else jar.set(pair.slice(0, i), pair.slice(i + 1));
    },
    value: (name) => jar.get(name),
    set: (name, value) => jar.set(name, value),
  };
}

function browser({ cookie = 'flashmap_eie=1', eieUrl, nodeEnv = 'production' } = {}) {
  const document = cookieJar(cookie);
  const code = SCRIPT
    .replace('%REACT_APP_EIE_URL%', eieUrl ?? '%REACT_APP_EIE_URL%')
    .replace('%NODE_ENV%', nodeEnv);
  // eslint-disable-next-line no-new-func
  const run = new Function('location', 'document', 'sessionStorage', 'history', 'window', code);

  /** Un onglet : son stockage de session reste d'un chargement à l'autre. */
  const tab = () => {
    const session = fakeStorage();
    return {
      /** Charge une adresse de la CE ; renvoie l'adresse de redirection (ou null) et l'état de la page. */
      open(url) {
        const parsed = new URL(url, 'https://flashmap.app');
        const location = {
          hostname: parsed.hostname, pathname: parsed.pathname, search: parsed.search, hash: parsed.hash, replace: jest.fn(),
        };
        const history = { replaceState: jest.fn() };
        const window = {};
        run(location, document, session, history, window);
        const redirect = location.replace.mock.calls[0]?.[0] ?? null;
        return {
          redirect: redirect && redirect.replace(/&tab=[a-z0-9]+$/, ''),
          tab: redirect && new URL(redirect).searchParams.get('tab'),
          replacedUrl: history.replaceState.mock.calls[0]?.[2] ?? null,
          appStopped: window.flashmapRedirectingToEie === true,
        };
      },
    };
  };
  return { tab, document };
}

const open = (url, options) => browser(options).tab().open(url);

describe('redirection vers FlashMap EIE', () => {
  it('laisse la CE ouverte sans le témoin d\'EIE', () => {
    for (const cookie of ['', 'autre=1', 'flashmap_eie=', 'flashmap_eie=0', 'flashmap_eie=10', 'flashmap_eie=out.']) {
      expect(open('/', { cookie })).toEqual({ redirect: null, tab: null, replacedUrl: null, appStopped: false });
    }
  });

  it('redirige vers EIE en le disant (from=ce), avec l\'identifiant de l\'onglet, sans démarrer la CE', () => {
    const page = open('/');
    expect(page).toMatchObject({ redirect: 'https://eie.flashmap.app/?from=ce', replacedUrl: null, appStopped: true });
    expect(page.tab).toMatch(/^[a-z0-9]+$/);
    expect(open('/index.html', { cookie: 'a=1; flashmap_eie=1; b=2' }).redirect).toBe('https://eie.flashmap.app/?from=ce');
  });

  it('garde le même identifiant pour un onglet, un autre pour chaque onglet', () => {
    const b = browser();
    const first = b.tab();
    expect(first.open('/').tab).toBe(first.open('/').tab);
    expect(b.tab().open('/').tab).not.toBe(first.open('/').tab);
  });

  it('ouvre les liens de partage (et ceux du MCP) dans EIE', () => {
    expect(open('/?share=A3K9M').redirect).toBe('https://eie.flashmap.app/?share=A3K9M&from=ce');
  });

  it('déconnecté : de retour dans l\'onglet passé par la connexion, reste sur la CE et efface le témoin', () => {
    const b = browser();
    const tab = b.tab();
    const sent = tab.open('/');
    expect(sent.redirect).toBe('https://eie.flashmap.app/?from=ce');
    // EIE, sans session : page de connexion, et témoin « déconnecté, vu dans cet onglet ».
    b.document.set('flashmap_eie', `out.${sent.tab}`);

    // Onglet fermé, flashmap.app rouvert plus tard dans un nouvel onglet : de nouveau EIE.
    const other = b.tab();
    const again = other.open('/');
    expect(again.redirect).toBe('https://eie.flashmap.app/?from=ce');
    b.document.set('flashmap_eie', `out.${again.tab}`);

    // Retour dans cet onglet : la CE reste, le témoin disparaît, plus aucune redirection.
    expect(other.open('/').redirect).toBeNull();
    expect(b.document.value('flashmap_eie')).toBeUndefined();
    expect(tab.open('/').redirect).toBeNull();
    expect(b.tab().open('/').redirect).toBeNull();
  });

  it('déconnecté : le bouton du toast (from=eie) efface aussi le témoin', () => {
    const b = browser();
    const tab = b.tab();
    b.document.set('flashmap_eie', `out.${tab.open('/').tab}`);
    expect(tab.open('/?from=eie')).toMatchObject({ redirect: null, replacedUrl: '/' });
    expect(b.document.value('flashmap_eie')).toBeUndefined();
  });

  it('connecté : reste sur la CE dans l\'onglet où l\'utilisateur est revenu depuis EIE, pas ailleurs', () => {
    const b = browser();
    const tab = b.tab();
    expect(tab.open('/?share=M4X7Q&from=eie')).toMatchObject({ redirect: null, replacedUrl: '/?share=M4X7Q', appStopped: false });
    expect(tab.open('/?from=eie').replacedUrl).toBe('/');
    expect(tab.open('/').redirect).toBeNull();
    expect(tab.open('/?share=A3K9M').redirect).toBeNull();
    expect(b.document.value('flashmap_eie')).toBe('1');
    expect(b.tab().open('/').redirect).toBe('https://eie.flashmap.app/?from=ce');
  });

  it('ne redirige que l\'app, jamais la documentation ni les autres pages', () => {
    const tab = browser().tab();
    for (const url of ['/docs/', '/about/plus.html', '/transfert.html', '/subscription/']) {
      expect(tab.open(url).redirect).toBeNull();
    }
  });

  it('suit REACT_APP_EIE_URL, et localhost:3000 en développement', () => {
    expect(open('/?share=A3K9M', { eieUrl: 'https://eie.example.org/' }).redirect)
      .toBe('https://eie.example.org/?share=A3K9M&from=ce');
    expect(open('/', { nodeEnv: 'development' }).redirect).toBe('http://localhost:3000/?from=ce');
  });
});
