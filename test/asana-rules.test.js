import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTask, clientKey, exactBrand, suggestBrand, coveredUntil, dueFor, decide, isWorkday, workday, parisToday } from '../src/asana-rules.js';

test('reconnaît les tâches de production telles qu’elles sont nommées dans Asana', () => {
  assert.deepEqual(parseTask('🥂 LE BAÏA - Planning éditorial'), { client: 'LE BAÏA', stage: 'pe' });
  assert.deepEqual(parseTask('🦻OPTICODIO - Création posts + déclinaison stories'), { client: 'OPTICODIO', stage: 'creation' });
  assert.deepEqual(parseTask('🌇 PROMOFAR  - Programmation visuels'), { client: 'PROMOFAR', stage: 'programmation' });
  assert.deepEqual(parseTask('🕶 OPTIQUE DU ROCHER - Programmation posts/storys'), { client: 'OPTIQUE DU ROCHER', stage: 'programmation' });
  assert.deepEqual(parseTask('LOMA - Validation client'), { client: 'LOMA', stage: 'validation' });
  for (const n of ['Programmation Saint-Valentin et Flaire l’affaire', '[stoppé] Proposer un planning éditorial - Kalinas Perles', '📈🔄 REPORTING ELEC DIRECT - TRIMESTRIEL', '']) assert.equal(parseTask(n), null);
});

test('associe seulement un nom identique, propose les noms proches', () => {
  const brands = [{ blog_id: '1', label: 'Le Baïa' }, { blog_id: '2', label: 'Baïa Rooftop' }, { blog_id: '3', label: 'La Boutique du Bâton' }, { blog_id: '4', label: 'Beyti Kitchen' }];
  assert.equal(exactBrand('LE BAÏA', brands).blog_id, '1');
  assert.equal(exactBrand('BAÏA ROOFTOP', brands).blog_id, '2');
  assert.equal(exactBrand('LA BOUTIQUE DU BATON', brands).blog_id, '3');
  assert.equal(exactBrand('BEYTI', brands), null);
  assert.equal(suggestBrand('BEYTI', brands).blog_id, '4');
  assert.equal(suggestBrand('YCM', brands), null);
  assert.equal(exactBrand('LOMA', [{ label: 'Loma' }, { label: 'Le Loma' }]), null);
  assert.equal(clientKey("LA P'TITE FRANÇAISE"), clientKey('La P’tite Française'));
});

test('avance de programmation : s’arrête au premier vrai trou', () => {
  const t = '2026-12-23';
  assert.equal(coveredUntil(['2026-12-20', '2026-12-24', '2026-12-30', '2027-01-06', '2027-02-14'], t, 10), '2027-01-06');
  assert.equal(coveredUntil(['2027-02-14'], t, 10), null);
  assert.equal(coveredUntil([], t), null);
  assert.equal(coveredUntil([t], t), t);
});

test('jours ouvrés et fériés français', () => {
  for (const d of ['2026-12-25', '2027-01-01', '2027-03-29', '2027-05-06', '2027-05-17', '2027-01-02']) assert.equal(isWorkday(d), false, d);
  assert.equal(isWorkday('2026-12-24'), true);
  assert.equal(workday('2027-01-03'), '2026-12-31');
  assert.equal(dueFor('2027-01-31', 4), '2027-01-28');
  assert.equal(parisToday(new Date('2026-12-23T23:30:00Z')), '2026-12-24');
});

test('décision par tâche', () => {
  const today = '2026-12-23'; const base = { covered: '2027-01-31', lead: 4, today };
  assert.deepEqual(decide({ ...base, due: '2026-12-24' }), { status: 'decaler', target: '2027-01-28' });
  assert.equal(decide({ ...base, due: null }).status, 'decaler');
  assert.equal(decide({ ...base, due: '2027-01-28' }).status, 'ok');
  // Date changée à la main après notre écriture : respectée tant que la programmation n'a pas avancé.
  assert.equal(decide({ ...base, due: '2027-01-20', memo: { due_on: '2027-01-28', covered: '2027-01-31' } }).status, 'manuel');
  assert.equal(decide({ ...base, due: '2027-01-20', memo: { due_on: '2027-01-14', covered: '2027-01-17' } }).status, 'decaler');
  // Date idéale dépassée : on ne repousse pas un retard, on avance une tâche prévue trop tard.
  assert.equal(decide({ covered: '2026-12-30', lead: 21, today, due: '2026-12-18' }).status, 'retard');
  assert.deepEqual(decide({ covered: '2026-12-30', lead: 21, today, due: '2027-01-15' }), { status: 'decaler', target: '2026-12-23' });
  assert.equal(decide({ ...base, covered: null, due: '2026-12-18' }).status, 'vide');
  assert.equal(decide({ ...base, covered: undefined, due: '2026-12-18' }).status, 'inconnu');
});
