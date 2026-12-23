import './styles/base.css';
import './styles/layout.css';
import './styles/controls.css';
import './styles/tools.css';
import { App } from './app/App';
import { readShareLink, type SharedProject } from './app/ShareLink';
import { escapeHtml } from './utils/html';

const root = document.querySelector<HTMLElement>('#app');
if (root === null) {
  throw new Error('Application root was not found.');
}

async function start(host: HTMLElement): Promise<void> {
  let shared: SharedProject | null = null;
  let damaged = false;
  try {
    shared = await readShareLink(window.location.hash);
  } catch (error) {
    console.error('The shared link could not be read.', error);
    damaged = true;
  }
  if (shared !== null || damaged) {
    // A reload should continue this person's edits, not reopen the link.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  const app = new App(host, shared);
  if (damaged) {
    app.report('This link is incomplete or damaged. Your last project is open instead.');
  }
  await app.ready;
  if (import.meta.env.DEV) {
    Object.assign(window, { stoneLab: app });
  }
}

try {
  await start(root);
} catch (error) {
  console.error(error);
  const reason = error instanceof Error ? error.message : String(error);
  root.innerHTML = `
    <div class="fatal">
      <h1>The Lab could not start</h1>
      <p>It needs a browser with WebGL 2. Turn on hardware acceleration, or try another browser.</p>
      <p><small>${escapeHtml(reason)}</small></p>
      <button class="button is-primary" type="button">Try again</button>
    </div>`;
  root.querySelector('button')?.addEventListener('click', () => window.location.reload());
}

const splash = document.getElementById('boot-splash');
if (splash !== null) {
  splash.setAttribute('data-state', 'done');
  const reduced =
    window.matchMedia !== undefined &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.setTimeout(
    () => {
      splash.remove();
    },
    reduced ? 0 : 280
  );
}
