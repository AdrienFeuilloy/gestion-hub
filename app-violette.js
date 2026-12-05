import { initApp, hero, read, icon } from './ui/kit.js';
initApp('violette');
const pots = (read('violette_stocks', []) || []).reduce((n, s) => n + (Number(s.qty) || 0), 0);
const acts = document.getElementById('vActions');
hero(document.getElementById('hero'), {
  app: 'violette', title: 'Violette', sub: '‹ Accueil', subHref: './index.html',
  rings: [
    { label: 'Résumé', html: icon('violette', { size: 28 }), on: () => window.switchTab?.('summary') },
    { label: 'Stocks', value: pots, on: () => window.switchTab?.('stocks') },
    { label: 'Menus', html: '<b style="font-size:20px">📅</b>', on: () => window.switchTab?.('menus') },
  ],
  after: el => { const a = el.querySelector('.k-actions'); acts.style.display = ''; a.appendChild(acts); }
});
