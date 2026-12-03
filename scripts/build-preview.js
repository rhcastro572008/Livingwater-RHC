// Builds dist/preview.html: a single-page test copy that runs the real server code in the
// browser (sql.js) with sample data saved in localStorage. Usage: node scripts/build-preview.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const safe = s => s.replace(/<\/script/gi, '<\\/script');

const SQLJS = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.2/sql-asm.js';
const modules = ['schema', 'db', 'server'].map(name =>
  `__LW_MODULES[${JSON.stringify(name)}] = function (module, exports, require) { var __dirname = '/app/src', process = window.process;\n${read(`src/${name}.js`)}\n};`).join('\n');

const html = read('public/index.html');
const body = html.split('<body>')[1].split('<script')[0];
const banner = `<div class="preview-note">Test copy. Data is saved only in this browser. <button class="btn sm" id="resetPreview" type="button">Reset sample data</button></div>`;
const bodyWithNote = body
  .replace('<p id="loginError" class="error"></p>', '<p id="loginError" class="error"></p><p class="muted">Test copy: sign in as <b>admin</b> / <b>livingwater</b>. Sample customers and orders are loaded so you can try every screen.</p><p id="previewStatus" class="muted">Starting…</p>')
  .replace('<section id="view" class="view"></section>', `${banner}<section id="view" class="view"></section>`);

const css = read('public/style.css') + `
.preview-note { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 6px 20px; font-size: 12px; background: rgba(183,121,31,.12); color: var(--ink); border-bottom: 1px solid var(--line); }
.print-btn { display: none !important; }
`;

const out = `<title>Livingwater Management System</title>
<style>
${css}
</style>
${bodyWithNote}
<div id="toastHolder"></div>
<script>window.process = { env: {} }; window.__LW_MODULES = {};</script>
<script src="${SQLJS}"></script>
<script>
${safe(modules)}
</script>
<script>
window.__startApp = function () {
${safe(read('public/app.js'))}
};
document.addEventListener('click', e => { if (e.target && e.target.id === 'resetPreview') { if (e.target.dataset.armed) window.lwResetPreview(); else { e.target.dataset.armed = '1'; e.target.textContent = 'Tap again: erase my changes and reload samples'; } } });
</script>
<script>
${safe(read('preview/runtime.js'))}
</script>
`;
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'preview.html'), out);
console.log('Wrote dist/preview.html', (out.length / 1024).toFixed(0) + ' KB');
