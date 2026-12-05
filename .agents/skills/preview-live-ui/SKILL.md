---
name: preview-live-ui
description: Show a running app on desktop and phone side by side, with interactions mirrored in both directions.
---

# Preview Live UI

Open both panes on the requested route, record, and UI state. Reuse a comparison page from the checkout if one exists. Otherwise copy [preview.html](assets/preview.html) and [mirror.js](assets/mirror.js) beside each other, serve them from the local demo app’s origin, and set the HTML element’s `data-start` to the route. Use demo data in both panes.

The starter sizes each iframe independently and mirrors common controls by label or identifier. For repeated controls, use a matching `data-preview-key` tied to the same record in both panes. Adapt the action under review when desktop and phone reach it differently, such as a menu on mobile. Preserve focus in the pane the user is operating.

With independent fixtures, each pane can replay an edit. With a shared backend, wire mutations so one user action writes once and both panes reflect the result. The starter’s **Reopen view** reloads the route. Restore demo data separately when a reset is needed.

Use Playwright to try an action in each direction and verify the result in the opposite pane. Check the narrow phone layout and any save or dialog involved in the demo. Open the working URL for the user, return both panes to the requested starting state, and leave the local preview running.
