![FlashMap Logo](https://iili.io/K8e4zLF.png)

An open source React application made to simplify learning at school

## Features
FlashMap is a spaced learning application that uses different methods. The application currently includes pre-built game modes such as 

 - Classic Cards, which allows users to review with flashcards that they turn over. Users then indicate whether they found the card difficult to learn or not on a scale of 5 different levels of difficulty, in order to accurately feed the SM-2 learning algorithm.
- The association game mode, where the user must match the correct question to the correct answer in a group of several questions and answers.
- The multiple-choice game mode, where the user must answer a multiple-choice question.
- And finally, a typing challenge game mode,

All lessons are a list of cards with a question on one side and an answer on the other (with or without three other incorrect answers related to the question for the multiple-choice game mode).

Lessons can be written manually by the user or created using an image or PDF of your course and AI 

> the AI currently implemented in FlashMap is Gemini Flash, you must provide your own Gemini API key.

FlashMap uses the SM-2 learning algorithm to determine the user's knowledge of each cards and help them learn more effectively through spaced repetition learning.

**But the best way for you to see the features FlashMap has to offer is [to visit the official website](https://flashmap.app)**

## Installation

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or higher)
- npm

### Steps

1. **Clone the repository**
```bash
git clone https://github.com/Glyph-Games/FlashMap.git
cd FlashMap
```

3.  **Install dependencies**
    
```bash
npm install
```
    
4.  **Start the development server**
    
```bash
npm start
```
    
 The app will be available at  `http://localhost:3000`
    
5. **Build for production**
    
```bash
npm run build
```
>On first launch, if no API key is configured, a modal will automatically appear prompting you to enter it.

### Gemini API key (Magic Lessons)

- **Local / personal build**: enter your key in the app when prompted (it is stored in your browser), or set `REACT_APP_GEMINI_API_KEY` in a `.env` file at the project root before `npm start` / `npm run build`.
- **Public deployment**: never set `REACT_APP_GEMINI_API_KEY` for a build served to other people: it is embedded in the JavaScript bundle and anyone can read it. Instead, put the key in the backend (`GEMINI_API_KEY` in `backend/.env`) and build the frontend with `REACT_APP_MAGIC_PROXY=true`. Users without their own key will then generate Magic Lessons through the backend, and the key never reaches their browser.

### Transfer to FlashMap Plus

`public/transfert.html` lets FlashMap Plus, served from a subdomain of `flashmap.app`, read the lessons this browser keeps for the Community Edition, at the subscriber's request. The page only reads (it never creates the IndexedDB database), and only sends lessons to pages served from `https://*.flashmap.app` (or `localhost`, when the page itself is served from `localhost`, for development). Tests: `src/transfertBridge.test.js`.

- **Invisible iframe** (Chrome, Edge, Firefox): FlashMap Plus asks, the page answers. The app and the Community Edition are on the same site, so these browsers give the iframe the Community Edition's own storage.
- **Window** opened by FlashMap Plus, after a click: Safari, and every browser on iPhone and iPad, give an iframe a storage partitioned by the address of the page around it, so an empty one; a window reads the real one. The window goes through each address of the Community Edition in turn (`https://flashmap.app`, `https://www.flashmap.app`, then both in `http`), sends what it finds to FlashMap Plus, and closes. The server answers on all four without redirecting, and the browser keeps lessons apart for each address: do not add a redirect or HSTS without a way to bring those lessons along, or they would no longer show up in the Community Edition.

When deploying, allow this page, and only this one, to be framed by those subdomains. With Nginx:

```nginx
location = /transfert.html {
    add_header Content-Security-Policy "frame-ancestors https://*.flashmap.app" always;
}
```

An `add_header` in this location replaces the ones inherited from the `server` block, including any `X-Frame-Options`, which would otherwise block the iframe.

### Redirect to FlashMap EIE

FlashMap EIE (school accounts and FlashMap Plus subscribers) runs on `eie.flashmap.app`. Each time a signed-in account opens EIE, it sets a `flashmap_eie=1` cookie on `.flashmap.app` for 12 months, with no personal data; EIE clears it on sign-out. A small script at the top of `public/index.html` reads it before anything else loads, and sends the visitor straight to EIE with `from=ce` and a random id of the browser tab (`tab`, kept in `sessionStorage`):

- a share link (`/?share=CODE`, including the links of the FlashMap MCP server) opens the lesson in EIE;
- when the visitor has no session there (expired after 30 days), EIE shows its sign-in page and turns the cookie into `out.<tab>`, without extending it: back here in that same tab, the Community Edition stays open and clears the cookie; a new tab is sent to the sign-in page again;
- EIE shows a toast « Redirigé depuis FlashMap Community Edition » to a signed-out visitor, and to a signed-in one sent twice within 10 minutes, with a button back to the Community Edition (`/?from=eie`), which then stays open in that tab;
- only the app itself redirects (`/`), never `/docs`, `/about` or `/transfert.html`, and the app does not start while the page leaves (it would otherwise use up a one-time share code).

`REACT_APP_EIE_URL` sets the EIE address; by default `https://eie.flashmap.app` in a production build and `http://localhost:3000` in development (run the CE on another port, for example `PORT=3002 npm start`: cookies ignore ports, so the EIE cookie on `localhost` reaches it).

### First visit: the showcase page

A visitor who has never used FlashMap lands on the showcase page (`/about`) rather than straight in the app. A second script at the top of `public/index.html`, right after the EIE one, decides before the app loads:

- the app opens when the browser already holds lessons other than the example lesson (`studyQuestData` in `localStorage`), in every tab;
- otherwise, the visitor is sent to `/about/` once per browser tab (`flashmap_about_seen` in `sessionStorage`): coming back to `flashmap.app` in that tab, with the Back button or by typing the address, opens the app;
- the app also opens when the visitor arrives from another page of the site (the « Ouvrir l'app » buttons of the showcase page open a new tab), for a share link (`/?share=CODE`), in the installed app (`display-mode: standalone`), and in a tab that went through FlashMap EIE; the EIE redirect always comes first;
- only the app itself redirects (`/`), and the app does not start while the page leaves.

`REACT_APP_ABOUT_URL` sets the showcase address; by default `/about/` in a production build, and no redirect at all in development.

## Language

Currently FlashMap is developed and available only in French, but your contribution to translate FlashMap into another language will be greatly appreciated.

## Contributing

All contributions are very welcome! Please create a branch for your feature or fix (`feature/your-feature-name` or `fix/your-fix-name`), then open a Pull Request describing what you changed and why.

## Backend

FlashMap also contains a backend for lesson sharing and statistics. More information can be found in the [backend readme.](backend/README.md)

## Create externals game modes using the FlashMap SDK

You can create your own custom game modes in JS using the FlashMap SDK [available here](docs/SDK.md) (sorry but only in French for now). Host your JS file on an accessible server (GitHub Pages, Netlify, Vercel, etc.), then you or any other user can use it by pasting the game mode URL into FlashMap, open a lesson > Manage Mode > “+ Install a new mode.”

 **But your game mode can also be available in the game mode store, visible to everyone and also present on the https://flashmap.app website.** To submit your game mode, create a branch `gamemode/your-gamemode-name`then open a Pull Request describing your game mode, filling in the with

---

*Made with love by tomyfak in Montpellier, France.*


