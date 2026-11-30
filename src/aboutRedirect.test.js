import fs from 'fs';
import path from 'path';

// Scripts en tête de public/index.html, exécutés tels quels et dans l'ordre (EIE, puis vitrine),
// avec un faux navigateur. Les onglets partagent les cookies et le stockage local ; chacun a son
// stockage de session.
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const script = (id) => html.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`))[1];
const SCRIPTS = [script('eie-redirect'), script('about-redirect')];

function fakeStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

const EXAMPLE_ONLY = { version: 2, lessonsMeta: { default: { name: 'Leçon Exemple' } } };
const WITH_LESSONS = { version: 2, lessonsMeta: { default: { name: 'Leçon Exemple' }, l1: { name: 'Fractions' } } };

function browser({ saved = null, cookie = '', aboutUrl, nodeEnv = 'production', standalone = false } = {}) {
  const local = fakeStorage();
  if (saved !== null) local.setItem('studyQuestData', typeof saved === 'string' ? saved : JSON.stringify(saved));
  const document = { cookie, referrer: '' };
  const runs = SCRIPTS.map((code) => new Function( // eslint-disable-line no-new-func
    'location', 'document', 'sessionStorage', 'localStorage', 'history', 'window', 'navigator',
    code
      .split('%REACT_APP_ABOUT_URL%').join(aboutUrl ?? '%REACT_APP_ABOUT_URL%')
      .split('%NODE_ENV%').join(nodeEnv),
  ));

  /** Un onglet : son stockage de session reste d'un chargement à l'autre. */
  const tab = () => {
    const session = fakeStorage();
    return {
      /** Charge une adresse de la CE ; renvoie l'adresse de redirection (ou null). */
      open(url, { referrer = '' } = {}) {
        const parsed = new URL(url, 'https://flashmap.app');
        const location = {
          hostname: parsed.hostname, pathname: parsed.pathname, search: parsed.search, hash: parsed.hash, replace: jest.fn(),
        };
        const window = { matchMedia: (query) => ({ matches: standalone && query === '(display-mode: standalone)' }) };
        document.referrer = referrer;
        runs.forEach((run) => run(location, document, session, local, { replaceState: jest.fn() }, window, {}));
        const redirect = location.replace.mock.calls[0]?.[0] ?? null;
        return {
          redirect,
          appStopped: window.flashmapRedirectingToAbout === true || window.flashmapRedirectingToEie === true,
          tab: redirect && redirect.startsWith('http') ? new URL(redirect).searchParams.get('tab') : null,
        };
      },
    };
  };
  return { tab, document, local };
}

describe('premier passage : la vitrine avant l\'app', () => {
  it('envoie un nouveau visiteur sur /about sans démarrer l\'app ; de retour dans cet onglet, l\'app s\'ouvre', () => {
    const b = browser();
    const tab = b.tab();
    expect(tab.open('/')).toMatchObject({ redirect: '/about/', appStopped: true });
    expect(tab.open('/')).toMatchObject({ redirect: null, appStopped: false });
    expect(tab.open('/index.html').redirect).toBeNull();
    // nouvel onglet, toujours sans leçon : de nouveau la vitrine
    expect(b.tab().open('/index.html').redirect).toBe('/about/');
  });

  it('des leçons autres que la leçon d\'exemple : l\'app dans tous les onglets', () => {
    expect(browser({ saved: WITH_LESSONS }).tab().open('/').redirect).toBeNull();
    // ancien format (leçons entières) et repli de sauvegarde
    expect(browser({ saved: { lessons: { l1: { name: 'Fractions', cards: [] } } } }).tab().open('/').redirect).toBeNull();
    // la leçon d'exemple seule, ou plus aucune leçon : nouveau visiteur
    expect(browser({ saved: EXAMPLE_ONLY }).tab().open('/').redirect).toBe('/about/');
    expect(browser({ saved: { version: 2, lessonsMeta: {} } }).tab().open('/').redirect).toBe('/about/');
  });

  it('arrivée depuis une page du site (« Ouvrir l\'app » de la vitrine, en nouvel onglet) : l\'app, et elle y reste', () => {
    const tab = browser().tab();
    expect(tab.open('/', { referrer: 'https://flashmap.app/about/community' }).redirect).toBeNull();
    expect(tab.open('/').redirect).toBeNull(); // rechargement, adresse tapée
    expect(browser().tab().open('/', { referrer: 'https://www.flashmap.app/docs/' }).redirect).toBeNull();
    // depuis un autre site : nouveau visiteur
    expect(browser().tab().open('/', { referrer: 'https://www.google.com/' }).redirect).toBe('/about/');
    expect(browser().tab().open('/', { referrer: 'https://eie.flashmap.app/' }).redirect).toBe('/about/');
  });

  it('ouvre toujours les liens de partage, et l\'application installée', () => {
    expect(browser().tab().open('/?share=A3K9M').redirect).toBeNull();
    expect(browser({ standalone: true }).tab().open('/').redirect).toBeNull();
  });

  it('ne touche qu\'à l\'app, jamais à la vitrine, la doc ni la passerelle de transfert', () => {
    const tab = browser().tab();
    for (const url of ['/about/', '/docs/', '/transfert.html', '/subscription/']) {
      expect(tab.open(url).redirect).toBeNull();
    }
  });

  it('comptes FlashMap EIE : la redirection vers EIE passe d\'abord ; revenus d\'EIE, l\'app s\'ouvre', () => {
    const b = browser({ cookie: 'flashmap_eie=1' });
    const tab = b.tab();
    const sent = tab.open('/');
    expect(sent.redirect).toMatch(/^https:\/\/eie\.flashmap\.app\/\?from=ce&tab=/);
    // retour demandé depuis EIE (bouton du toast)
    expect(b.tab().open('/?from=eie').redirect).toBeNull();
    // déconnecté d'EIE, de retour dans l'onglet passé par la page de connexion
    b.document.cookie = `flashmap_eie=out.${sent.tab}`;
    expect(tab.open('/').redirect).toBeNull();
  });

  it('stockage illisible : l\'app s\'ouvre', () => {
    expect(browser({ saved: '{pas du json' }).tab().open('/').redirect).toBeNull();
  });

  it('pas de vitrine en développement, sauf REACT_APP_ABOUT_URL', () => {
    expect(browser({ nodeEnv: 'development' }).tab().open('/').redirect).toBeNull();
    expect(browser({ nodeEnv: 'development', aboutUrl: 'http://localhost:8080/' }).tab().open('/').redirect)
      .toBe('http://localhost:8080/');
  });
});
