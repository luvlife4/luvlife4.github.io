/* 目录跟随阅读进度、首页搜索框、“/” 快捷键 */
(() => {
  'use strict';
  const toc = document.querySelector('.toc-wrap .toc');
  if (toc) {
    const wide = matchMedia('(min-width: 1120px)');
    const startOpen = toc.open;
    const inner = toc.querySelector('.inner');
    const links = [...toc.querySelectorAll('a[href^="#"]')];
    const heads = links.map(a => document.getElementById(decodeURIComponent(a.hash.slice(1))));
    const ball = document.createElement('i');   // 小雪球沿着目录往下滚，读得越多滚得越大
    ball.className = 'toc-ball';
    ball.setAttribute('aria-hidden', 'true');
    inner.append(ball);
    let queued = false;
    const update = () => {
      queued = false;
      let k = 0;
      heads.forEach((h, i) => { if (h && h.getBoundingClientRect().top < 130) k = i; });
      const end = document.documentElement.scrollHeight - innerHeight;
      if (end > 0 && scrollY >= end - 4) k = links.length - 1;
      links.forEach((a, i) => i === k ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
      if (!wide.matches || !links[k]) return;
      const y = links[k].getBoundingClientRect().top - inner.getBoundingClientRect().top + inner.scrollTop + 14;
      const p = end > 0 ? Math.min(1, scrollY / end) : 0;
      ball.style.transform = `translate(-50%, -50%) translateY(${y}px) rotate(${y * 4}deg) scale(${.55 + p * .45})`;
      const top = links[k].offsetTop;
      if (top < inner.scrollTop + 20 || top > inner.scrollTop + inner.clientHeight - 50) inner.scrollTop = top - inner.clientHeight / 2;
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    const fit = () => { toc.open = wide.matches || startOpen; queue(); };
    wide.addEventListener('change', fit);
    addEventListener('scroll', queue, { passive: true });
    addEventListener('resize', queue);
    fit();
  }

  const form = document.querySelector('.hero-search');
  form?.addEventListener('submit', e => {
    e.preventDefault();
    const q = form.elements.q.value.trim();
    try { sessionStorage.setItem('search-q', q); } catch { /* 隐私模式 */ }
    location.href = form.getAttribute('action') + (q ? '?q=' + encodeURIComponent(q) : '');
  });

  addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, [contenteditable]')) return;
    const field = document.querySelector('.hero-search input, #finderInput');
    const link = document.querySelector('#menu a[href*="search"]');
    if (!field && !link) return;
    e.preventDefault();
    field ? field.focus() : link.click();
  });
})();
