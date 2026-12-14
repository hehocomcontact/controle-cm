// Suivi en direct des tâches de fond : cartes flottantes en bas à droite (progression, étapes, temps restant).
(function () {
  const fmt = (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const IC = {
    running: '<span class="spin"></span>',
    done: '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>',
    error: '<svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  };
  const STEP = { todo: '', doing: '<span class="spin sm"></span>', done: '✓', error: '✕', skip: '–' };

  function render(el, j) {
    const open = el.classList.contains('open');
    const sub = j.status === 'running' ? `${j.progress} % · encore ~${fmt(j.remaining)}`
      : j.status === 'done' ? `Terminé en ${fmt(j.elapsed)}` : 'Erreur';
    const cur = j.steps.find((s) => s.state === 'doing');
    el.className = `job ${j.status}${open ? ' open' : ''}`;
    el.innerHTML = `<div class="job-top"><span class="job-ic">${IC[j.status] || ''}</span>
<div class="job-main"><div class="job-title">${esc(j.label)}</div><div class="job-sub">${sub}${cur && j.status === 'running' ? ` · ${esc(cur.label)}` : ''}</div></div>
<button type="button" class="job-btn" data-act="toggle" title="Détails">${open ? '▴' : '▾'}</button>${j.status !== 'running' ? '<button type="button" class="job-btn" data-act="close" title="Fermer">✕</button>' : ''}</div>
<div class="job-bar"><span style="width:${j.progress}%"></span></div>
<ol class="job-steps">${j.steps.map((s) => `<li class="${s.state}"><span class="ic">${STEP[s.state] ?? ''}</span><span>${esc(s.label)}${s.detail ? `<em>${esc(s.detail)}</em>` : ''}</span></li>`).join('')}</ol>
${j.status === 'error' ? `<p class="job-err">${esc(j.error)}</p>` : ''}
${j.status !== 'running' && j.redirect ? `<a class="job-link" href="${esc(j.redirect)}">Voir le résultat →</a>` : ''}`;
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('.job-btn'); if (!b) return;
    const el = b.closest('.job');
    if (b.dataset.act === 'close') el.remove();
    else { el.classList.toggle('open'); b.textContent = el.classList.contains('open') ? '▴' : '▾'; }
  });

  async function follow(el) {
    const id = el.dataset.jobId;
    let wasRunning = false;
    for (;;) {
      let j;
      try { j = await (await fetch(`/jobs/${id}`, { headers: { accept: 'application/json' } })).json(); } catch { await new Promise((r) => setTimeout(r, 3000)); continue; }
      render(el, j);
      if (j.status === 'running') { wasRunning = true; await new Promise((r) => setTimeout(r, 1500)); continue; }
      if (wasRunning && el.dataset.reload !== 'no') setTimeout(() => { location.href = j.redirect || location.pathname + location.search.replace(/[?&]job=[^&]*/, ''); }, 1200);
      return;
    }
  }
  document.querySelectorAll('[data-job-id]').forEach(follow);

  document.querySelectorAll('form[data-busy]').forEach((f) => f.addEventListener('submit', () => {
    const b = f.querySelector('button'); if (b) { b.disabled = true; b.innerHTML = `<span class="spin sm"></span> ${f.dataset.busy}`; }
  }));

  // ⌘K / Ctrl+K : recherche globale. Filtre instantané des tableaux marqués data-filter.
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.querySelector('.search input')?.focus(); }
  });
  document.querySelectorAll('input[data-filter]').forEach((inp) => inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase();
    document.querySelectorAll(inp.dataset.filter).forEach((r) => { r.style.display = !q || r.textContent.toLowerCase().includes(q) ? '' : 'none'; });
  }));
  // Lignes de tableau cliquables.
  document.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a,button,input,select,form')) location.href = tr.dataset.href;
  });
  // Menu mobile.
  document.querySelector('.menu-btn')?.addEventListener('click', () => document.body.classList.toggle('nav-open'));
})();
