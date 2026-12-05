import { Passerelle, PASSERELLE_VERSION } from './passerelle-budget.js';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = n => Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const fr = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR') : '';
const p = new Passerelle();
let last = null;
const row = (m, tag) => `<div class="card m"><div><b>${esc(m.libelle)}</b><small>${esc(m.tiers)} · ${esc(m.categorieBudget)}${m.recurrence ? ' · ' + esc(m.recurrence) : ''}</small><small>${m.statut === 'payee' ? 'Payé' : 'Prévu'} le ${fr(m.date)} · <code>${esc(m.key)}</code></small></div><div style="text-align:right"><b>${eur(m.montant)}</b><br><span class="pill">${tag}</span></div></div>`;
async function load() {
  $('#state').textContent = 'Chargement…';
  last = await p.aImporter();
  const { nouveaux, modifies, supprimes, toutes } = last;
  const prevu = toutes.filter(m => m.statut === 'prevue').reduce((s, m) => s + m.montant, 0);
  const paye = toutes.filter(m => m.statut === 'payee').reduce((s, m) => s + m.montant, 0);
  $('#state').innerHTML = `<b>${toutes.length}</b> mouvements issus de Paperasse · prévu <b>${eur(prevu)}</b> · payé <b>${eur(paye)}</b><br><span class="hint">Passerelle ${PASSERELLE_VERSION} · ${p.enLigne ? 'GitHub connecté' : 'mode local (cet appareil uniquement)'}</span>`;
  $('#out').innerHTML =
    `<h2>Nouveaux (${nouveaux.length})</h2>${nouveaux.map(m => row(m, 'nouveau')).join('') || '<p class="hint">—</p>'}` +
    `<h2>Modifiés (${modifies.length})</h2>${modifies.map(m => row(m, 'à mettre à jour')).join('') || '<p class="hint">—</p>'}` +
    `<h2>Supprimés côté Paperasse (${supprimes.length})</h2>${supprimes.map(s => `<div class="card"><code>${esc(s.key)}</code></div>`).join('') || '<p class="hint">—</p>'}`;
  $('#sim').disabled = !(nouveaux.length + modifies.length + supprimes.length);
}
$('#reload').onclick = load;
$('#json').onclick = () => { $('#out').innerHTML = `<h2>Ce que reçoit Budget</h2><pre>${esc(JSON.stringify(last, null, 2))}</pre>`; };
$('#sim').onclick = async () => {
  $('#sim').disabled = true;
  try {
    await p.confirmer([
      ...last.nouveaux.map(m => ({ key: m.key, budgetId: 'test-' + Math.random().toString(36).slice(2, 8) })),
      ...last.modifies.map(m => ({ key: m.key, budgetId: m.budgetId })),
      ...last.supprimes.map(s => ({ key: s.key, budgetId: s.budgetId, supprime: true })),
    ]);
  } catch (e) { alert('Erreur : ' + e.message); }
  load();
};
load();
