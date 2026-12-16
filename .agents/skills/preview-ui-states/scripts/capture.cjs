// Capture a local SPA build with a fresh context for each screen and viewport.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const [frontend, planFile, destination] = process.argv.slice(2);
if (!destination) throw Error('Usage: node capture.cjs FRONTEND PLAN.cjs NEW_OUTPUT');
const requireFromApp = createRequire(path.resolve(frontend, 'package.json'));
const { chromium } = requireFromApp('playwright');
const plan = require(path.resolve(planFile));
const build = path.resolve(frontend, plan.build || 'dist');
const output = path.resolve(destination);
const origin = 'https://gallery.localhost';
const index = path.join(build, 'index.html');
const viewports = {
  desktop: { width: 1280, height: 840 },
  phone: { width: 390, height: 844 },
};
const kinds = ['Ready', 'Empty', 'Review', 'Waiting', 'Success', 'Error'];

function validate() {
  if (!plan.app || !plan.states?.length || typeof plan.exercise !== 'function')
    throw Error('Supply app, states and exercise in the capture plan.');
  const seen = new Set();
  for (const s of plan.states) {
    if (
      !s.group ||
      !s.title ||
      !kinds.includes(s.kind) ||
      !/^[a-z0-9-]+$/.test(s.id || '') ||
      seen.has(s.id)
    )
      throw Error('Invalid metadata or duplicate state ID: ' + s.id);
    seen.add(s.id);
  }
  fs.accessSync(index);
  // A fresh directory prevents a previous build from filling gaps in this run.
  fs.mkdirSync(output);
  fs.mkdirSync(path.join(output, 'shots'));
}

async function intercept(route, state) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin === origin && request.method() === 'GET') {
    if (request.isNavigationRequest()) return route.fulfill({ path: index });
    if (
      ['stylesheet', 'script', 'image', 'font', 'manifest', 'media'].includes(
        request.resourceType(),
      )
    ) {
      const file = path.join(build, url.pathname);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file });
    }
  }
  // An explicit null holds a response open for a loading view. Never forward a request.
  const result = await plan.reply?.(request, state);
  if (result === null) return;
  if (result === undefined) return route.abort();
  return route.fulfill(result);
}

async function capture(browser, state, device) {
  const context = await browser.newContext({
    viewport: viewports[device],
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  });
  try {
    await context.route('**/*', (route) => intercept(route, state));
    await context.routeWebSocket('**/*', (socket) => socket.close());
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    await plan.prepare?.(page, state);
    await page.goto(new URL(state.route || '/', origin).href, { waitUntil: 'domcontentloaded' });
    // Require evidence for the specific state, including failures and busy states.
    const target = await plan.exercise(page, state);
    await target.waitFor({ state: 'visible' });
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready);
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
      console.warn('Horizontal overflow:', state.id, device);
    await page.screenshot({
      path: path.join(output, 'shots', state.id + '-' + device + '.png'),
      fullPage: true,
      animations: 'disabled',
    });
  } finally {
    await context.close();
  }
}

async function main() {
  validate();
  const browser = await chromium.launch(plan.channel ? { channel: plan.channel } : {});
  const pending = [...plan.states];
  const failed = new Set();
  async function worker() {
    while (pending.length) {
      const state = pending.shift();
      for (const device of Object.keys(viewports)) {
        try {
          await capture(browser, state, device);
        } catch (error) {
          failed.add(state.id);
          console.error(state.id, device, error.message);
        }
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: 4 }, worker));
  } finally {
    await browser.close();
  }
  const states = plan.states
    .filter((s) => !failed.has(s.id))
    .map(({ id, title, group, kind, note }) => ({ id, title, group, kind, note }));
  if (!states.length) throw Error('No complete desktop and phone pairs.');
  const gallery = { app: plan.app, states, viewports, buildTime: fs.statSync(index).mtime };
  for (const file of ['index.html', 'gallery.js']) {
    fs.copyFileSync(path.join(__dirname, '../assets', file), path.join(output, file));
  }
  fs.writeFileSync(
    path.join(output, 'states.js'),
    'const gallery = ' + JSON.stringify(gallery) + ';\n',
  );
  console.log(states.length, 'of', plan.states.length, 'states captured in', output);
  if (failed.size) {
    console.error('Omitted incomplete states:', [...failed].join(', '));
    process.exitCode = 1;
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
