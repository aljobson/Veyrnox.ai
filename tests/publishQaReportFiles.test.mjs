import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportPdf, buildReportPptx } from '../lib/social/reportDocuments.js';
import { loadSocialReportData, MAX_REPORT_ACCOUNTS } from '../lib/social/reportData.js';
import { summarizePortfolio } from '../lib/social/analyticsSummary.js';

const template = { name: 'QA', report_title: 'QA report', range_days: 30, compare_previous: false, include_content: true };
const cp1252 = new TextDecoder('windows-1252');
const pdfText = (bytes) => [...new TextDecoder().decode(bytes).matchAll(/<([0-9a-f]*)> Tj/g)].map((m) => cp1252.decode(Buffer.from(m[1], 'hex'))).join('\n');

function reportData({ accounts = 1, names = [], captions = ['Launch'], connectedAccounts = accounts } = {}) {
  const entries = Array.from({ length: accounts }, (_, i) => ({ account: { id: `a${i}`, network: 'instagram', display_name: names[i] || `Account ${i + 1}` },
    data: { sync: {}, evolution: [], posts: i ? [] : captions.map((caption, n) => ({ id: `p${n}`, published_at: '2026-12-10T12:00:00Z', caption, metrics: { likes: 1 } })) } }));
  return { range: { from: '2026-12-01', to: '2026-12-26' }, current: { entries, portfolio: summarizePortfolio(entries) }, previous: null, connectedAccounts };
}

// The zip is stored uncompressed, so each part can be read back by its size.
function parts(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset), found = {};
  for (let at = 0; view.getUint32(at, true) === 0x04034b50;) {
    const size = view.getUint32(at + 18, true), nameLength = view.getUint16(at + 26, true);
    const start = at + 30 + nameLength;
    found[new TextDecoder().decode(bytes.slice(at + 30, start))] = new TextDecoder().decode(bytes.slice(start, start + size));
    at = start + size;
  }
  return found;
}
const children = (xml, tag, child) => (xml.match(new RegExp(`<a:${tag}>(.*)</a:${tag}>`))?.[1].match(new RegExp(`<a:${child}[ >/]`, 'g')) || []).length;

test('PowerPoint file has the parts Office Open XML requires', () => {
  const files = parts(buildReportPptx(template, reportData()));
  const master = files['ppt/slideMasters/slideMaster1.xml'], theme = files['ppt/theme/theme1.xml'];
  const masterId = Number(files['ppt/presentation.xml'].match(/<p:sldMasterId id="(\d+)"/)[1]);
  const layoutId = Number(master.match(/<p:sldLayoutId id="(\d+)"/)[1]);
  assert.match(master, /<\/p:cSld><p:clrMap [^>]*bg1="lt1" tx1="dk1"[^>]*folHlink="folHlink"\/><p:sldLayoutIdLst>/);
  assert.ok(layoutId >= 2147483648); assert.notEqual(layoutId, masterId);
  assert.equal(children(theme, 'fillStyleLst', 'solidFill'), 3);
  assert.equal(children(theme, 'lnStyleLst', 'ln'), 3);
  assert.equal(children(theme, 'effectStyleLst', 'effectStyle'), 3);
  assert.equal(children(theme, 'bgFillStyleLst', 'solidFill'), 3);
  assert.equal(theme.match(/<a:latin [^>]*\/><a:ea [^>]*\/><a:cs [^>]*\/>/g).length, 2);
});

test('PowerPoint declares and links every slide it holds, and keeps any script', () => {
  const files = parts(buildReportPptx({ ...template, report_title: '你好 € report' }, reportData({ accounts: 20, captions: ['مرحبا 🎉'] })));
  const slides = Object.keys(files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  assert.equal(slides.length, 5);
  for (const name of slides) {
    assert.ok(files['[Content_Types].xml'].includes(`/${name}`), name);
    assert.ok(files['ppt/_rels/presentation.xml.rels'].includes(name.replace('ppt/', '')), name);
  }
  const text = slides.map((name) => files[name]).join('');
  for (let i = 1; i <= 20; i += 1) assert.ok(text.includes(`Account ${i} |`), `account ${i}`);
  assert.match(text, /你好 € report/); assert.match(text, /مرحبا 🎉/);
});

const loadWith = (count, failing = 0) => loadSocialReportData({ template, authId: 'owner', brandId: 'brand', cfg: {}, rpcCall: async (name, args) => {
  if (name === 'list_social_accounts') return { ok: true, accounts: Array.from({ length: count }, (_, i) => ({ id: `a${i}`, network: 'instagram', status: 'active' })) };
  return Number(args.p_account_id.slice(1)) < failing ? { ok: false } : { ok: true, account: { id: args.p_account_id, network: 'instagram' }, posts: [] };
} });

test('a report over all accounts includes more than five of them', async () => {
  const data = await loadWith(6);
  assert.equal(data.current.entries.length, 6);
  const pdf = pdfText(buildReportPdf(template, reportData({ accounts: 6 })));
  assert.match(pdf, /Instagram \/ Account 6/); assert.doesNotMatch(pdf, /This report covers/);
});

test('a report that leaves accounts out says how many', async () => {
  const capped = await loadWith(MAX_REPORT_ACCOUNTS + 3);
  assert.equal(capped.current.entries.length, MAX_REPORT_ACCOUNTS);
  const partial = await loadWith(4, 1);
  for (const [data, note] of [[capped, /This report covers 20 of 23 connected accounts\. The other 3 could not be included\./], [partial, /This report covers 3 of 4 connected accounts/]]) {
    assert.match(pdfText(buildReportPdf(template, data)), note);
    assert.match(new TextDecoder().decode(buildReportPptx(template, data)), note);
  }
});

test('PDF draws the euro sign, curly quotes, dashes and accents', () => {
  const caption = 'Café “now” from €100 – don’t wait… ™ Œuvre Łódź';
  assert.match(pdfText(buildReportPdf(template, reportData({ captions: [caption] }))), /Café “now” from €100 – don’t wait… ™ Œuvre Lódz/);
});

test('PDF marks text it cannot draw and explains the mark instead of printing question marks', () => {
  const pdf = pdfText(buildReportPdf({ ...template, report_title: '你好，世界 €100' }, reportData({ names: ['Кафе'], captions: ['Launch 🎉👩‍👩‍👧 today', 'مرحبا بالعالم'] })));
  assert.match(pdf, /^\[…\] €100$/m); assert.match(pdf, /Instagram \/ \[…\]/); assert.match(pdf, /1\. Launch \[…\] today/);
  assert.match(pdf, /marks text this PDF cannot show/); assert.doesNotMatch(pdf, /\?/);
  assert.doesNotMatch(pdfText(buildReportPdf(template, reportData())), /cannot show/);
});
