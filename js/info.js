// Erklärungen und Quellen zum Aufklappen. Die Seiten zeichnen sich jede Minute neu, offene Texte bleiben deshalb gemerkt.
const open = new Set();
if (typeof document !== 'undefined') document.addEventListener('toggle', (e) => {
  const id = e.target.dataset?.info;
  if (id) open[e.target.open ? 'add' : 'delete'](id);
}, true);

export const info = (id, html, title = 'Erklärungen') => `<details class="info" data-info="${id}"${open.has(id) ? ' open' : ''}><summary>${title}</summary>${html}</details>`;
