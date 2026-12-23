/* 站内搜索（替换主题自带的版本）：
 * 按关键词精确匹配，中文更准；结果带高亮摘要，并能直接跳到文章里的小节。 */
const box = document.getElementById('finder');
const input = document.getElementById('finderInput');
const list = document.getElementById('finderResults');
const status = document.getElementById('finderStatus');
const topics = document.getElementById('finderTopics');
const base = box ? box.dataset.root : '/';
let docs = null, failed = false;

const words = q => q.toLowerCase().split(/\s+/).filter(Boolean);
const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids);
  return n;
};

function mark(text, terms) {                 // 高亮关键词，只用文本节点，不拼 HTML
  const out = document.createDocumentFragment(), low = text.toLowerCase();
  let i = 0;
  while (i < text.length) {
    let at = -1, len = 0;
    for (const t of terms) {
      const k = low.indexOf(t, i);
      if (k >= 0 && (at < 0 || k < at || (k === at && t.length > len))) { at = k; len = t.length; }
    }
    if (at < 0) break;
    out.append(text.slice(i, at), el('mark', '', text.slice(at, at + len)));
    i = at + len;
  }
  out.append(text.slice(i));
  return out;
}

function snippet(text, terms) {
  const low = text.toLowerCase();
  const hits = terms.map(t => low.indexOf(t)).filter(k => k >= 0);
  const from = hits.length ? Math.max(0, Math.min(...hits) - 28) : 0;
  return (from ? '…' : '') + text.slice(from, from + 110) + (from + 110 < text.length ? '…' : '');
}

function find(terms) {
  const found = [];
  for (const d of docs) {
    const title = d.title.toLowerCase(), tags = d.tags.join(' ').toLowerCase();
    const secs = d.sections.map(s => ({ s, head: s.head.toLowerCase(), text: s.text.toLowerCase() }));
    const everywhere = [title, tags, ...secs.map(x => x.head + ' ' + x.text)].join(' ');
    if (!terms.every(t => everywhere.includes(t))) continue;
    let score = 0;
    for (const t of terms) score += (title.includes(t) ? 20 : 0) + (tags.includes(t) ? 10 : 0);
    const hits = secs.map(x => {
      let n = 0;
      for (const t of terms) n += (x.head.includes(t) ? 6 : 0) + Math.min(4, x.text.split(t).length - 1);
      return { s: x.s, n };
    }).filter(x => x.n).sort((a, b) => b.n - a.n);
    score += hits.reduce((a, x) => a + x.n, 0);
    found.push({ d, score, hits: hits.slice(0, 3) });
  }
  return found.sort((a, b) => b.score - a.score);
}

function render() {
  const q = input.value.trim(), terms = words(q);
  list.replaceChildren();
  topics?.toggleAttribute('hidden', terms.length > 0);
  if (failed) { status.textContent = '搜索索引没有加载成功，刷新页面再试一次。'; return; }
  if (!terms.length || !docs) { status.textContent = ''; return; }
  const found = find(terms);
  status.textContent = found.length ? `找到 ${found.length} 篇文章` : `没有找到“${q}”。换个短一点的词，或者按话题找。`;
  if (!found.length) topics?.removeAttribute('hidden');
  for (const { d, hits } of found) {
    const url = base + d.url;
    const a = el('a', 'result-title', mark(d.title, terms));
    a.href = url;
    const li = el('li', '', a);
    const meta = [d.date, ...d.tags].filter(Boolean).join('，');
    if (meta) li.append(el('p', 'result-meta', mark(meta, terms)));
    for (const { s } of hits) {
      const h = el('a', 'result-hit');
      h.href = s.id ? url + '#' + s.id : url;
      if (s.head) h.append(el('strong', '', mark(s.head, terms)));
      h.append(el('span', '', mark(snippet(s.text, terms), terms)));
      li.append(h);
    }
    list.append(li);
  }
}

function remember() {
  try {
    const u = new URL(location.href), q = input.value.trim();
    q ? u.searchParams.set('q', q) : u.searchParams.delete('q');
    history.replaceState(history.state, '', u);
  } catch { /* 预览环境里可能不允许改地址 */ }
}

if (box) {
  let q = new URLSearchParams(location.search).get('q');
  try { q = q ?? sessionStorage.getItem('search-q'); sessionStorage.removeItem('search-q'); } catch { /* 隐私模式 */ }
  if (q) input.value = q;
  input.focus();
  let timer;
  input.addEventListener('input', () => { render(); clearTimeout(timer); timer = setTimeout(remember, 300); });
  box.addEventListener('keydown', e => {
    const links = [...list.querySelectorAll('a')], i = links.indexOf(document.activeElement);
    if (e.isComposing) return;               // 输入法选字时不抢按键
    if (e.key === 'ArrowDown' && links.length) { e.preventDefault(); links[Math.min(i + 1, links.length - 1)].focus(); }
    else if (e.key === 'ArrowUp' && i >= 0) { e.preventDefault(); (links[i - 1] || input).focus(); }
    else if (e.key === 'Enter' && document.activeElement === input && links[0]) links[0].click();
    else if (e.key === 'Escape') { input.value = ''; input.focus(); render(); remember(); }
  });
  fetch(base + 'index.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(d => { docs = d; }).catch(() => { failed = true; }).finally(render);
}
