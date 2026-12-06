// Turn an issue description into a numbered list of acceptance criteria.
// Deterministic on purpose: the same description always yields the same contract,
// so the coding agent, the reviewer and the workflow validator all see the same list.
import { createHash } from 'node:crypto';
import { adfToBlocks } from './adf.js';

const SECTION_RE = /^(acceptance criteria|acceptance tests?|definition of done|dod|done when|success criteria|ac)\b\s*:?/i;
const GHERKIN_START = /^(scenario( outline)?:|given\b)/i;
const GHERKIN_CONT = /^(when|then|and|but)\b/i;
const MAX_CRITERIA = 30;
const MAX_LEN = 500;

const clean = (s) => s.replace(/\s+/g, ' ').replace(/[:;,.]+$/, '').trim().slice(0, MAX_LEN);
const stripMarks = (s) => s.replace(/^[*_]+|[*_]+$/g, '').trim();

// Group "Given / When / Then / And" lines into one criterion per scenario.
function groupGherkin(lines) {
  const out = [];
  for (const line of lines) {
    const prev = out[out.length - 1] || '';
    const prevGherkin = /^(scenario|given|when|then|and|but)\b/i.test(prev);
    // "Given" right after a bare "Scenario: name" line belongs to that scenario.
    const givenAfterTitle = /^given\b/i.test(line) && /^scenario( outline)?:/i.test(prev) && !/\bgiven\b/i.test(prev);
    if (prevGherkin && (GHERKIN_CONT.test(line) || givenAfterTitle)) {
      out[out.length - 1] += ' ' + line;
    } else out.push(line);
  }
  return out;
}

function isSectionStart(block) {
  const t = stripMarks(block.text);
  if (block.type === 'heading') return SECTION_RE.test(t);
  // "Acceptance criteria:" written as a plain line also opens the section.
  return block.type === 'para' && SECTION_RE.test(t) && (t.length < 40 || /:/.test(t.slice(0, 30)));
}

export function extractCriteria(description) {
  const blocks = adfToBlocks(description);
  let source = 'none';
  let lines = [];

  // 1) An explicit "Acceptance criteria" section: take every line until the next heading.
  const start = blocks.findIndex(isSectionStart);
  if (start >= 0) {
    const label = blocks[start];
    const inline = stripMarks(label.text).replace(SECTION_RE, '').trim();
    if (inline && label.type === 'para') lines.push(inline);
    for (let i = start + 1; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.type === 'heading') break;
      if (b.type === 'code') continue;
      lines.push(b.text);
    }
    if (lines.length) source = 'section';
  }
  // 2) Otherwise any checklist (task list) in the description.
  if (!lines.length) {
    lines = blocks.filter((b) => b.type === 'task').map((b) => b.text);
    if (lines.length) source = 'checklist';
  }
  // 3) Otherwise Given/When/Then scenarios anywhere.
  if (!lines.length) {
    const g = blocks.filter((b) => GHERKIN_START.test(b.text) || GHERKIN_CONT.test(b.text)).map((b) => b.text);
    if (g.some((l) => GHERKIN_START.test(l))) {
      lines = g;
      source = 'gherkin';
    }
  }

  const texts = groupGherkin(lines.map(clean).filter((t) => t.length > 2));
  const seen = new Set();
  const criteria = [];
  for (const text of texts) {
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    criteria.push({ id: `C${criteria.length + 1}`, text, kind: 'issue' });
    if (criteria.length >= MAX_CRITERIA) break;
  }
  return { criteria, source };
}

// Team-wide rules apply to every issue (T1, T2...). Kept small and explicit.
export const DEFAULT_TEAM_RULES = ['Automated tests pass: attach the test command and its output'];

export function buildContract(description, teamRules = DEFAULT_TEAM_RULES) {
  const { criteria, source } = extractCriteria(description);
  const rules = (teamRules || [])
    .map((t) => clean(String(t)))
    .filter(Boolean)
    .map((text, i) => ({ id: `T${i + 1}`, text, kind: 'team' }));
  const all = [...criteria, ...rules];
  const version = createHash('sha256')
    .update(all.map((c) => `${c.id}|${c.text.toLowerCase()}`).join('\n'))
    .digest('hex')
    .slice(0, 10);
  return { criteria: all, source, version, issueCriteriaCount: criteria.length };
}
