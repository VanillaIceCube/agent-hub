---
name: preview-ui-states
description: Build a searchable Playwright screenshot gallery of an existing app’s UI states on desktop and phone. Use when asked to show all possible states, compare screens, or review a flow’s loading, empty, success and error states.
---

# Preview UI states

Use the actual local UI with synthetic data. For mirrored interactions in a running app use `$preview-live-ui`. For proposed designs use `$create-ui-mockups`.

## Map the screens

Start with the requested app, checkout and scope. Trace routes, conditional rendering, dialogs and tests. Group distinct screens by user task. Include first use, populated data, validation, pending requests, timeouts, recovery, permissions and confirmations where they change what users see. Include menus, account flows and optional features when covering the whole app. Mark simulated feature flags in the state’s `note`.

Give each state a stable ID and a visible result that distinguishes it from its neighbors. Capture meaningful differences once. Report any gaps instead of claiming every combination of user data and browser settings.

## Capture the current build

Use the project’s normal local build. Keep the plan and output in a separate preview directory outside source control. Use demo identities, synthetic secrets and intercepted responses for both reads and writes. Keep real accounts, hardware, email, paid services and public issue trackers out of the run.

For a static single-page app, use [capture.cjs](scripts/capture.cjs). It resolves Playwright from the frontend, serves the local build from disk in isolated browser contexts, blocks service workers and WebSockets, and intercepts HTTP requests. Each state gets a 1280 × 840 desktop and a 390 × 844 phone viewport. Adapt a local copy for other build systems while keeping the same isolation.

Write a trusted local `plan.cjs` for the app. Reuse existing test fixtures where practical. This example covers an empty inbox and a failed load.

```js
module.exports = {
  app: 'Inbox',
  states: [
    { id: 'empty', group: 'Inbox', title: 'No messages', kind: 'Empty', route: '/inbox' },
    { id: 'retry', group: 'Inbox', title: 'Refresh failed', kind: 'Error', route: '/inbox' },
  ],
  reply(request, state) {
    if (new URL(request.url()).pathname !== '/api/messages/') return;
    if (state.id === 'retry') return { status: 503, json: { detail: 'Inbox unavailable.' } };
    return { json: [] };
  },
  async exercise(page, state) {
    if (state.id === 'retry') return page.getByRole('button', { name: 'Retry' });
    return page.getByText('No messages yet.', { exact: true });
  },
};
```

- Use unique lowercase IDs with digits and hyphens. Keep each group together. Choose `Ready`, `Empty`, `Waiting`, `Review`, `Success` or `Error` for `kind`.
- Set `build` if the frontend uses a directory other than `dist`. Set `channel: 'chrome'` for installed Chrome when needed.
- Use `prepare(page, state)` for setup before navigation, such as seeding a demo session with `page.addInitScript`. In `reply`, return Playwright fulfill options, `null` to hold a request open, or `undefined` to abort it.
- In `exercise`, act through the UI and return a unique Playwright locator for the expected result. Assert control values or disabled states when text alone cannot distinguish two screens. Wait for the actual result, especially for transient messages.

Run these commands with absolute paths in place of the arguments. Use a fresh output directory. Resolve the scripts relative to this skill.

```sh
node scripts/capture.cjs FRONTEND PLAN.cjs NEW_OUTPUT
node scripts/serve.cjs NEW_OUTPUT
```

The runner reports incomplete pairs and exits unsuccessfully if any capture fails. Investigate failed checks, unexpected duplicates and overflow. Correct fixtures or selectors and rerun. Keep genuine UI defects visible. The read-only server prints a loopback URL and accepts an optional port after the output directory.

## Verify and deliver

Open the gallery in Playwright. Decode both images for every listed state. Inspect representative captures, including a pending state, an error and a narrow dialog. Try search, filtering, grid, device selection, zoom, arrow keys and a direct `#state-id` link. Check the phone navigation and restore the requested starting view.

Leave the gallery running and lead with its URL. Give the state count, scope and any missed cases. Explain that the controls browse screenshots with simulated data. Keep the local capture plan for reruns.
