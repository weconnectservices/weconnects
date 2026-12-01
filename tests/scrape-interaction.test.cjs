const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const mod = { exports: {} };
new Function('require', 'module', 'exports', ts.transpileModule(fs.readFileSync('lib/scrape-interaction.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(require, mod, mod.exports);
const { cancelScrapeJob, registerScrapeJob, requestScrapeCode, submitScrapeCode } = mod.exports;

test('verification belongs to its operator and can only be used once', async () => {
  let id;
  const pending = requestScrapeCode('owner', new AbortController().signal, value => { id = value; });
  assert.equal(submitScrapeCode(id, 'another-admin', '123456'), false);
  assert.equal(submitScrapeCode(id, 'owner', '123456'), true);
  assert.equal(await pending, '123456');
  assert.equal(submitScrapeCode(id, 'owner', '123456'), false);
});
test('disconnect removes a waiting verification challenge', async () => {
  const controller = new AbortController(); let id;
  const pending = requestScrapeCode('owner', controller.signal, value => { id = value; });
  controller.abort();
  await assert.rejects(pending, /cancelled/);
  assert.equal(submitScrapeCode(id, 'owner', '123456'), false);
});

test('a running scrape can only be stopped by its owning operator and only once', () => {
  let cancelled = 0;
  registerScrapeJob('job-1', 'owner', () => { cancelled += 1; });
  assert.equal(cancelScrapeJob('job-1', 'another-admin'), false);
  assert.equal(cancelled, 0);
  assert.equal(cancelScrapeJob('job-1', 'owner'), true);
  assert.equal(cancelled, 1);
  assert.equal(cancelScrapeJob('job-1', 'owner'), false);
});
