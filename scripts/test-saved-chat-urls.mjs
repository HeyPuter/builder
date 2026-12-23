import fs from 'node:fs';

// ---- Addresses and images read back from a saved chat -----------------------
// loadChat draws attached images from the chat file and opens the site address
// saved in it. Image fields are escaped into the markup, and only an http(s)
// puter.site / puter.host address reaches the preview frame.
//
// Runs the real functions sliced out of helpers.js, ui.js and publish.js, and
// the real attachment loop from loadChat.

let failures = 0;
function check(name, cond, detail) {
    if (cond) console.log('ok   - ' + name);
    else { console.error('FAIL - ' + name + (detail ? '\n       ' + detail : '')); failures++; }
}
const read = (p) => fs.readFileSync(new URL('../src/' + p, import.meta.url), 'utf8');
const helpers = read('js/helpers.js'), app = read('js/app.js'), ui = read('js/ui.js'), publish = read('tools/chat_ui/publish.js');
function slice(src, from, to) {
    const a = src.indexOf(from), b = src.indexOf(to, a);
    if (a < 0 || b <= a) throw new Error('could not extract ' + from);
    return src.slice(a, b);
}
const HELPERS = slice(helpers, 'function htmlEscape(', 'function generateChatTitle(');
const { savedSiteUrl, savedImageUrl, messageImageHTML } =
    new Function(HELPERS + '\nreturn { savedSiteUrl, savedImageUrl, messageImageHTML };')();

// ---- Site addresses
for (const url of ['https://preview-1a2b.puter.site/', 'https://x.puter.site', 'http://my-app.puter.site/', 'https://my_app.puter.site/', 'https://my-app.puter.host/a?b=1#c']) {
    check('kept: ' + url, savedSiteUrl(url) === url, String(savedSiteUrl(url)));
}
for (const url of ['javascript:1', ' JavaScript:1', 'java\nscript:1', 'javascript://x.puter.site/%0a1', 'data:text/html,x',
    'blob:https://x.puter.site/1', 'https://example.com/', 'https://x.puter.site.example.com/', 'https://example.com/x.puter.site/',
    'https://xputer.site/', 'https://x.puter.site@example.com/', '//x.puter.site/', '/x', '', null, undefined, {}, ['https://x.puter.site/']]) {
    check('refused: ' + JSON.stringify(url), savedSiteUrl(url) === null, String(savedSiteUrl(url)));
}

// ---- Image fields
const attrs = (html) => [...html.matchAll(/([a-z-]+)="([^"]*)"/g)].map((m) => m[1]).join(' ');
const isOneImg = (html) => /^<img [^<>]*>$/.test(html) && attrs(html) === 'src alt class';
const BREAKOUT = 'x" data-extra="1"><b>y</b>';
check('a plain image is unchanged', messageImageHTML('data:image/png;base64,AA+/==', 'a.png') === '<img src="data:image/png;base64,AA+/==" alt="a.png" class="message-image">');
check('src and name stay inside their attributes', isOneImg(messageImageHTML(BREAKOUT, BREAKOUT)));
check('an image source gives a data: URL', savedImageUrl({ media_type: 'image/svg+xml', data: 'AA' }) === 'data:image/svg+xml;base64,AA');
for (const type of ['text/html', 'image/png" x="', undefined]) check('not an image type: ' + type, savedImageUrl({ media_type: type, data: 'AA' }) === null);
check('no data', savedImageUrl({ media_type: 'image/png' }) === null && savedImageUrl(undefined) === null);

// ---- loadChat's attachment loop
const LOOP = slice(app, 'for (const item of message.content) {', 'if (imageContent) {');
const render = new Function('message', 'readURLFor', 'superseded', 'chat', 'fileCardHTML', 'pastedCardHTML',
    HELPERS + "\nreturn (async () => { let textContent = '', imageContent = '', pasteIndex = 0;\n" + LOOP + '\nreturn imageContent; })();');
const draw = (item) => render({ content: [item] }, async (p) => p, () => false, {}, () => '[card]', () => '[pasted]');
check('an inline image is drawn', await draw({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AA' }, _name: 'a.png' })
    === '<img src="data:image/png;base64,AA" alt="a.png" class="message-image">');
for (const [what, item] of Object.entries({
    'inline image data': { type: 'image', source: { type: 'base64', media_type: 'image/png', data: BREAKOUT } },
    'a thumbnail': { type: 'image-ref', thumb: BREAKOUT },
    'a read URL': { type: 'image-ref', path: BREAKOUT },
    'a legacy attachment': { type: 'file', puter_path: BREAKOUT },
})) {
    const html = await draw(item);
    check(what + ' stays inside src', isOneImg(html), html);
}
check('an inline attachment that is not an image shows as a file', await draw({ type: 'image', source: { type: 'base64', media_type: 'text/html', data: 'AA' } }) === '[card]');

// ---- What gets opened
const load = slice(app, 'async function loadChat(', 'async function deleteChat(');
const cleaned = load.indexOf('chat.previewUrl = savedSiteUrl(chat.previewUrl);');
check('loadChat checks the saved addresses before anything reads them', cleaned > 0
    && cleaned < load.indexOf('if (!chat.previewUrl)') && load.includes('chat.publishedUrl = savedSiteUrl(chat.publishedUrl);'));

const touched = [];
const $ = (sel) => { touched.push(sel); throw new Error('reached the pane'); };
const win = {};
new Function('window', '$', HELPERS + slice(ui, 'window.showAppPreview = function', '\n};\n') + '\n};')(win, $);
win.showAppPreview('javascript:1');
check('showAppPreview ignores an address that is not a site', touched.length === 0);
try { win.showAppPreview('https://preview-x.puter.site/'); } catch (e) { /* the stub */ }
check('…and opens one that is', touched[0] === '.preview-pane');

const cardGuard = publish.match(/if \(!(\/\^https.*\/i)\.test\(publishedUrl\)\) publishedUrl = '';/);
check('a saved Publish card links only to http(s)', !!cardGuard);

check('the project properties link uses a checked address',
    ui.includes("savedSiteUrl(listEntry.publishedUrl) || savedSiteUrl(saved.publishedUrl)"));

const repoUrl = new Function(slice(read('js/github-ui.js'), 'function repoUrl(link) {', '\n    }\n') + '\n}\nreturn repoUrl;')();
const repo = (htmlUrl) => repoUrl({ repo: { owner: 'o', name: 'n', htmlUrl } });
check('the repository link keeps its GitHub address', repo('https://github.com/o/renamed') === 'https://github.com/o/renamed');
check('…and is built from the names otherwise', [undefined, 'javascript:1', 'https://example.com/'].every((u) => repo(u) === 'https://github.com/o/n') && repoUrl(null) === '#');

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nAll saved chat address checks passed.');
