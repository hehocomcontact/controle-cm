// Suivi en direct des tâches de fond : barre de progression, étapes, temps restant.
(function () {
  const ICON = { todo: '○', doing: '◐', done: '✓', error: '✕', skip: '–' };
  const fmt = (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function render(el, j) {
    const state = j.status === 'running' ? 'running' : j.status;
    const head = j.status === 'running'
      ? `En cours · ${fmt(j.elapsed)} écoulé · environ ${fmt(j.remaining)} restant`
      : j.status === 'done' ? `Terminé en ${fmt(j.elapsed)}` : `Erreur après ${fmt(j.elapsed)}`;
    el.className = `job card ${state}`;
    el.innerHTML = `<div class="job-head"><strong>${esc(j.label)}</strong><span class="muted small">${head}</span></div>
<div class="job-bar"><span style="width:${j.progress}%"></span></div><div class="job-pct small">${j.progress} %</div>
<ul class="job-steps">${j.steps.map((s) => `<li class="${s.state}"><span class="ic">${ICON[s.state] || '○'}</span>${esc(s.label)}${s.detail ? ` <span class="muted small">· ${esc(s.detail)}</span>` : ''}</li>`).join('')}</ul>
${j.status === 'error' ? `<p class="error small">${esc(j.error)}</p>` : ''}
${j.status === 'done' && typeof j.result === 'string' ? `<p class="small">${esc(j.result)}</p>` : ''}
${j.status !== 'running' && j.redirect ? `<a class="btn small" href="${esc(j.redirect)}">Voir le résultat</a>` : ''}`;
  }

  async function follow(el) {
    const id = el.dataset.jobId;
    let wasRunning = false;
    for (;;) {
      let j;
      try { j = await (await fetch(`/jobs/${id}`, { headers: { accept: 'application/json' } })).json(); } catch { await new Promise((r) => setTimeout(r, 3000)); continue; }
      render(el, j);
      if (j.status === 'running') { wasRunning = true; await new Promise((r) => setTimeout(r, 1500)); continue; }
      // Fin de tâche observée en direct : on recharge la page pour afficher le résultat.
      if (wasRunning && el.dataset.reload !== 'no') setTimeout(() => { location.href = j.redirect || location.pathname; }, 1200);
      return;
    }
  }
  document.querySelectorAll('[data-job-id]').forEach(follow);
  // Les boutons d'action se désactivent pendant l'envoi pour éviter les doubles clics.
  document.querySelectorAll('form[data-busy]').forEach((f) => f.addEventListener('submit', () => {
    const b = f.querySelector('button'); if (b) { b.disabled = true; b.textContent = f.dataset.busy; }
  }));
})();
