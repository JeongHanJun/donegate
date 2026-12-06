// Flatten an Atlassian Document Format (ADF) tree into simple blocks.
// Each block: { type: 'heading'|'item'|'task'|'para'|'code', text, level?, checked? }
// Plain strings (wiki markup or Markdown) are handled too.

function inlineText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return node.attrs?.text || '@user';
  if (node.type === 'inlineCard') return node.attrs?.url || '';
  if (node.type === 'emoji') return node.attrs?.text || '';
  return (node.content || []).map(inlineText).join('');
}

// A paragraph whose only text is bold reads like a section label ("**Acceptance criteria**").
function isBold(node) {
  const texts = (node.content || []).filter((c) => c.type === 'text' && c.text.trim());
  return texts.length > 0 && texts.every((t) => (t.marks || []).some((m) => m.type === 'strong'));
}

export function adfToBlocks(doc) {
  if (doc == null) return [];
  if (typeof doc === 'string') return textToBlocks(doc);
  const out = [];
  const walk = (node, depth = 0) => {
    if (!node) return;
    switch (node.type) {
      case 'heading':
        out.push({ type: 'heading', level: node.attrs?.level || 1, text: inlineText(node).trim() });
        return;
      case 'paragraph': {
        const text = inlineText(node).trim();
        if (!text) return;
        const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
        if (isBold(node) && lines.length === 1) out.push({ type: 'heading', level: 6, text: lines[0] });
        else for (const l of lines) out.push(lineBlock(l));
        return;
      }
      case 'listItem': {
        // The first paragraph is the item text; nested lists become their own items.
        const [first, ...rest] = node.content || [];
        const isPara = first && first.type === 'paragraph';
        const text = isPara ? inlineText(first).trim() : '';
        if (text) out.push({ type: 'item', text, depth });
        for (const child of isPara ? rest : node.content || []) walk(child, depth + 1);
        return;
      }
      case 'taskItem':
        out.push({ type: 'task', text: inlineText(node).trim(), checked: node.attrs?.state === 'DONE', depth });
        return;
      case 'codeBlock':
        out.push({ type: 'code', text: inlineText(node) });
        return;
      default:
        for (const child of node.content || []) walk(child, depth);
    }
  };
  walk(doc);
  return out.filter((b) => b.text !== '');
}

function lineBlock(line) {
  const m = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
  if (m) {
    const task = m[1].match(/^\[( |x|X)\]\s+(.*)$/);
    if (task) return { type: 'task', text: task[2].trim(), checked: task[1] !== ' ' };
    return { type: 'item', text: m[1].trim() };
  }
  const task = line.match(/^\s*\[( |x|X)\]\s+(.*)$/);
  if (task) return { type: 'task', text: task[2].trim(), checked: task[1] !== ' ' };
  const h = line.match(/^\s*(?:#{1,6}|h[1-6]\.)\s+(.*)$/);
  if (h) return { type: 'heading', level: 2, text: h[1].trim() };
  return { type: 'para', text: line.trim() };
}

export function textToBlocks(text) {
  return String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map(lineBlock);
}
