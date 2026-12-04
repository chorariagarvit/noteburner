# Festive season (7 Dec 2026 to 10 Jan 2027)

A Santa hat on the logo, falling snow, and the same hat on the tab icon. All of it lives in this folder.

To remove it after the season, delete:
1. this folder, `frontend/src/festive/`;
2. the two lines for it in `frontend/src/App.jsx` (`import Festive from './festive';` and `<Festive />`);
3. `e2e/festive.spec.js` and `frontend/test/season.test.js`.

To run it again another year, change `FESTIVE_START` and `FESTIVE_END` in `season.js`.
`?festive=on` or `?festive=off` in the address forces it either way, for previews.
