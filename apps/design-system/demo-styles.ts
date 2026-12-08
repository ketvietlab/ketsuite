export const demoStyles = `
body { margin: 0; }
[data-demo-app] { min-height: 100dvh; background: var(--faifo-page-bg); }
.demo-muted { font-size: var(--faifo-text-sm); color: var(--faifo-text-muted); }
.demo-navigation-footer { display: grid; gap: var(--faifo-space-4); }
.demo-navigation-footer [data-ui="inline"] { flex-wrap: nowrap; }
.demo-navigation-footer strong { display: block; color: var(--faifo-text-main); font-size: var(--faifo-text-sm); }
.demo-surface-fill, .demo-surface-fill > [data-ui="surface"] { height: 100%; }
[data-demo-board][data-filtered="true"] > [data-ui="grid"] { grid-template-columns: minmax(0, 1fr); }
:is(#today, #workflow, #recent, #priority, #updates) { scroll-margin-top: var(--faifo-space-4); }
.demo-overview-grid { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: var(--faifo-layout-gap); align-items: stretch; }
.demo-bars { display: grid; gap: var(--faifo-space-4); }
.demo-bar-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--faifo-space-1) var(--faifo-space-2); font-size: var(--faifo-text-sm); }
.demo-bar-track { grid-column: 1 / -1; height: 6px; background: var(--faifo-panel-border); }
.demo-bar-track > div { height: 100%; background: var(--faifo-color-info); }
.demo-bar-track [data-tone="draft"] { background: var(--faifo-color-warning); }
.demo-bar-track [data-tone="shipping"] { background: var(--faifo-text-muted); }
.demo-bar-track [data-tone="done"] { background: var(--faifo-color-positive); }
.demo-timeline { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--faifo-space-5); }
.demo-timeline li { display: flex; align-items: flex-start; gap: var(--faifo-space-3); font-size: var(--faifo-text-sm); }
.demo-timeline p { margin: var(--faifo-space-1) 0 0; color: var(--faifo-text-secondary); overflow-wrap: anywhere; }
[data-demo-app] #bulk-form { display: none; }
@media (max-width: 64rem) { .demo-overview-grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 48rem) {
  [data-demo-app] :is([data-ui="dashboard-page-actions"], [data-ui="list-page-actions"], [data-ui="record-page-actions"]) > [data-ui="action-group"] {
    display: grid;
    width: 100%;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  [data-demo-app] :is([data-ui="dashboard-page-actions"], [data-ui="list-page-actions"], [data-ui="record-page-actions"]) [data-ui="action"] {
    width: 100%;
  }
}
`
