// Remplace les onclick/onchange/oninput/ontoggle inline (interdits par la CSP) :
// le HTML porte data-on-click="fn('a',1)" et ce fichier appelle window.fn avec les mêmes arguments.
// Syntaxe acceptée : instructions séparées par « ; », arguments = 'texte', nombre, event, this.open, null, true, false.
const ARG = /\s*(?:'([^']*)'|"([^"]*)"|(-?\d+(?:\.\d+)?)|(event|this\.open|null|true|false))\s*(,|$)/y;
function run(code, el, ev) {
  for (const st of code.split(';')) {
    const m = st.trim().match(/^([\w.$]+(?:\('[^']*'\)\.\w+)?)\((.*)\)$/);
    if (!m) { console.error('Gestionnaire non reconnu :', st); continue; }
    const args = []; ARG.lastIndex = 0; let a;
    while (ARG.lastIndex < m[2].length && (a = ARG.exec(m[2]))) {
      args.push(a[1] ?? a[2] ?? (a[3] !== undefined ? Number(a[3]) : { event: ev, 'this.open': el.open, null: null, true: true, false: false }[a[4]]));
      if (!a[5]) break;
    }
    if (m[1].startsWith('event.')) ev[m[1].slice(6)](...args);
    else if (m[1].startsWith('document.getElementById(')) { const t = m[1].match(/'([^']*)'\)\.(\w+)$/); document.getElementById(t[1])[t[2]](); }
    else window[m[1]]?.(...args);
  }
}
for (const type of ['click', 'change', 'input', 'toggle']) {
  document.addEventListener(type, ev => {
    // toggle ne remonte pas : seul l'élément visé compte ; les autres événements remontent comme un onclick inline
    for (let el = ev.target; el instanceof Element; el = type === 'toggle' ? null : el.parentElement) {
      const c = el.getAttribute('data-on-' + type);
      if (c) { run(c, el, ev); if (ev.cancelBubble) break; }
    }
  }, type === 'toggle');
}
