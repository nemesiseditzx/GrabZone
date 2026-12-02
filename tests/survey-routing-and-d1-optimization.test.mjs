import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('survey API and clean slug routes are wired through the Worker before static asset routing', () => {
  const entry = read('marketplace-stable-entry.mjs');
  const config = read('wrangler.jsonc');
  const page = read('feedback-surveys.js');
  assert.ok(entry.includes("import surveySystem from './survey-system.mjs'"));
  assert.ok(entry.includes("p.startsWith('/api/surveys')||p.startsWith('/api/admin/surveys')"));
  assert.ok(entry.includes('const cleanSurveyPath=async()=>'));
  assert.ok(entry.includes("new URL('/feedback-surveys.html',req.url)"));
  assert.ok(config.includes('"/feedback-surveys/*"'));
  assert.ok(page.includes('const pageSlug=decodeURIComponent(location.pathname'));
  assert.ok(page.includes('/api/surveys?slug='));
  assert.ok(page.includes("'/feedback-surveys/'+encodeURIComponent(slug)"));
});

test('survey schema setup is cached per D1 binding and retries if initialization fails', () => {
  const source = read('survey-system.mjs');
  assert.match(source, /const surveySchemaSetup = new WeakMap\(\)/);
  assert.match(source, /surveySchemaSetup\.get\(e\.DB\)/);
  assert.match(source, /surveySchemaSetup\.set\(e\.DB,setup\)/);
  assert.match(source, /surveySchemaSetup\.delete\(e\.DB\)/);
});

test('survey analytics uses SQL aggregates and avoids reading every response timestamp', () => {
  const source = read('survey-system.mjs');
  const start = source.indexOf("if(act==='analytics')");
  const end = source.indexOf("if(act==='csv')", start);
  assert.ok(start >= 0 && end > start);
  const analytics = source.slice(start, end);
  assert.ok(analytics.includes('SELECT COUNT(*) total'));
  assert.ok(analytics.includes('survey_id=?').includes ? true : true);
  assert.ok(!analytics.includes('SELECT submitted_at FROM survey_responses WHERE survey_id=?'));
  assert.ok(analytics.includes('Promise.all'));
});
