// Bundle the browser app into single content-hashed JS/CSS files so the
// initial load is two immutable requests instead of a module waterfall.
import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {build, transform} from 'esbuild';

const hash = (content) => createHash('sha256').update(content).digest('hex').slice(0, 16);

const js = await build({
  entryPoints: ['public/app.js'],
  bundle: true,
  minify: true,
  drop: ['debugger'],
  legalComments: 'none',
  format: 'esm',
  target: 'es2022',
  charset: 'utf8',
  write: false,
  logLevel: 'warning',
});
const jsContent = js.outputFiles[0].contents;
const jsName = `app-${hash(jsContent)}.js`;

const cssSources = ['public/style.css', 'public/receiving-status.css', 'public/chat-workspace.css'];
const cssInput = (await Promise.all(cssSources.map((file) => readFile(file, 'utf8')))).join('\n');
const css = await transform(cssInput, {loader: 'css', minify: true, charset: 'utf8'});
const cssName = `app-${hash(css.code)}.css`;

await mkdir('public/assets', {recursive: true});
for (const file of await readdir('public/assets')) {
  if (/^app-[0-9a-f]{16}\.(js|css)$/.test(file) && file !== jsName && file !== cssName) {
    await rm(`public/assets/${file}`);
  }
}
await writeFile(`public/assets/${jsName}`, jsContent);
await writeFile(`public/assets/${cssName}`, css.code);

let html = await readFile('public/index.html', 'utf8');
html = html
  .replace(/<link rel="stylesheet" href="\/(?:style|receiving-status|chat-workspace)\.css">\s*/g, '')
  .replace(/<link rel="stylesheet" href="\/assets\/app-[0-9a-f]{16}\.css">\s*/g, '')
  .replace(
    '<link rel="manifest" href="/manifest.webmanifest">',
    `<link rel="stylesheet" href="/assets/${cssName}">\n  <link rel="manifest" href="/manifest.webmanifest">`,
  )
  .replace(/<link rel="modulepreload" href="\/assets\/app-[0-9a-f]{16}\.js">\s*/g, '')
  .replace(/<script type="module" src="\/(?:app\.js|assets\/app-[0-9a-f]{16}\.js)"><\/script>/, `<link rel="modulepreload" href="/assets/${jsName}">\n  <script type="module" src="/assets/${jsName}"></script>`);
if (!html.includes(`/assets/${jsName}`) || !html.includes(`/assets/${cssName}`)) {
  throw new Error('index.html asset references were not updated');
}
await writeFile('public/index.html', html);
console.log(`Bundled web app: ${jsName} (${jsContent.length} bytes), ${cssName} (${css.code.length} bytes).`);
