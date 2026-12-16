# Changelog

## 0.2.0-rc.1

- Requires KetJS 1.1.0-rc.5: `@faifoapp/ketjs` and `@faifoapp/ketjs-view` are pinned to `1.1.0-rc.5`. KetJS rc.5 changes no API.
- KetJS 1.1.0-rc.5 serves `/_ket/asset`, `/_ket/view` and `/_ket/chunk` compressed with brotli or gzip and `Vary: Accept-Encoding`. A proxy in front of KetSuite must pass `Accept-Encoding` through and must not compress these responses again.
- The admin browser entries (islands, record dialogs, the shell behavior, grids) are built in one graph with the KetJS client compiler (`@faifoapp/ketjs-view-tools`). Code they share, such as Faifo Design, the icons drawn and Markdown, is written once to `ket-chunk-<hash>.mjs` in the backend module's `client/` assets and served immutable from `/_ket/chunk/`. Every entry and chunk ships with `.br` and `.gz` copies. All 99 entries together measure 1.87 MiB raw and 0.56 MiB brotli, down from 10.4 MiB and 2.86 MiB when each entry was its own bundle. The source maps of those per-entry builds are no longer written.
- Record dialogs declare `load: 'idle'`: the shell and the page's own islands load first, and dialog bundles load after paint or at the first interaction. A dialog whose bundle arrives late still opens the record named in the URL.
- Internal KetSuite packages are pinned to `0.2.0-rc.1`.
- Requires Faifo Design 0.7.1, which uses the same KetJS View `1.1.0-rc.5`, so an install holds one renderer.
- Icons are passed to Faifo Design as data from `faifo-design/icons` (`icon={iconPlus}`), never by name. Faifo Design 0.7 draws a name only once it is registered, and KetSuite registers none, so a bundle carries only the icons it draws. A host that passes names to Faifo Design components must import those icons or register them itself.

## 0.2.0-rc.0

- Requires KetJS 1.1.0-rc.4 and Node.js 24.x (24.24.0 or later) or Node.js 26.15.0 or later.
