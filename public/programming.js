// Page « Programmation » : chaque ligne s'enregistre seule, et l'envoi attend que tout soit enregistré.
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const forms = [...document.querySelectorAll('.pg-row')];
  const timers = new Map(), saves = new Map(), failed = new Set();

  async function save(form) {
    clearTimeout(timers.get(form)); timers.delete(form);
    const state = form.querySelector('.pg-state'); state.textContent = 'Enregistrement…';
    try {
      const r = await fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form)) });
      if (r.redirected) throw new Error('Session expirée, rechargez la page.');
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      const li = (cls, list) => list.map((x) => `<li class="${cls}">${esc(x)}</li>`).join('');
      form.querySelector('.pg-checks').innerHTML = li('ko', j.draft) + li('mid', j.program) + li('', j.warn ? [j.warn] : []) || '<li class="ok">Prêt à programmer</li>';
      state.textContent = 'Enregistré'; failed.delete(form);
    } catch (e) { failed.add(form); state.textContent = `Non enregistré : ${e.message}`; }
  }
  // Les enregistrements d'une même ligne se suivent, pour que le dernier gagne.
  const queue = (form) => { const p = (saves.get(form) || Promise.resolve()).then(() => save(form)); saves.set(form, p); return p; };
  const later = (form) => { clearTimeout(timers.get(form)); timers.set(form, setTimeout(() => queue(form), 700)); };

  for (const form of forms) {
    const field = form.elements.asset_ids; const box = form.querySelector('.pg-thumbs'); const lib = form.querySelector('.pg-lib');
    const ids = () => field.value.split(',').filter(Boolean);
    const mark = () => lib.querySelectorAll('[data-id]').forEach((b) => b.classList.toggle('on', ids().includes(b.dataset.id)));
    const set = (next) => {
      field.value = next.join(',');
      box.replaceChildren(...next.map((id) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'pg-thumb'; b.dataset.id = id; b.title = 'Retirer';
        b.append(lib.querySelector(`[data-id="${id}"]`).firstElementChild.cloneNode(true)); return b; }));
      mark(); later(form);
    };
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) set(ids().filter((x) => x !== b.dataset.id)); });
    lib.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) set(ids().includes(b.dataset.id) ? ids().filter((x) => x !== b.dataset.id) : [...ids(), b.dataset.id]); });
    form.addEventListener('input', () => later(form));
    form.addEventListener('submit', (e) => { e.preventDefault(); queue(form); });
    mark();
  }

  const send = document.getElementById('pg-send'); if (!send) return;
  const boxes = [...document.querySelectorAll('input[name=ids][form=pg-send]')]; const all = document.getElementById('pg-all');
  const count = () => { const n = boxes.filter((b) => b.checked).length; document.getElementById('pg-n').textContent = n; all.checked = n === boxes.length; send.querySelectorAll('button').forEach((b) => { b.disabled = !n; }); };
  boxes.forEach((b) => b.addEventListener('change', count));
  all.addEventListener('change', () => { boxes.forEach((b) => { b.checked = all.checked; }); count(); });
  count();
  send.addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = e.submitter; if (!btn?.dataset.confirm || !confirm(btn.dataset.confirm)) return;
    send.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    await Promise.all(forms.map((f) => (timers.has(f) || failed.has(f) ? queue(f) : saves.get(f))));
    if (failed.size) { count(); [...failed][0].scrollIntoView({ block: 'center' }); return; }
    send.action = btn.formAction; send.submit();
  });
})();
