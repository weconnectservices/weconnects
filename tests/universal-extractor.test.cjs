const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadExtractor() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'universal-extractor.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => name === 'node:dns/promises' ? { lookup: async () => [{ address: '93.184.216.34' }] } : require(name), mod, mod.exports);
  return mod.exports;
}

const extractor = loadExtractor();

test('normalizes crawl URLs without removing meaningful query parameters', () => {
  assert.equal(extractor.normalizeUrl('HTTPS://Example.com:443/cars/?page=2&utm_source=mail&fbclid=abc#card'), 'https://example.com/cars?page=2');
  assert.equal(extractor.normalizeUrl('https://example.com/property?id=123&gclid=nope'), 'https://example.com/property?id=123');
});

test('scores detail links above navigation and rejects account links', () => {
  const detail = extractor.scoreCandidateLink({ url: 'https://example.com/properties/123-london-flat', anchorText: 'View property details', parentContext: '<article class="listing card">', currentPageType: 'property' });
  const login = extractor.scoreCandidateLink({ url: 'https://example.com/login', anchorText: 'Login', parentContext: '<nav>', currentPageType: 'generic' });
  assert.ok(detail >= 4);
  assert.ok(login < 0);
});

test('normalizes UK telephone values and excludes a phone-less contact classification', () => {
  assert.deepEqual(extractor.normalizePhone('+44 (0)20 7946 0958', 'GB'), { phone: '+442079460958', phoneOriginal: '+44 (0)20 7946 0958' });
  assert.equal(extractor.normalizePhone('2021', 'GB'), null);
  assert.equal(extractor.normalizePhone('0740554XXXX', 'GB'), null);
  assert.equal(extractor.isMaskedPhone('07******123'), true);
  assert.equal(extractor.isValidPhone('07405 123456', 'GB'), true);
  assert.equal(extractor.classifyRecordType('property', null), 'property');
  assert.equal(extractor.classifyRecordType('property', '+442079460958'), 'contact');
});

test('parses seller names without inventing a surname', () => {
  assert.deepEqual(extractor.parsePersonName('Malik'), { fullName: 'Malik', firstName: 'Malik', lastName: '' });
  assert.deepEqual(extractor.parsePersonName('Muhammad Zafar Mughal'), { fullName: 'Muhammad Zafar Mughal', firstName: 'Muhammad', lastName: 'Zafar Mughal' });
  assert.equal(extractor.parsePersonName('Phone number'), null);
  assert.equal(extractor.parsePersonName('Buy & Sell new and used cars'), null);
  assert.equal(extractor.parsePersonName('Find Campervans & Motorhomes'), null);
  assert.deepEqual(extractor.extractSellerName(['Contact Malik']), { fullName: 'Malik', firstName: 'Malik', lastName: '' });
});

test('extracts associated contact values from nested browser response JSON', () => {
  const contacts = extractor.extractContactFromNetworkPayload({ result: { seller: { sellerName: 'Malik', phoneNumber: '07405 123456', email: 'SELLER@EXAMPLE.COM' }, more: [{ telephone: '+44 20 7946 0958' }], masked: '0740554XXXX' } }, 'GB');
  assert.deepEqual(contacts.phones.map(item => item.phone).sort(), ['+442079460958', '+447405123456']);
  assert.deepEqual(contacts.emails, ['seller@example.com']);
  assert.deepEqual(contacts.names, ['Malik']);
});

test('finds and ranks repeated JSON record arrays', () => {
  const arrays = extractor.findRecordArrays({ meta: { count: 2 }, results: [{ id: 1, title: 'BMW', price: '£10,000' }, { id: 2, title: 'Audi', price: '£12,000' }] });
  assert.equal(arrays[0].path, 'response.results');
  assert.equal(arrays[0].items.length, 2);
});

test('merges a card record with detail fields without losing the parent value', () => {
  const parent = { type: 'car', title: 'BMW 3 Series', name: null, description: null, price: '£20,000', address: null, phone: null, phoneOriginal: null, email: null, image: null, sourceUrl: 'https://example.com/search', detailUrl: 'https://example.com/car/123', data: { card: true } };
  const detail = { type: 'contact', title: null, name: 'ABC Motors', description: null, price: null, address: 'London', phone: '+442079460958', phoneOriginal: '020 7946 0958', email: 'sales@example.co.uk', image: null, sourceUrl: 'https://example.com/car/123', detailUrl: null, data: { mileage: '25,000 miles' } };
  const merged = extractor.mergeRecords(parent, detail);
  assert.equal(merged.type, 'contact');
  assert.equal(merged.title, 'BMW 3 Series');
  assert.equal(merged.phone, '+442079460958');
  assert.equal(merged.data.mileage, '25,000 miles');
});

test('deduplicates contacts by normalized phone and listings by canonical detail URL', () => {
  const contact = { type: 'contact', title: null, name: 'A', description: null, price: null, address: null, phone: '+442079460958', phoneOriginal: '020 7946 0958', email: null, image: null, sourceUrl: 'https://example.com', detailUrl: null, data: {} };
  const richerContact = { ...contact, email: 'a@example.co.uk', data: { source: 'detail' } };
  const product = { type: 'product', title: 'Widget', name: null, description: null, price: '10', address: null, phone: null, phoneOriginal: null, email: null, image: null, sourceUrl: 'https://example.com/list', detailUrl: 'https://example.com/product/1?utm_source=x', data: {} };
  const sameProduct = { ...product, detailUrl: 'https://example.com/product/1', description: 'More detail' };
  const unique = extractor.deduplicateRecords([contact, richerContact, product, sameProduct]);
  assert.equal(unique.length, 2);
  assert.equal(unique.find(item => item.type === 'contact').email, 'a@example.co.uk');
});

test('detects resource types from response headers, magic bytes, extensions, and content', () => {
  const bytes = value => new TextEncoder().encode(value);
  assert.equal(extractor.detectResourceType('application/octet-stream', bytes('%PDF-1.7'), 'https://example.com/export'), 'pdf');
  assert.equal(extractor.detectResourceType('application/json', bytes('{"records":[]}'), 'https://example.com/data'), 'json');
  assert.equal(extractor.detectResourceType('', bytes('name,phone\nA,020 7946 0958'), 'https://example.com/leads.csv'), 'csv');
  assert.equal(extractor.detectResourceType('', bytes('<html><body>hello</body></html>'), 'https://example.com'), 'html');
});

test('geocodes Chandigarh in India and rejects an ambiguous foreign result', { concurrency: false }, async () => {
  const originalFetch = global.fetch;
  let requested = '';
  global.fetch = async url => {
    requested = String(url);
    return new Response(JSON.stringify([
      { lat: '-15.0', lon: '28.0', display_name: 'Chandigarh, Zambia', address: { country_code: 'zm' } },
      { lat: '30.7333', lon: '76.7794', display_name: 'Chandigarh, India', addresstype: 'city', address: { country_code: 'in' } },
    ]), { headers: { 'content-type': 'application/json' } });
  };
  try {
    const location = await extractor.resolveListingLocation('Chandigarh');
    assert.match(requested, /Chandigarh%2C%20India/);
    assert.equal(location.latitude, 30.7333);
    assert.equal(location.longitude, 76.7794);
    assert.match(location.displayLocation, /India/);
  } finally { global.fetch = originalFetch; }
});

test('crawls a listing card, opens its detail page, and merges a discovered telephone', { concurrency: false }, async () => {
  const originalFetch = global.fetch;
  global.fetch = async url => {
    const target = String(url);
    if (target === 'https://public.test/search') return new Response('<html><title>Cars</title><article class="listing card"><a href="/cars/123-bmw">BMW 3 Series</a><span>£20,000</span></article></html>', { headers: { 'content-type': 'text/html' } });
    if (target === 'https://public.test/cars/123-bmw') return new Response('<html><title>BMW 3 Series</title><h1>BMW 3 Series</h1><p>25,000 miles · London</p><p>Call 020 7946 0958</p><p>sales@motors.example</p></html>', { headers: { 'content-type': 'text/html' } });
    throw new Error(`Unexpected URL ${target}`);
  };
  try {
    const result = await extractor.extractPublicResource('https://public.test/search', { maxPages: 5, maxDetailPages: 2, renderJavascript: 'never' });
    assert.equal(result.stats.pagesVisited, 2);
    assert.equal(result.stats.detailPagesVisited, 1);
    assert.equal(result.records.length, 1);
    assert.equal(result.records[0].type, 'contact');
    assert.equal(result.records[0].title, 'BMW 3 Series');
    assert.equal(result.records[0].phone, '+442079460958');
  } finally { global.fetch = originalFetch; }
});

test('keeps a phone-less listing as a listing after crawling its detail page', { concurrency: false }, async () => {
  const originalFetch = global.fetch;
  global.fetch = async url => {
    const target = String(url);
    if (target === 'https://public.test/vehicles') return new Response('<html><article class="vehicle listing card"><a href="/cars/456-audi">Audi A4</a><span>£18,995</span></article></html>', { headers: { 'content-type': 'text/html' } });
    if (target === 'https://public.test/cars/456-audi') return new Response('<html><h1>Audi A4</h1><p>Vehicle mileage: 34,000 miles</p><p>London</p></html>', { headers: { 'content-type': 'text/html' } });
    throw new Error(`Unexpected URL ${target}`);
  };
  try {
    const result = await extractor.extractPublicResource('https://public.test/vehicles', { maxPages: 5, maxDetailPages: 2, renderJavascript: 'never' });
    assert.equal(result.stats.detailPagesVisited, 1);
    assert.equal(result.records.length, 1);
    assert.equal(result.records[0].type, 'car');
    assert.equal(result.records[0].phone, null);
  } finally { global.fetch = originalFetch; }
});

test('extracts a PDF through pdf-parse’s Node build without a Next worker file', { concurrency: false }, async () => {
  const originalFetch = global.fetch;
  const originalDomMatrix = globalThis.DOMMatrix;
  const pdf = fs.readFileSync(path.join(__dirname, '..', 'public', 'script-files', 'VOIP%20Call%20center%20(1).pdf'));
  globalThis.DOMMatrix = undefined;
  global.fetch = async url => {
    assert.equal(String(url), 'https://public.test/directory.pdf');
    return new Response(pdf, { headers: { 'content-type': 'application/pdf' } });
  };
  try {
    const result = await extractor.extractPublicResource('https://public.test/directory.pdf', { renderJavascript: 'never' });
    assert.equal(result.resourceType, 'pdf');
    assert.equal(result.stats.failedPages, 0);
    assert.ok(result.stats.textChars > 1_000);
  } finally { global.fetch = originalFetch; globalThis.DOMMatrix = originalDomMatrix; }
});
