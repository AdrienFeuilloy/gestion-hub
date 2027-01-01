const $ = id => document.getElementById(id);
const CATS = ["Légume", "Féculent", "Légumineuse", "Protéine", "Fruit"];
const CAT_ICONS = { "Légume": "🥦", "Fruit": "🍎", "Féculent": "🥔", "Légumineuse": "🫘", "Protéine": "🥩" };
// La semaine des menus commence le samedi (remarque du 12/11)
const DAYS = [["saturday","Samedi"],["sunday","Dimanche"],["monday","Lundi"],["tuesday","Mardi"],["wednesday","Mercredi"],["thursday","Jeudi"],["friday","Vendredi"]];
const dayIdx = (d = new Date()) => (d.getDay() + 1) % 7; // samedi = 0
const SLOTS = { breakfast: "P'tit déj", lunch: "Déjeuner", snack: "Goûter", dinner: "Dîner" };
// Les légumineuses prennent la place du féculent : un repas a l'un ou l'autre, jamais les deux
const slotCat = c => normalize(c) === "legumineuse" ? "Féculent" : c;
const clash = (o, s) => normalize(slotCat(o.category)) === normalize(slotCat(s.category)) && normalize(o.category) !== normalize(s.category);
const SLOT_CATS = { breakfast: ["Fruit"], lunch: ["Légume","Féculent","Protéine"], snack: ["Fruit"], dinner: ["Légume","Féculent","Protéine"] };
const MONTHS_FULL = ["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"];
const MILESTONES = [0, 5, 6, 7, 8, 9, 10, 11, 12, 18, 36, 60];

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const pad = n => String(n).padStart(2, "0");
const normalize = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");

// Date de naissance lue dans le JSON (settings.birthDate, "AAAA-MM-JJ") : elle n'est plus écrite dans le code public
const BIRTH_RE = /^\d{4}-\d{2}-\d{2}$/;
const birth = () => { const [y, mo, d] = String(settings.birthDate || "").split("-").map(Number); return BIRTH_RE.test(settings.birthDate || "") ? new Date(y, mo - 1, d) : null; };
function getBabyAgeMonths() {
  const n = new Date(), B = birth();
  if (!B) return 0; // pas encore de date (avant la 1re synchro) : l'âge s'affiche « … »
  let m = (n.getFullYear() - B.getFullYear()) * 12 + n.getMonth() - B.getMonth();
  if (n.getDate() < B.getDate()) m--;
  return Math.max(0, m);
}

function parseCategory(rawVal) {
  const norm = normalize(rawVal);
  if (norm.includes("legumineuse")) return "Légumineuse";
  if (norm.includes("prot") || norm.includes("viande") || norm.includes("poisson") || norm.includes("oeuf") || norm.includes("crevette")) return "Protéine";
  if (norm.includes("fecul") || norm.includes("patate") || norm.includes("riz") || norm.includes("pate") || norm.includes("cereale") || norm.includes("ble") || norm.includes("pain")) return "Féculent";
  if (norm.includes("fruit")) return "Fruit";
  if (norm.includes("condiment")) return "Condiment"; // gardé en stock, jamais proposé dans les menus
  return "Légume";
}

const toMealItem = (entry, defaultPots = 1) => {
  if (typeof entry === "string") return { name: entry, qtyPots: defaultPots };
  if (entry && typeof entry === "object") {
    const o = { name: entry.name || "", qtyPots: Math.max(1, Number(entry.qtyPots) || defaultPots) };
    if (entry.id != null && entry.id !== "") o.id = String(entry.id);
    if (entry.taken) { o.taken = String(entry.taken); o.dPots = Math.max(0, Number(entry.dPots) || 0); } // repas pris : reste affiché, stock déjà retiré
    return o;
  }
  return null;
};
const emptyWeek = () => Object.fromEntries(DAYS.map(([k]) => [k, { breakfast: [], lunch: [], snack: [], dinner: [], fresh: [] }]));

const normPlans = p => {
  const w = emptyWeek();
  DAYS.forEach(([d]) => {
    Object.keys(w[d]).forEach(k => {
      const raw = p?.[d]?.[k];
      const a = Array.isArray(raw) ? raw : (raw && typeof raw === "object" ? Object.values(raw) : []);
      // « fresh » est une liste de noms (aliments forcés « à cuisiner frais »), les autres créneaux des objets {name, qtyPots}
      w[d][k] = k === "fresh"
        ? [...new Set(a.map(x => typeof x === "string" ? x : (x?.id != null ? String(x.id) : x?.name)).filter(Boolean))]
        : a.map(x => toMealItem(x)).filter(x => x && x.name);
    });
  });
  return w;
};

// ───────────── Données locales ─────────────
const LS = { stocks: "violette_stocks", menus: "violette_menus", settings: "violette_settings", meta: "violette_meta", hist: "violette_hist", gh: "violette_github" };
const PLAN_FIELDS = ["breakfast", "lunch", "snack", "dinner", "fresh"];
const TOMBSTONE_TTL = 120 * 864e5; // les suppressions sont mémorisées 120 jours

const normStocks = list => {
  const arr = Array.isArray(list) ? list : (list && typeof list === "object" ? Object.values(list) : []);
  return arr.filter(s => s && typeof s === "object" && s.name).map((s, i) => ({
    ...s,
    id: s.id ?? (Date.now() + i),
    category: parseCategory(s.category),
    qty: Math.max(0, Number(s.qty) || 0),
    frozen: !!s.frozen,
    extraData: s.extraData || {}
  }));
};
const normMeta = m => {
  const o = { planU: {}, settingsU: 0, deleted: {} };
  if (m && typeof m === "object") {
    if (m.planU && typeof m.planU === "object") Object.entries(m.planU).forEach(([k, v]) => { if (+v > 0) o.planU[k] = +v; });
    if (+m.settingsU > 0) o.settingsU = +m.settingsU;
    if (m.deleted && typeof m.deleted === "object") {
      const lim = Date.now() - TOMBSTONE_TTL;
      Object.entries(m.deleted).forEach(([k, v]) => { if (+v > lim) o.deleted[k] = +v; });
    }
  }
  return o;
};
const normData = d => {
  const st = normStocks(d?.stocks);
  return { stocks: st, plans: linkPlansWith(normPlans(d?.weeklyMealPlans || d?.plans), st), settings: normSettings(d?.settings), meta: normMeta(d?.meta), hist: normHist(d?.history || d?.hist) };
};
// Historique des repas pris : "AAAA-MM-JJ.créneau" → { u: date de modif, foods: [noms] } ; foods vide = repas annulé
const normHist = h => Object.fromEntries(Object.entries(h && typeof h === "object" ? h : {}).filter(([, v]) => v && Array.isArray(v.foods)));

let stocks = [], plans = emptyWeek(), meta = normMeta(null), hist = {};
let csvRawRows = [], csvHeaders = [];

const DEFAULT_TARGETS = () => ({ breakfast: { "Fruit": 100 }, lunch: { "Légume": 100, "Féculent": 50, "Protéine": 10 }, snack: { "Fruit": 100 }, dinner: { "Légume": 100, "Féculent": 50, "Protéine": 10 } });
const normSettings = x => {
  const d = { validatedAge: null, autoProtein: true, meals: { breakfast: false, lunch: true, snack: true, dinner: false }, targets: DEFAULT_TARGETS() };
  if (x && typeof x === "object") {
    if (x.autoProtein === false) d.autoProtein = false;
    if (x.meals && typeof x.meals === "object") Object.keys(d.meals).forEach(k => { if (typeof x.meals[k] === "boolean") d.meals[k] = x.meals[k]; });
    if (!Object.values(d.meals).some(Boolean)) d.meals.lunch = true;
    if (x.validatedAge != null && Number.isFinite(+x.validatedAge)) d.validatedAge = +x.validatedAge;
    if (BIRTH_RE.test(x.birthDate || "")) d.birthDate = x.birthDate;
    Object.keys(d.targets).forEach(sl => Object.keys(d.targets[sl]).forEach(c => { const v = x.targets?.[sl]?.[c]; if (v !== undefined && v !== "" && Number.isFinite(+v) && +v >= 0) d.targets[sl][c] = +v; }));
  }
  return d;
};
let settings = normSettings(null);

try {
  const rd = k => { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; };
  stocks = normStocks(rd(LS.stocks));
  plans = linkPlansWith(normPlans(rd(LS.menus)), stocks);
  settings = normSettings(rd(LS.settings));
  meta = normMeta(rd(LS.meta));
  hist = normHist(rd(LS.hist));
} catch (e) { console.warn("Données locales illisibles", e); }

function persistLocal() {
  try {
    localStorage.setItem(LS.stocks, JSON.stringify(stocks));
    localStorage.setItem(LS.menus, JSON.stringify(plans));
    localStorage.setItem(LS.settings, JSON.stringify(settings));
    localStorage.setItem(LS.meta, JSON.stringify(meta));
    localStorage.setItem(LS.hist, JSON.stringify(hist));
  } catch (e) {}
}

// ───────────── Suivi des modifications (pour fusionner entre appareils) ─────────────
// Chaque aliment, chaque repas (jour.créneau) et les réglages portent une date de modification.
// Les suppressions laissent une trace (meta.deleted) pour se propager aux autres appareils.
const stableStr = v => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x)) ? Object.keys(x).sort().reduce((o, key) => (o[key] = x[key], o), {}) : x);
const stripU = s => { const { _u, ...r } = s; return stableStr(r); };
const planKeys = () => DAYS.flatMap(([d]) => PLAN_FIELDS.map(f => d + "." + f));
const getPlan = (p, k) => { const [d, f] = k.split("."); return p?.[d]?.[f] || []; };
let snap = null;
function takeSnap() {
  snap = {
    stocks: new Map(stocks.map(s => [String(s.id), stripU(s)])),
    plans: new Map(planKeys().map(k => [k, stableStr(getPlan(plans, k))])),
    settings: stableStr(settings)
  };
}
function stampChanges() {
  if (!snap) { takeSnap(); return false; }
  const now = Date.now(), seen = new Set();
  let changed = false;
  stocks.forEach(s => {
    const id = String(s.id); seen.add(id);
    if (snap.stocks.get(id) !== stripU(s)) { s._u = now; delete meta.deleted[id]; changed = true; }
  });
  snap.stocks.forEach((_, id) => { if (!seen.has(id)) { meta.deleted[id] = now; changed = true; } });
  planKeys().forEach(k => { if (snap.plans.get(k) !== stableStr(getPlan(plans, k))) { meta.planU[k] = now; changed = true; } });
  if (snap.settings !== stableStr(settings)) { meta.settingsU = now; changed = true; }
  takeSnap();
  return changed;
}

const currentData = () => ({ stocks, plans, settings, meta, hist });
const canon = d => stableStr({ stocks: d.stocks, plans: d.plans, settings: d.settings, meta: d.meta, hist: d.hist });

// Fusion « le plus récent gagne », élément par élément (aliment, repas, réglages).
function mergeData(L, R) {
  const deleted = { ...R.meta.deleted };
  Object.entries(L.meta.deleted).forEach(([id, t]) => { if (!(deleted[id] >= t)) deleted[id] = t; });
  const byId = new Map();
  R.stocks.forEach(s => byId.set(String(s.id), s));
  L.stocks.forEach(s => { const id = String(s.id), r = byId.get(id); if (!r || (s._u || 0) > (r._u || 0)) byId.set(id, s); });
  const mStocks = [...byId.values()].filter(s => !(deleted[String(s.id)] >= (s._u || 0)));
  const mPlans = emptyWeek(), planU = {};
  planKeys().forEach(k => {
    const [d, f] = k.split(".");
    const lt = L.meta.planU[k] || 0, rt = R.meta.planU[k] || 0;
    mPlans[d][f] = JSON.parse(JSON.stringify(getPlan(lt > rt ? L.plans : R.plans, k)));
    if (Math.max(lt, rt)) planU[k] = Math.max(lt, rt);
  });
  const useL = (L.meta.settingsU || 0) > (R.meta.settingsU || 0);
  const mHist = { ...R.hist };
  Object.entries(L.hist).forEach(([k, v]) => { if (!(mHist[k]?.u >= v.u)) mHist[k] = v; });
  return {
    hist: JSON.parse(JSON.stringify(mHist)),
    stocks: JSON.parse(JSON.stringify(mStocks)),
    plans: mPlans,
    settings: normSettings({ ...(useL ? L.settings : R.settings), birthDate: (useL ? L.settings : R.settings).birthDate || L.settings.birthDate || R.settings.birthDate }),
    meta: { planU, settingsU: Math.max(L.meta.settingsU || 0, R.meta.settingsU || 0), deleted }
  };
}

function applyData(d) {
  stocks = d.stocks; plans = d.plans; settings = d.settings; meta = d.meta; hist = d.hist;
  linkPlanIds();
  persistLocal(); takeSnap(); renderAll();
}

function save() {
  const changed = stampChanges();
  persistLocal();
  if (changed) scheduleSync();
}

// ───────────── Synchronisation GitHub (API « contents ») ─────────────
const DEFAULT_GH_PATH = "JSON_VIOLETTE.json";
let gh = {};
try { gh = JSON.parse(localStorage.getItem(LS.gh) || "null") || {}; } catch (e) {}
// Réglages communs du hub (saisis une seule fois pour toutes les applis) : ils priment sur la copie de Violette
try { const hub = JSON.parse(localStorage.getItem("hub.github") || "null") || {}; for (const k of ["owner", "repo", "branch", "token"]) if (hub[k]) gh[k] = hub[k]; } catch (e) {}
const shareGH = () => { try { const hub = JSON.parse(localStorage.getItem("hub.github") || "null") || {}; localStorage.setItem("hub.github", JSON.stringify({ ...hub, owner: gh.owner || "", repo: gh.repo || "", branch: gh.branch || "main", token: gh.token || "" })); } catch (e) {} };
const ghCfg = () => ({ owner: (gh.owner || "").trim(), repo: (gh.repo || "").trim(), branch: (gh.branch || "main").trim(), path: (gh.path || DEFAULT_GH_PATH).trim().replace(/^\/+/, ""), token: (gh.token || "").trim() });
const ghReady = () => { const c = ghCfg(); return !!(c.owner && c.repo && c.token); };
const SYNC = { busy: false, again: false, timer: null, lastOk: 0, err: "", state: "off" };
try { SYNC.lastOk = +(localStorage.getItem("violette_lastsync") || 0); } catch (e) {}

const b64encode = str => { const b = new TextEncoder().encode(str); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
const b64decode = b64 => { const bin = atob(String(b64).replace(/\s/g, "")); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return new TextDecoder().decode(b); };

function ghHeaders(accept = "application/vnd.github+json", json = false) {
  const h = { "Accept": accept, "Authorization": "Bearer " + ghCfg().token, "X-GitHub-Api-Version": "2022-11-28" };
  if (json) h["Content-Type"] = "application/json";
  return h;
}
const ghContentsUrl = () => { const c = ghCfg(); return `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/${c.path.split("/").map(encodeURIComponent).join("/")}`; };

async function ghErr(res) {
  let detail = ""; try { detail = (await res.json()).message || ""; } catch (e) {}
  const map = { 401: "Jeton invalide ou expiré", 403: "Accès refusé : vérifie les droits du jeton (Contents : lecture et écriture) ou réessaie plus tard", 404: "Dépôt, branche ou fichier introuvable — ou jeton sans accès à ce dépôt" };
  const e = new Error((map[res.status] || "Erreur GitHub " + res.status) + (detail ? " (" + detail + ")" : ""));
  e.status = res.status;
  return e;
}

async function ghGet() {
  const c = ghCfg();
  const url = ghContentsUrl() + "?ref=" + encodeURIComponent(c.branch);
  const res = await fetch(url, { cache: "no-store", headers: ghHeaders() });
  if (res.status === 404) return { sha: null, data: null };
  if (!res.ok) throw await ghErr(res);
  const j = await res.json();
  let text = "";
  if (j.content && j.encoding === "base64") text = b64decode(j.content);
  else if (j.size > 0) { // fichier > 1 Mo : lecture brute
    const raw = await fetch(url, { cache: "no-store", headers: ghHeaders("application/vnd.github.raw+json") });
    if (!raw.ok) throw await ghErr(raw);
    text = await raw.text();
  }
  let data = null;
  if (text.trim()) { try { data = JSON.parse(text); } catch (e) { throw new Error("Le fichier de données sur GitHub n'est pas un JSON valide"); } }
  return { sha: j.sha, data };
}

async function ghPut(text, sha) {
  const c = ghCfg();
  const body = { message: `Données Violette · ${new Date().toLocaleString("fr-FR")}`, content: b64encode(text), branch: c.branch };
  if (sha) body.sha = sha;
  const res = await fetch(ghContentsUrl(), { method: "PUT", cache: "no-store", headers: ghHeaders(undefined, true), body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 422) return { conflict: true };
  if (!res.ok) throw await ghErr(res);
  const j = await res.json();
  return { sha: j.content?.sha };
}

const fileText = d => JSON.stringify({ app: "diversification-violette", schema: 2, savedAt: new Date().toISOString(), stocks: d.stocks, weeklyMealPlans: d.plans, settings: d.settings, meta: d.meta, history: d.hist }, null, 1);

function scheduleSync(delay = 2500) {
  if (!ghReady()) return;
  clearTimeout(SYNC.timer);
  SYNC.timer = setTimeout(syncNow, delay);
  if (!SYNC.busy) setSync("pending");
}

async function syncNow() {
  clearTimeout(SYNC.timer); SYNC.timer = null;
  if (!ghReady()) { setSync("off"); return; }
  if (!navigator.onLine) { setSync("offline"); return; }
  if (SYNC.busy) { SYNC.again = true; return; }
  SYNC.busy = true; setSync("busy");
  try {
    let done = false;
    for (let attempt = 0; attempt < 4 && !done; attempt++) {
      const remote = await ghGet();
      stampChanges();
      const L = normData(JSON.parse(JSON.stringify(currentData())));
      const R = remote.data ? normData(remote.data) : null;
      const M = R ? mergeData(L, R) : L;
      if (R && canon(M) !== canon(currentData())) applyData(M);
      if (R && canon(M) === canon(R)) { done = true; break; }
      const res = await ghPut(fileText(M), remote.sha);
      if (!res.conflict) done = true;
    }
    if (!done) throw new Error("Conflit persistant avec un autre appareil, nouvel essai plus tard");
    SYNC.lastOk = Date.now(); SYNC.err = "";
    try { localStorage.setItem("violette_lastsync", String(SYNC.lastOk)); } catch (e) {}
    setSync("ok");
  } catch (e) {
    SYNC.err = String(e?.message || e);
    setSync(navigator.onLine ? "err" : "offline");
  } finally {
    SYNC.busy = false;
    if (SYNC.again) { SYNC.again = false; scheduleSync(800); }
  }
}

function setSync(state) {
  SYNC.state = state;
  const b = $("syncBadge"); if (!b) return;
  const L = { off: "📴 Local", pending: "☁️ …", busy: "🔄 Synchro", ok: "☁️ GitHub", err: "⚠️ Synchro", offline: "📴 Hors ligne" };
  b.textContent = L[state] || L.off;
  b.classList.toggle("sync-on", state === "ok");
  b.classList.toggle("sync-busy", state === "busy" || state === "pending");
  b.classList.toggle("sync-err", state === "err");
}
const lastSyncTxt = () => SYNC.lastOk ? new Date(SYNC.lastOk).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "jamais";

window.checkSyncStatus = () => {
  if (!ghReady()) {
    if (confirm("📴 Mode local : les données restent sur cet appareil.\n\nConfigurer la synchronisation GitHub maintenant ?")) openSettings(true);
    return;
  }
  const c = ghCfg();
  const msg = SYNC.state === "err"
    ? `⚠️ La dernière synchronisation a échoué.\n\n${SYNC.err}\n\nDernière synchro réussie : ${lastSyncTxt()}\n\nRéessayer maintenant ?`
    : `☁️ Synchronisé avec GitHub (${c.owner}/${c.repo}).\nDernière synchro : ${lastSyncTxt()}\n\nSynchroniser maintenant ?`;
  if (confirm(msg)) syncNow();
};

function fillGitHubFields() {
  const c = ghCfg();
  $("ghOwner").value = c.owner; $("ghRepo").value = c.repo; $("ghBranch").value = gh.branch ? c.branch : ""; $("ghPath").value = gh.path ? c.path : ""; $("ghToken").value = c.token;
  $("ghInfo").textContent = ghReady() ? `Connecté à ${c.owner}/${c.repo} · dernière synchro : ${lastSyncTxt()}${SYNC.err ? " · ⚠️ " + SYNC.err : ""}` : "Non configuré : les données restent sur cet appareil.";
}

window.testGitHub = async function() {
  gh = { owner: $("ghOwner").value.trim(), repo: $("ghRepo").value.trim(), branch: $("ghBranch").value.trim() || "main", path: $("ghPath").value.trim() || DEFAULT_GH_PATH, token: $("ghToken").value.trim() };
  try { localStorage.setItem(LS.gh, JSON.stringify(gh)); } catch (e) {} shareGH();
  const info = $("ghInfo");
  if (!ghReady()) { info.textContent = "Renseigne au minimum le propriétaire, le dépôt et le jeton."; setSync("off"); return; }
  info.textContent = "Test en cours…";
  try {
    const c = ghCfg();
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}`, { cache: "no-store", headers: ghHeaders() });
    if (!res.ok) throw await ghErr(res);
    const repo = await res.json();
    if (repo.permissions && !repo.permissions.push) throw new Error("Le jeton peut lire ce dépôt mais pas y écrire (Contents : lecture et écriture requis)");
    const warn = repo.private ? "" : " ⚠️ Attention : ce dépôt est PUBLIC, tes données y seraient visibles par tous. Passe-le en privé.";
    await syncNow();
    if (SYNC.state === "err") throw new Error(SYNC.err);
    info.textContent = `✅ Connexion OK (${c.owner}/${c.repo}, branche ${c.branch}).${warn}`;
    toast("Synchronisation GitHub active ✔");
  } catch (e) {
    info.textContent = "❌ " + (e?.message || e);
    setSync("err"); SYNC.err = String(e?.message || e);
  }
};

window.disconnectGitHub = function() {
  if (!confirm("Retirer le jeton de cet appareil ? Les données restent ici et sur GitHub.")) return;
  gh = { ...gh, token: "" };
  try { localStorage.setItem(LS.gh, JSON.stringify(gh)); } catch (e) {} shareGH();
  setSync("off"); fillGitHubFields(); toast("Appareil déconnecté de GitHub");
};

// Remplace toutes les données par celles d'une source externe (import JSON, Firebase).
function replaceAllData(obj, label) {
  if (obj && !obj.stocks && obj.violette_data && typeof obj.violette_data === "object") obj = obj.violette_data; // export brut de la console Firebase
  const d = normData(obj);
  if (!d.stocks.length && !planKeys().some(k => getPlan(d.plans, k).length)) { alert("Aucune donnée exploitable trouvée."); return false; }
  const nMeals = planKeys().filter(k => !k.endsWith(".fresh") && getPlan(d.plans, k).length).length;
  if (!confirm(`${label} : ${d.stocks.length} aliment(s) et ${nMeals} repas planifié(s).\n\nCela remplace les données actuelles (${stocks.length} aliments) sur cet appareil${ghReady() ? " et sur GitHub" : ""}. Continuer ?`)) return false;
  stocks = d.stocks.map(s => { const { _u, ...r } = s; return r; });
  plans = d.plans;
  if (obj?.settings) settings = { ...d.settings, birthDate: d.settings.birthDate || settings.birthDate, meals: settings.meals, autoProtein: obj.settings.autoProtein === false ? false : settings.autoProtein };
  linkPlanIds();
  openAlts.clear();
  save(); renderAll();
  toast(`${label} : données importées ✔`);
  return true;
}

window.importFromFirebase = async function() {
  const url = prompt("Adresse de l'ancienne base Firebase :", "https://diversificationviolette-default-rtdb.europe-west1.firebasedatabase.app");
  if (!url) return;
  try {
    const res = await fetch(url.replace(/\/+$/, "") + "/violette_data.json", { cache: "no-store" });
    if (!res.ok) throw new Error("Réponse " + res.status + (res.status === 401 || res.status === 403 ? " (accès refusé par les règles Firebase)" : ""));
    const data = await res.json();
    if (!data) throw new Error("La base Firebase est vide");
    replaceAllData(data, "Firebase");
  } catch (e) { alert("Impossible de lire Firebase : " + (e?.message || e) + "\n\nAlternative : dans l'ancienne version, « Exporter JSON », puis « Importer JSON » ici."); }
};

function formatSeasonText(str) {
  if (!str) return "Toute l'année / Non spécifié";
  const m = String(str).trim().match(/^(\d{1,2})\s*[-/]\s*(\d{1,2})$/);
  if (m) {
    const start = parseInt(m[1], 10);
    const end = parseInt(m[2], 10);
    if (start >= 1 && start <= 12 && end >= 1 && end <= 12) {
      return `${MONTHS_FULL[start - 1]} à ${MONTHS_FULL[end - 1]}`;
    }
  }
  return str;
}

function isCurrentSeason(seasonStr) {
  if (!seasonStr) return true;
  const m = String(seasonStr).trim().match(/^(\d{1,2})\s*[-/]\s*(\d{1,2})$/);
  if (!m) return true;
  const start = parseInt(m[1], 10);
  const end = parseInt(m[2], 10);
  const currentMonth = new Date().getMonth() + 1;
  if (start <= end) return currentMonth >= start && currentMonth <= end;
  return currentMonth >= start || currentMonth <= end;
}

function extractAgeInMonths(val) {
  if (val === null || val === undefined) return 0;
  const match = String(val).match(/\d+/);
  return match ? parseInt(match[0], 10) : 0;
}

function formatBooleanCSV(val) {
  if (val === true || String(val).toLowerCase() === "true" || String(val) === "1") return "OUI";
  if (val === false || String(val).toLowerCase() === "false" || String(val) === "0") return "NON";
  return String(val || "").trim();
}

// Âge indiqué sur la fiche (colonne « Âge mois »)
function ficheAge(s) {
  const raw = s.ageMois ?? s.extraData?.Age_mois ?? s.extraData?.['Âge mois'] ?? 0;
  return extractAgeInMonths(raw);
}
// Âge réellement requis : le plus tardif entre la fiche et la frise (famille de l'aliment)
function getItemAgeReq(s) {
  return Math.max(ficheAge(s), famOf(s)?.from ?? 0);
}

// ───────── Frise de diversification (classeur « Diversification alimentaire Violette ») ─────────
// Âges en mois révolus. « to » = âge de fin (exclu). Les notes s'appliquent à partir de l'âge indiqué.
const FRISE_COLS = [[0,"0"],[5,"5"],[6,"6"],[7,"7"],[8,"8"],[9,"9"],[10,"10"],[11,"11"],[12,"12"],[18,"18"],[36,"3 ans"],[60,"5 ans"]];
const BIBLE = [
  { key: "lait1", label: "Lait 1er âge", from: 0, to: 6 },
  { key: "leg_pf", label: "Légumes cuits pauvres en fibres", ex: "carottes, haricots verts, courgette, brocoli, courges, blanc de poireaux, tomates, aubergines, betterave", from: 5, food: true },
  { key: "fruit_cuit", label: "Fruits cuits", from: 5, food: true },
  { key: "cereales", label: "Céréales infantiles pas complètes", from: 5, to: 36, food: true, notes: [[5, "Dans le biberon du soir (pour aider à faire ses nuits + limiter l'allergie au gluten)"], [6, "Facultatif car introduction des féculents"]] },
  { key: "lait2", label: "Lait 2e âge", from: 6, to: 12 },
  { key: "leg_cuit", label: "Autres légumes cuits", from: 5, food: true },
  { key: "coques", label: "Fruits à coque (mélange en pâte)", from: 6, to: 60, food: true, perWeek: 2, complement: true, notes: [[6, "1 cc 2 fois par semaine"]] },
  { key: "patates", label: "Patates", from: 6, food: true },
  { key: "feculents", label: "Riz, pâtes, semoule, blé, pain (pas complets)", from: 6, food: true },
  { key: "legumineuses", label: "Légumineuses", from: 7, food: true, perWeek: 2, notes: [[7, "2 fois par semaine"]] },
  { key: "viande", label: "Viandes, poissons, crevettes", from: 6, food: true, lunchOnly: true, notes: [[6, "10 g le midi"], [9, "20 g le midi"], [18, "30 g le midi"], [60, "50 g le midi"]] },
  { key: "oeuf", label: "Œufs cuits", from: 6, food: true, lunchOnly: true, notes: [[6, "¼ le midi"], [9, "½ le midi"], [18, "1 entier le midi"]] },
  { key: "yaourt", label: "Yaourt nature / fromage blanc (lait entier)", from: 9, food: true, notes: [[9, "Remplacer 1 biberon (sauf celui du matin) par un laitage"]] },
  { key: "laitage_inf", label: "Laitage infantile", from: 9, to: 60, food: true, notes: [[9, "Remplacer 1 biberon (sauf celui du matin) par un laitage, uniquement si peu de prise de biberons"]] },
  { key: "fromage_cuit", label: "Fromage cuit ou pasteurisé", from: 9, food: true, notes: [[9, "Remplacer 1 biberon (sauf celui du matin) par un laitage ; 1 ou 2 lamelles"]] },
  { key: "fruit_cru", label: "Fruits crus bien mûrs", from: 9, food: true },
  { key: "gras", label: "Beurre, crème, huile", from: 9, food: true, notes: [[9, "Début : huile végétale (noix, colza), 1 cc / 1 noisette"]] },
  { key: "leg_cru", label: "Légumes crus", from: 12, food: true },
  { key: "jus_dilue", label: "Jus de fruit dilué", from: 12, to: 36, notes: [[12, "½ verre par jour max"]] },
  { key: "lait3", label: "Lait de croissance / 3e âge", from: 12, to: 60, notes: [[12, "Entre 500 et 800 mL par jour"]] },
  { key: "complets", label: "Féculents complets", from: 12, food: true },
  { key: "poivre", label: "Poivre", from: 12 },
  { key: "sel", label: "Sel", from: 18 },
  { key: "charcuterie", label: "Chips, frites, charcuterie", from: 36, food: true },
  { key: "jus", label: "Jus de fruit", from: 36, notes: [[36, "1 verre par jour max"]] },
  { key: "oeuf_cru", label: "Œufs crus", from: 60, food: true },
  { key: "autres_fromages", label: "Autres fromages", from: 60, food: true }
];
const BIBLE_BY_KEY = Object.fromEntries(BIBLE.map(f => [f.key, f]));
const TEXTURES = [[5, "Mixé"], [9, "Écrasé"], [10, "Petits morceaux"], [12, "Gros morceaux"], [36, "Adulte"]];
const textureAt = age => (TEXTURES.filter(([a]) => a <= age).pop() || [0, "Lait uniquement"])[1];
const noteAt = (f, age) => (f.notes || []).filter(([a]) => a <= age).pop()?.[1] || "";
const proteinDose = (age = getBabyAgeMonths()) => age >= 60 ? 50 : age >= 18 ? 30 : age >= 9 ? 20 : age >= 6 ? 10 : 0;
const ageDate = m => { const B = birth(); if (!B) return "date inconnue"; const d = new Date(B.getFullYear(), B.getMonth() + m, B.getDate()); return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }); };

// Cru / cuit : une fiche par préparation (ex. « Kaki » cuit et « Kaki » cru)
const cookingOf = s => s.cooking || s.extraData?.["Crus ou cuits"] || s.extraData?.Crus_cuits || "";
const isRaw = s => /^cru/.test(normalize(cookingOf(s)));
const twinOf = s => stocks.find(o => String(o.id) !== String(s.id) && normalize(o.name) === normalize(s.name) && isRaw(o) !== isRaw(s));
const hasHomonym = s => stocks.some(o => String(o.id) !== String(s.id) && normalize(o.name) === normalize(s.name));
const dispName = s => s.name + (hasHomonym(s) ? (isRaw(s) ? " (cru)" : " (cuit)") : "");
const prepBadge = s => isRaw(s) ? `<span class="prep-tag raw">🥕 cru</span>` : "";

// Famille de la frise : choisie sur la fiche, sinon devinée (nom, catégorie, cru/cuit)
const PAUVRES_FIBRES = /carott|haricots? verts?|courgett|brocoli|courge|potimarron|butternut|potiron|blanc de poireau|poireaux? blancs?|tomat|aubergin|betterav/;
function guessFamily(s) {
  const n = normalize(s.name), cat = normalize(s.category), raw = isRaw(s);
  if (/noix|noisette|amande|cajou|pistache|cacahu|arachide|pecan|macadamia/.test(n) && !/coco|muscade/.test(n)) return "coques";
  if (/lentille|pois chiche|flageolet|haricots? (rouges?|blancs?|noirs?)|feve|legumineuse|pois casses?/.test(n)) return "legumineuses";
  if (/oeuf/.test(n)) return raw ? "oeuf_cru" : "oeuf";
  if (/yaourt|yogourt|fromage blanc|petit suisse/.test(n)) return "yaourt";
  if (/fromage|emmental|comte|gruyere|mozzarella|parmesan/.test(n)) return "fromage_cuit";
  if (/beurre|creme fraiche|huile/.test(n)) return "gras";
  if (/complet|integral/.test(n)) return "complets";
  if (cat === "legumineuse") return "legumineuses";
  if (cat === "proteine") return "viande";
  if (cat === "feculent") return /patate|pomme de terre/.test(n) ? "patates" : "feculents";
  if (cat === "fruit") return raw ? "fruit_cru" : "fruit_cuit";
  return raw ? "leg_cru" : (PAUVRES_FIBRES.test(n) ? "leg_pf" : "leg_cuit");
}
const famKey = s => (s.family && BIBLE_BY_KEY[s.family]) ? s.family : guessFamily(s);
const famOf = s => BIBLE_BY_KEY[famKey(s)];

// Repas reliés aux fiches par identifiant (le nom sert de secours pour les anciens menus)
function findStock(entry) {
  const it = toMealItem(entry); if (!it) return null;
  if (it.id != null) return stocks.find(s => String(s.id) === it.id) || null;
  const same = stocks.filter(s => s.name === it.name);
  return same.find(s => !isRaw(s)) || same[0] || null;
}
const isForced = (d, s) => (plans[d]?.fresh || []).some(x => x === String(s.id) || (x === s.name && !stocks.some(o => String(o.id) === x)));
// Relie les repas aux fiches (identifiant) ; règle déterministe pour que tous les appareils obtiennent le même résultat
function linkPlansWith(p, list) {
  // (autonome : appelée au chargement, avant la définition des autres utilitaires)
  const ALL_SLOT_KEYS = ["breakfast", "lunch", "snack", "dinner"];
  const raw = o => /^cru/.test(normalize(o.cooking || o.extraData?.["Crus ou cuits"] || o.extraData?.Crus_cuits || ""));
  const byId = new Map(list.map(o => [String(o.id), o]));
  const byName = n => { const same = list.filter(o => o.name === n); return same.find(o => !raw(o)) || same[0] || null; };
  DAYS.forEach(([d]) => {
    const day = p?.[d]; if (!day) return;
    ALL_SLOT_KEYS.forEach(sl => {
      day[sl] = (day[sl] || []).map(x => {
        const it = toMealItem(x); if (!it) return x;
        if (it.id == null) { const st = byName(it.name); if (st) return { ...it, id: String(st.id), name: st.name }; }
        return it;
      });
    });
    day.fresh = [...new Set((day.fresh || []).map(f => {
      if (byId.has(f)) return f;
      const it = ALL_SLOT_KEYS.flatMap(sl => day[sl] || []).find(x => x.name === f);
      return it?.id || f;
    }))];
  });
  return p;
}
const linkPlanIds = () => linkPlansWith(plans, stocks);


function getItemAllergies(s) {
  return s.allergies || s.extraData?.Allergies || "";
}

function toast(msg){
  const t = $("toast");
  if (!t) return;
  t.textContent = msg;
  t.className = "toast show";
  clearTimeout(t.timer);
  t.timer = setTimeout(() => t.className = "toast", 2400);
}

window.clearAllData = function() {
  if (!confirm("⚠️ Confirmation : vider TOUS les stocks et menus ?" + (ghReady() ? "\n\nLa remise à zéro sera aussi envoyée sur GitHub et les autres appareils (l'historique GitHub garde les anciennes versions)." : ""))) return;
  stocks = [];
  plans = emptyWeek();
  openAlts.clear();
  save();
  renderAll();
  toast("Tout a été réinitialisé 🧹");
};

window.switchTab = name => {
  document.querySelectorAll(".tab").forEach(e => e.classList.toggle("active", e.id === "tab-" + name));
  document.querySelectorAll(".nav-item").forEach(e => e.classList.toggle("active", e.dataset.tab === name));
  renderAll();
};

window.closeModal = id => {
  const el = $(id);
  if (el) el.classList.remove("active");
};

function freezeKey(s) {
  const v = String(s.freezeDate || s.extraData?.Date_congel || "").trim();
  let m = v.match(/^(\d{4})-(\d{1,2})/);
  if (m) return +m[1] * 100 + +m[2];
  m = v.match(/(\d{1,2})[\/-](\d{2,4})$/);
  if (m) { const y = +m[2] < 100 ? 2000 + +m[2] : +m[2]; return y * 100 + +m[1]; }
  return 999999;
}

function getSmartSortedStock(items) {
  return [...(items || stocks)].sort((a, b) => {
    if (!!a.frozen !== !!b.frozen) return a.frozen ? -1 : 1;
    if (a.frozen) { const d = freezeKey(a) - freezeKey(b); if (d) return d; }
    return String(a.lastUsed || "").localeCompare(String(b.lastUsed || ""));
  });
}

window.renderStocks = function() {
  const sInput = $("fSearch");
  const cSelect = $("fCat");
  const sSelect = $("fSort");
  
  const q = normalize(sInput ? sInput.value : "");
  const catSel = normalize(cSelect ? cSelect.value : "");
  const sort = sSelect ? sSelect.value : "smart";
  const prepSel = $("fPrep")?.value || "";
  const babyAge = getBabyAgeMonths();

  const restrictedList = stocks.filter(s => {
    const ageReq = getItemAgeReq(s);
    const allergies = getItemAllergies(s);
    const hasAllergy = allergies.trim() !== "" && !["aucune","non","aucun"].includes(normalize(allergies));
    const ageNotReached = ageReq > babyAge;
    return hasAllergy || ageNotReached || toFill(s);
  });

  const restBox = $("restrictedStockList");
  if (restBox) {
    if (!restrictedList.length) {
      restBox.innerHTML = `<p class="muted" style="font-size:0.78rem">Aucun aliment restreint actuellement 👍</p>`;
    } else {
      restBox.innerHTML = restrictedList.map(s => {
        const ageReq = getItemAgeReq(s);
        const allergies = getItemAllergies(s);
        const ageNotReached = ageReq > babyAge;
        const fam = famOf(s), byFrise = fam && fam.from > ficheAge(s) && fam.from === ageReq;
        return `
          <div class="list-line" data-act="edit" data-id="${esc(s.id)}" style="cursor:pointer">
            <div>
              <b>${esc(dispName(s))}</b> <span class="badge-cat">${esc(s.category)}</span> ${prepBadge(s)}
              <div style="font-size:0.7rem;color:var(--bad)">
                ${toFill(s) ? "📝 Fiche à compléter (âge minimum, catégorie…)" : ""}
                ${!toFill(s) && ageNotReached ? `⚠️ À partir de ${ageReq} mois, le ${ageDate(ageReq)}${byFrise ? ` (frise : ${esc(fam.label)})` : ""}` : ''}
                ${allergies.trim() && !["aucune","non","aucun"].includes(normalize(allergies)) ? ` 🚨 Risque: ${esc(allergies)}` : ''}
              </div>
            </div>
            <button class="btn btn-soft sm">Voir</button>
          </div>`;
      }).join("");
    }
  }

  const allowedStocks = stocks.filter(s => {
    const ageReq = getItemAgeReq(s);
    const allergies = getItemAllergies(s);
    const hasAllergy = allergies.trim() !== "" && !["aucune","non","aucun"].includes(normalize(allergies));
    const ageNotReached = ageReq > babyAge;
    return !hasAllergy && !ageNotReached && !toFill(s);
  });

  let list = allowedStocks.filter(s => {
    const matchName = normalize(s.name).includes(q);
    const sCatNorm = normalize(s.category);
    const matchCat = !catSel || sCatNorm === catSel;
    const matchPrep = !prepSel || (prepSel === "cru") === isRaw(s);
    return matchName && matchCat && matchPrep;
  });

  if (sort === "name") {
    list.sort((a,b) => String(a.name).localeCompare(String(b.name),"fr"));
  } else if (sort === "qty") {
    list.sort((a,b) => (Number(a.qty)||0)-(Number(b.qty)||0));
  } else if (sort === "last" || sort === "oldest") {
    // jamais mangé = tout à la fin (récent d'abord) ou tout au début (pas mangé depuis longtemps)
    const t = s => s.lastUsed ? Date.parse(s.lastUsed) || 0 : null;
    list.sort((a, b) => { const A = t(a), B = t(b); if (A === B) return String(a.name).localeCompare(String(b.name), "fr"); if (A === null) return sort === "last" ? 1 : -1; if (B === null) return sort === "last" ? -1 : 1; return sort === "last" ? B - A : A - B; });
  } else {
    list = getSmartSortedStock(list);
  }

  const box = $("stockList");
  if (!box) return;
  if (!list.length) { box.innerHTML = '<p class="muted" style="text-align:center;padding:16px">Aucun aliment autorisé ne correspond à votre recherche.</p>'; return; }
  
  box.innerHTML = `<table class="stock-table">
    <thead>
      <tr>
        <th>Aliment</th>
        <th>État</th>
        <th>Saison</th>
        <th style="text-align:center">Stock</th>
      </tr>
    </thead>
    <tbody>
      ${list.map(s => `
        <tr class="stock-row ${(Number(s.qty)||0) === 0 ? "empty" : ""}" data-act="edit" data-id="${esc(s.id)}">
          <td>
            <strong>${esc(dispName(s))}</strong>
            <div><span class="badge-cat">${esc(s.category||"Autre")}</span></div>
          </td>
          <td><span class="${s.frozen ? "badge-frozen" : "badge-fresh"}">${s.frozen ? "❄️ Congelé" : "🌱 Frais"}</span><br><button class="prep-btn ${isRaw(s) ? "raw" : ""}" data-act="prep" data-id="${esc(s.id)}" title="Passer en ${isRaw(s) ? "cuit" : "cru"}">${isRaw(s) ? "🥕 Cru" : "🔥 Cuit"} ⇄</button></td>
          <td><span style="font-size:.75rem;font-weight:700;color:var(--acc)">${formatSeasonText((s.season||s.extraData?.Saison))}</span></td>
          <td style="text-align:center" data-act="">
            <div class="qty-group" style="justify-content:center">
              <button class="q-btn" aria-label="Retirer un pot" data-act="minus" data-id="${esc(s.id)}">−</button>
              <b style="min-width:20px;text-align:center">${Number(s.qty)||0}</b>
              <button class="q-btn" aria-label="Ajouter un pot" data-act="plus" data-id="${esc(s.id)}">+</button>
            </div>
          </td>
        </tr>
      `).join("")}
    </tbody>
  </table>`;
};

window.renderSummary = function() {
  renderMonthAlert();
  const total = stocks.reduce((n,s) => n + (Number(s.qty)||0), 0);
  if ($("stats")) {
    $("stats").innerHTML = `<span class="tag">Total pots : <b>${total}</b></span><span class="tag">Aliments : <b>${stocks.length}</b></span>`;
  }

  const babyAge = getBabyAgeMonths();
  if ($("babyAge")) {
    $("babyAge").textContent = birth() ? `${babyAge} mois` : "…";
  }

  renderReperes(babyAge);

  const nextBox = $("nextDiscoveries");
  if (nextBox) {
    const line = s => `<div class="list-line" data-act="edit" data-id="${esc(s.id)}" style="cursor:pointer">
        <span><b>${esc(dispName(s))}</b> (${esc(s.category)}) ${prepBadge(s)}</span>
        <span class="tag">${qtyOf(s) > 0 ? potsTxt(qtyOf(s)) : "À préparer"}</span></div>`;
    const notTasted = stocks.filter(s => isAllowed(s) && !/^oui/.test(normalize(s.tasted || s.extraData?.["Goutés"] || "")));
    const futureAges = [...new Set(stocks.map(getItemAgeReq).filter(a => a > babyAge))].sort((x, y) => x - y);
    const next = futureAges[0];
    const upcoming = next != null ? stocks.filter(s => getItemAgeReq(s) === next) : [];
    let html = "";
    if (notTasted.length) html += `<div style="font-weight:800;font-size:0.85rem;color:var(--acc);margin-bottom:6px">Déjà autorisés, pas encore goûtés (${notTasted.length})</div>${notTasted.map(line).join("")}`;
    if (upcoming.length) html += `<div style="font-weight:800;font-size:0.85rem;color:var(--ok);margin:${notTasted.length ? 12 : 0}px 0 6px">À partir de ${next} mois (${ageDate(next)})</div>${upcoming.map(line).join("")}`;
    nextBox.innerHTML = html || `<p class="muted">Rien de nouveau à découvrir dans le stock pour l'instant.</p>`;
  }

  const preparedStocks = stocks.filter(s => (Number(s.qty)||0) > 0 || s.frozen);
  const totalPreparedPots = preparedStocks.reduce((sum, s) => sum + (Number(s.qty)||0), 0);

  const catReports = CATS.map(c => {
    const items = stocks.filter(s => normalize(s.category) === normalize(c));
    const totalPots = items.reduce((sum, s) => sum + (Number(s.qty)||0), 0);
    const zeroStock = items.filter(s => (Number(s.qty)||0) === 0).length;
    return `
      <div class="list-line">
        <span><b>${c}s</b> (${items.length} réf.)</span>
        <span><b>${totalPots}</b> pots préparés <small class="muted">(${zeroStock} épuisé(s))</small></span>
      </div>`;
  }).join("");

  if ($("globalStockReport")) {
    $("globalStockReport").innerHTML = `
      <div style="background:var(--bg);padding:12px;border-radius:12px;text-align:center;border:1px solid var(--acc-soft);margin-bottom:10px">
        <div style="font-size:1.3rem;font-weight:800;color:var(--acc)">${totalPreparedPots} pots au total</div>
      </div>
      ${catReports}
    `;
  }
};

function renderReperes(age) {
  const box = $("reperes"); if (!box) return;
  const now = BIBLE.filter(f => f.from <= age && (f.to == null || age < f.to));
  const nowNotes = now.map(f => [f, noteAt(f, age)]).filter(([, n]) => n);
  const steps = [...new Set([...BIBLE.flatMap(f => [f.from, ...(f.notes || []).map(([a]) => a), ...(f.to ? [f.to] : [])]), ...TEXTURES.map(([a]) => a)])].filter(a => a > age).sort((x, y) => x - y).slice(0, 3);
  const stepHtml = m => {
    const starts = BIBLE.filter(f => f.from === m);
    const changes = BIBLE.filter(f => f.from < m && (f.notes || []).some(([a]) => a === m) && (f.to == null || m < f.to));
    const ends = BIBLE.filter(f => f.to === m);
    const tex = TEXTURES.find(([a]) => a === m);
    const unlocked = stocks.filter(s => getItemAgeReq(s) === m);
    const li = [
      ...(tex ? [`Texture : <b>${tex[1]}</b>`] : []),
      ...starts.map(f => `Début : <b>${esc(f.label)}</b>${noteAt(f, m) ? ` (${esc(noteAt(f, m))})` : ""}`),
      ...changes.map(f => `${esc(f.label)} : <b>${esc(noteAt(f, m))}</b>`),
      ...ends.map(f => `Fin : ${esc(f.label)}`),
      ...(unlocked.length ? [`Dans ton stock : ${unlocked.map(s => esc(dispName(s))).join(", ")}`] : [])
    ];
    return `<div class="rep-step"><b>${m < 36 ? m + " mois" : m / 12 + " ans"} · ${ageDate(m)}</b><ul>${li.map(x => `<li>${x}</li>`).join("")}</ul></div>`;
  };
  const cellAge = i => FRISE_COLS[i][0], cellEnd = i => FRISE_COLS[i + 1]?.[0] ?? Infinity;
  const nowCol = FRISE_COLS.reduce((k, [a], i) => a <= age ? i : k, 0);
  const table = `<table class="frise"><thead><tr><th>Mois révolus</th>${FRISE_COLS.map(([, l], i) => `<th class="${i === nowCol ? "now" : ""}">${l}</th>`).join("")}</tr></thead><tbody>
    ${BIBLE.map(f => `<tr><td title="${esc(f.ex || "")}">${esc(f.label)}</td>${FRISE_COLS.map((c, i) => {
      const on = cellAge(i) >= f.from && (f.to == null || cellAge(i) < f.to), start = on && f.from >= cellAge(i) && f.from < cellEnd(i);
      const n = on ? (f.notes || []).find(([a]) => a >= cellAge(i) && a < cellEnd(i))?.[1] : "";
      return `<td class="${on ? (start ? "start" : "on") : ""} ${i === nowCol ? "now" : ""} ${n ? "note" : ""}" ${n ? `title="${esc(n)}"` : ""}>${n ? "ⓘ" : ""}</td>`;
    }).join("")}</tr>`).join("")}
    <tr><td>Texture</td>${FRISE_COLS.map((c, i) => { const t = TEXTURES.find(([a]) => a === cellAge(i)); return `<td class="${i === nowCol ? "now" : ""}">${t ? esc(t[1]) : ""}</td>`; }).join("")}</tr>
    </tbody></table>`;
  box.innerHTML = `
    <div class="rep-now"><span class="tag">👶 ${age} mois</span><span class="tag">🥄 Texture : ${textureAt(age)}</span><span class="tag">🥩 Protéines : ${proteinDose(age)} g le midi</span></div>
    <details><summary style="font-weight:700;font-size:.85rem;cursor:pointer">✅ Autorisé maintenant (${now.length})</summary>
      <ul class="rep-list">${now.map(f => `<li><b>${esc(f.label)}</b>${noteAt(f, age) ? ` : ${esc(noteAt(f, age))}` : ""}${f.ex ? `<br><small class="muted">${esc(f.ex)}</small>` : ""}</li>`).join("")}</ul></details>
    ${nowNotes.length ? "" : ""}
    <div style="font-weight:800;font-size:.85rem;margin-top:10px">⏭️ Prochaines étapes</div>
    ${steps.map(stepHtml).join("")}
    <details style="margin-top:6px"><summary style="font-weight:700;font-size:.85rem;cursor:pointer">🗓️ Frise complète</summary>
      <p class="muted" style="margin:6px 0 0">Violet foncé : début ; ⓘ : consigne (toucher ou survoler). La colonne encadrée est l'âge actuel.</p>
      <div class="frise-wrap">${table}</div></details>`;
}

const ALL_SLOTS = ["breakfast","lunch","snack","dinner"];
const visibleSlots = () => { const v = ALL_SLOTS.filter(k => settings.meals?.[k]); return v.length ? v : ["lunch"]; };
const seasonOf = s => s.season || s.extraData?.Saison || "";
// Fiche ajoutée sans ses infos (âge vide) : jamais proposée tant qu'elle n'est pas complétée
const toFill = s => s.ageMois === "";
const isAllowed = s => {
  if (toFill(s)) return false;
  const a = getItemAllergies(s).trim();
  const risk = a !== "" && !["aucune","non","aucun"].includes(normalize(a));
  return !risk && getItemAgeReq(s) <= getBabyAgeMonths();
};
function daysSince(iso) {
  if (!iso) return null;
  const d = new Date(iso + "T00:00:00");
  return isNaN(d) ? null : Math.max(0, Math.floor((Date.now() - d) / 864e5));
}
const lastTxt = d => d === null ? "jamais mangé" : d === 0 ? "aujourd'hui" : `il y a ${d} j`;
function qtyOf(s) { return Math.max(0, Number(s.qty) || 0); }
const todayISO = () => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };

const unitOf = s => Math.max(1, Number(s.poidsUnitaire) || 10);
// Protéines « selon la frise » : uniquement le midi, dose selon l'âge (10 g, puis 20 g à 9 mois…)
const autoProt = () => settings.autoProtein !== false;
const needG = (slot, c, cat = slotCat(c)) => (cat === "Protéine" && autoProt()) ? (slot === "lunch" ? proteinDose() : 0) : Math.max(0, Number(settings.targets?.[slot]?.[cat]) || 0);
function defaultPotsFor(slot, s) { 
  const need = needG(slot, s.category), unit = unitOf(s); 
  return need > 0 ? Math.max(1, Math.round(need / unit)) : 1; 
}
const potsTxt = n => `${n} pot${n > 1 ? "s" : ""}`;
const fmtG = (g, unit) => `${Math.round(g)}g (${potsTxt(Math.ceil(g / unit - 1e-9))})`;
const stockTxt = s => `${qtyOf(s) * unitOf(s)}g (${potsTxt(qtyOf(s))})`;
const goalTxt = slot => (SLOT_CATS[slot] || []).map(c => `${CAT_ICONS[c] || ""} ${needG(slot, c)}g`).join(" · ");

function mealInfo(d, slot, s, qtyPots = 1) {
  const need = famOf(s)?.complement ? 0 : needG(slot, s.category), unit = unitOf(s), stockG = qtyOf(s) * unit;
  const forced = isForced(d, s);
  const plannedG = qtyPots * unit;
  let cook = 0;
  if (need > 0) cook = stockG < plannedG ? plannedG - stockG : (forced ? plannedG : 0);
  return { need, unit, stockG, forced, cook, fromStock: need > 0 ? Math.min(stockG, plannedG) : 0 };
}
const freshIn = (d, slot, entry) => { 
  const item = toMealItem(entry);
  const s = findStock(item);
  return !!s && mealInfo(d, slot, s, item.qtyPots).cook > 0; 
};
function pruneFresh() {
  DAYS.forEach(([d]) => { 
    const p = plans[d]; if (!p) return; 
    p.fresh = (p.fresh || []).filter(f => ALL_SLOTS.some(sl => (p[sl] || []).some(x => { const st = findStock(x); return st && (String(st.id) === f || st.name === f); })));
  });
}
function weekCounts() {
  const m = new Map();
  DAYS.forEach(([d]) => ALL_SLOTS.forEach(sl => (plans[d]?.[sl] || []).forEach(x => {
    const st = findStock(x); if (!st) return;
    m.set(String(st.id), (m.get(String(st.id)) || 0) + 1);
  })));
  return m;
}
function weekDates() {
  const t = new Date(), mon = new Date(t.getFullYear(), t.getMonth(), t.getDate() - dayIdx(t)); // premier jour = samedi
  return DAYS.map((_, i) => { const x = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; });
}

// Tout aliment : 2 fois par semaine au plus (cru et cuit comptent ensemble) ; légumes et fruits : jamais deux jours de suite
const isVeg = cat => ["legume", "fruit"].includes(normalize(cat));
const sameFood = s => stocks.filter(o => normalize(o.name) === normalize(s.name));
const foodCount = (cnt, s) => sameFood(s).reduce((n, o) => n + (cnt?.get(String(o.id)) || 0), 0);
const isoOf = (iso, delta) => { const t = new Date(iso + "T00:00:00"); t.setDate(t.getDate() + delta); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
// Jours (0 = samedi) où chaque aliment est prévu cette semaine, par nom
function planDays() {
  const m = new Map();
  DAYS.forEach(([d], di) => ALL_SLOTS.forEach(sl => (plans[d]?.[sl] || []).forEach(x => {
    const st = findStock(x); if (!st) return;
    const k = normalize(st.name); if (!m.has(k)) m.set(k, new Set()); m.get(k).add(di);
  })));
  return m;
}
// Tous les choux (chou-fleur, chou rouge…) forment une seule famille : un par jour, jamais deux jours de suite
const isChou = s => /\bchou/.test(normalize(s.name));
const CHOU = "fam:chou";
// Prévu ou mangé la veille ou le lendemain du jour di ?
function nextToDay(s, di, days, dates) {
  const chou = isChou(s), same = chou ? stocks.filter(isChou) : sameFood(s);
  const near = [...new Set(same.map(o => normalize(o.name)))].some(k => { const set = days?.get(k); return set && (set.has(di - 1) || set.has(di + 1)); });
  if (near) return true;
  const before = isoOf(dates[di], -1);
  return same.some(o => o.lastUsed === before || o.lastUsed === dates[di]);
}
// Date du dernier repas, prévu (cette semaine) ou pris, en comptant cru et cuit ensemble
const lastOf = (s, vl) => sameFood(s).map(o => vl?.get(String(o.id)) ?? (o.lastUsed || "")).sort().pop() || "";

function candidatesFor(cat, slot, ctx = {}) {
  const { rem, vl, cnt, used, relax, di, days, dates, wantG, kind } = ctx, need = needG(slot, cat), veg = isVeg(cat);
  const normal = [], fresh = [], reserve = [], partial = [];
  stocks.filter(s => isAllowed(s) && normalize(slotCat(s.category)) === normalize(cat) && (!kind || normalize(s.category) === normalize(kind))).forEach(s => {
    const fam = famOf(s), id = String(s.id);
    if (fam?.complement) return;                                         // fruits à coque : complément (1 cc), pas une portion
    if (fam?.lunchOnly && autoProt() && slot !== "lunch") return;         // viande, poisson, œuf : le midi selon la frise
    if (used?.has(id) || used?.has("n:" + normalize(s.name)) || (isChou(s) && used?.has(CHOU))) return;
    if (foodCount(cnt, s) >= 2) return;                                   // tout aliment (légume, fruit, féculent, protéine) : 2 fois par semaine au plus
    if (veg && di != null && dates && nextToDay(s, di, days, dates)) return;
    if (fam?.perWeek && cnt && famCount(cnt, fam.key) >= fam.perWeek) return; // ex. légumineuses 2 fois / semaine
    const r = rem?.has(id) ? rem.get(id) : qtyOf(s);
    const P = wantG ? Math.max(1, Math.ceil(wantG / unitOf(s) - 1e-9)) : defaultPotsFor(slot, s);
    const it = { s, r, P, last: veg ? lastOf(s, vl) : vl?.get(id) ?? (s.lastUsed || ""), days: daysSince(s.lastUsed) };
    const season = relax || isCurrentSeason(seasonOf(s));
    if (r >= P) normal.push(it);
    else if (veg) { if (r > 0) partial.push(it); if (season) fresh.push(it); } // congelé : proposé même hors saison, complété si besoin
    else if (season) fresh.push(it);
  });
  const byPrio = veg
    ? (a, b) => String(a.last).localeCompare(String(b.last)) || (b.s.frozen ? 1 : 0) - (a.s.frozen ? 1 : 0) || freezeKey(a.s) - freezeKey(b.s)
    : (a, b) => (b.s.frozen ? 1 : 0) - (a.s.frozen ? 1 : 0) || (a.s.frozen ? freezeKey(a.s) - freezeKey(b.s) : 0) || String(a.last).localeCompare(String(b.last));
  normal.sort(byPrio); reserve.sort(byPrio);
  const stock = veg ? [...normal, ...partial].sort(byPrio) : normal;
  fresh.sort((a, b) => String(a.last).localeCompare(String(b.last)) || a.r - b.r);
  return { normal: stock, fresh, reserve };
}

const famCount = (cnt, key) => stocks.reduce((n, o) => n + (famKey(o) === key ? (cnt.get(String(o.id)) || 0) : 0), 0);
const usedSet = items => { const u = new Set(); items.forEach(x => { const st = findStock(x); if (st) { u.add(String(st.id)); u.add("n:" + normalize(st.name)); if (isChou(st)) u.add(CHOU); } }); return u; };

let openAlts = new Set();
window.toggleAlt = (k, o) => { o ? openAlts.add(k) : openAlts.delete(k); };

window.adjustMealItemQty = function(d, slot, idx, delta) {
  const entry = plans[d]?.[slot]?.[idx]; if (!entry) return;
  const item = toMealItem(entry);
  item.qtyPots = Math.max(1, (item.qtyPots || 1) + delta);
  plans[d][slot][idx] = item;
  save();
  renderMenus();
};

function renderItemRow(d, slot, idx, entry) {
  const item = toMealItem(entry);
  const s = findStock(item);
  if (item.taken) return `<div class="mi taken" style="opacity:.6"><span class="mi-name"><b>${esc(s ? dispName(s) : item.name)}</b> <span class="tag ok">pris</span><small>${item.dPots ? `${potsTxt(item.dPots)} retiré${item.dPots > 1 ? "s" : ""} du stock` : "cuisiné frais"} · stock restant : ${s ? potsTxt(qtyOf(s)) : "?"}</small></span></div>`;
  const rm = `<button class="q-btn" data-on-click="removeItem('${d}','${slot}',${idx})" aria-label="Retirer du repas">×</button>`;
  if (!s) return `<div class="mi"><span class="mi-name">${esc(item.name)} <span class="tag warn">introuvable</span></span>${rm}</div>`;
  
  const n = qtyOf(s), mi = mealInfo(d, slot, s, item.qtyPots), days = daysSince(s.lastUsed);
  const badge = mi.cook > 0
    ? `<span class="fresh-flag">🍳 À CUISINER</span>`
    : (s.frozen ? `<span class="badge-frozen">❄️ ${esc(s.freezeDate || "congelé")}</span>` : `<span class="badge-fresh">🌱 frais</span>`);
  const compl = famOf(s)?.complement;
  let line;
  if (compl) line = `➕ Complément : ${esc(noteAt(famOf(s), getBabyAgeMonths()) || "1 cc")} (frise)`;
  else if (!mi.need) line = `Stock : ${stockTxt(s)}`;
  else if (mi.stockG < item.qtyPots * mi.unit) line = `Stock : ${stockTxt(s)} | <span class="cook">🍳 À cuisiner : ${fmtG(mi.cook, mi.unit)}</span>`;
  else if (mi.forced) line = `Stock : ${stockTxt(s)} | <span class="cook">🍳 À cuisiner frais : ${fmtG(mi.cook, mi.unit)}</span> <span class="muted">(le plat frais du jour)</span>`;
  else line = `Stock total : ${potsTxt(n)} · portion ${potsTxt(item.qtyPots)}`;

  return `<div class="mi">
    <span class="mi-name" data-act="edit" data-id="${esc(s.id)}" title="Ouvrir la fiche aliment">
      <b>${esc(dispName(s))}</b> ${prepBadge(s)} ${badge}
      <small>${line}</small>
      <small>${lastTxt(days)}</small>
      ${["fruit", "legume"].includes(normalize(s.category)) ? `<span><button class="prep-swap" data-on-click="event.stopPropagation();swapPrep('${d}','${slot}',${idx})" title="Servir ${isRaw(s) ? "cuit" : "cru"} à la place">⇄ servir ${isRaw(s) ? "cuit" : "cru"}</button></span>` : ""}
    </span>
    <div style="display:${compl ? "none" : "flex"};align-items:center;gap:4px;margin-right:4px">
      <small style="font-size:0.75rem;font-weight:600;color:var(--muted)">Portion:</small>
      <div class="qty-group">
        <button class="q-btn" data-on-click="adjustMealItemQty('${d}','${slot}',${idx},-1)">−</button>
        <b>${item.qtyPots}</b>
        <button class="q-btn" data-on-click="adjustMealItemQty('${d}','${slot}',${idx},1)">+</button>
      </div>
    </div>
    ${rm}</div>`;
}

function renderAlts(d, slot) {
  const key = d + "-" + slot;
  const cnt = weekCounts(), used = usedSet(plans[d][slot] || []);
  const blocks = (SLOT_CATS[slot] || []).map(cat => {
    const { normal, fresh } = candidatesFor(cat, slot, { cnt, used, di: DAYS.findIndex(([x]) => x === d), days: planDays(), dates: weekDates() });
    const alts = [...normal.slice(0, 3).map(c => ({ ...c, cook: false })), ...fresh.slice(0, 2).map(c => ({ ...c, cook: true }))];
    if (!alts.length) return "";
    return `<div class="alt-cat">${CAT_ICONS[cat] || ""} ${cat}</div><div class="alt-list">${alts.map(c => {
      const st = c.cook ? "🍳 À cuisiner" : (c.s.frozen ? "❄️ " + esc(c.s.freezeDate || "congelé") : "🌱 frais");
      return `<span class="alt ${c.cook ? "fresh" : ""}">
        <button data-act="swap" data-d="${d}" data-slot="${slot}" data-id="${esc(c.s.id)}" title="Remplace ${cat} dans ce repas"><b>${esc(dispName(c.s))}</b><small>${st} · Stock ${stockTxt(c.s)} · ${lastTxt(c.days)}</small></button>
        <button data-act="add" data-d="${d}" data-slot="${slot}" data-id="${esc(c.s.id)}" title="Ajouter en mélange" aria-label="Ajouter en plus">+</button></span>`;
    }).join("")}</div>`;
  }).join("");
  return blocks ? `<details class="alts" ${openAlts.has(key) ? "open" : ""} data-on-toggle="toggleAlt('${key}',this.open)"><summary>Autres propositions</summary>${blocks}<p class="muted" style="margin-top:6px">Toucher un aliment le remplace dans sa catégorie, « + » l'ajoute en mélange.</p></details>` : "";
}

let openDays = new Set([DAYS[dayIdx()][0]]);
window.toggleDay = (d, o) => { o ? openDays.add(d) : openDays.delete(d); };
window.openDay = function(d) {
  openDays.add(d);
  renderMenus();
  $("day-" + d)?.scrollIntoView({ behavior: "smooth", block: "start" });
};

function ovCell(d, slot) {
  const arr = plans[d][slot] || [];
  if (!arr.length) return '<span class="ov-empty">—</span>';
  return arr.map(x => { 
    const item = toMealItem(x), st = findStock(item);
    const f = freshIn(d, slot, item); 
    const potsInfo = st && famOf(st)?.complement ? " (1 cc)" : item.qtyPots > 1 ? ` (${item.qtyPots} pots)` : '';
    return `<span class="ov-i ${f ? "fresh" : ""}">${f ? "🍳 " : ""}${esc(st ? dispName(st) : item.name)}${potsInfo}</span>`; 
  }).join("");
}

window.renderMenus = function() {
  const planner = $("planner"), ov = $("overview");
  if (!planner || !ov) return;
  const slots = ALL_SLOTS.filter(k => visibleSlots().includes(k));
  const todayIdx = dayIdx();
  const mt = $("mealToggles");
  if (mt) mt.innerHTML = `<span class="lbl">Repas affichés :</span>${ALL_SLOTS.map(k => `<button class="mt-btn" aria-pressed="${slots.includes(k)}" data-on-click="toggleMealSlot('${k}')">${SLOTS[k]}</button>`).join("")}`;
  DAYS.forEach(([d]) => { if (!plans[d]) plans[d] = { breakfast: [], lunch: [], snack: [], dinner: [], fresh: [] }; });
  pruneFresh();

  const countFresh = (d) => slots.reduce((m, k) => m + (plans[d][k] || []).filter(x => !x.taken && freshIn(d, k, x)).length, 0);
  const filled = DAYS.reduce((n, [d]) => n + slots.filter(k => (plans[d][k] || []).length).length, 0);
  const fresh = DAYS.reduce((n, [d]) => n + countFresh(d), 0);

  ov.innerHTML = `<div class="ov-head"><b>Vue de la semaine</b><span class="muted">${filled}/${DAYS.length * slots.length} repas planifiés · ${fresh ? `<b class="ov-fresh">🍳 ${fresh} à cuisiner</b>` : "rien à cuisiner"}</span></div>
    <div class="ov-wrap"><table class="ov"><thead><tr><th></th>${slots.map(k => `<th>${SLOTS[k]}</th>`).join("")}</tr></thead><tbody>
    ${DAYS.map(([d, name], di) => `<tr class="${di === todayIdx ? "today" : ""}"><th scope="row"><button class="ov-day" data-on-click="openDay('${d}')" aria-label="Ouvrir ${name}">${name.slice(0, 3)}.</button></th>
      ${slots.map(k => `<td><button class="ov-cell" data-on-click="openDay('${d}')">${ovCell(d, k)}</button></td>`).join("")}</tr>`).join("")}
    </tbody></table></div>`;

  planner.innerHTML = DAYS.map(([dKey, dName], di) => {
    const done = slots.filter(k => (plans[dKey][k] || []).length).length, fr = countFresh(dKey);
    return `<details class="day ${di === todayIdx ? "today" : ""}" id="day-${dKey}" ${openDays.has(dKey) ? "open" : ""} data-on-toggle="toggleDay('${dKey}',this.open)">
      <summary class="day-sum"><span class="day-name">${dName}${di === todayIdx ? "<em>aujourd'hui</em>" : ""}</span><span class="day-badges"><span class="tag">${done}/${slots.length} repas</span>${fr ? `<span class="fresh-flag">🍳 ${fr}</span>` : ""}</span></summary>
      <div class="meals">${slots.map(slot => {
        const arr = plans[dKey][slot] || [];
        return `<div class="slot"><div class="slot-head"><span class="slot-name">${SLOTS[slot]}</span><span style="display:flex;gap:6px">${arr.length ? (arr.every(x => x.taken) ? `<span class="tag ok">✓ Pris</span><button class="btn btn-gray sm" data-on-click="undoMeal('${dKey}','${slot}')" title="Annuler : remettre les pots en stock">↶</button>` : `<button class="btn btn-primary sm" data-on-click="consumeMeal('${dKey}','${slot}')">✓ Repas pris</button>`) + `<button class="btn btn-gray sm" data-on-click="dropMeal('${dKey}','${slot}')" title="Retirer de la vue sans toucher au stock">🗑</button>` : ""}<button class="btn btn-soft sm" data-on-click="openBuilder('${dKey}','${slot}')">Modifier</button></span></div>
          <div class="goal">Objectif : ${goalTxt(slot)}</div>
          ${arr.length ? arr.map((x, i) => renderItemRow(dKey, slot, i, x)).join("") : '<span class="add-hint">Repas vide</span>'}
          ${arr.length && arr.every(x => x.taken) ? '' : renderAlts(dKey, slot)}</div>`;
      }).join("")}</div></details>`;
  }).join("");
};

function slotAdd(d, slot, id, replace) {
  const s = stocks.find(x => String(x.id) === String(id));
  if (!s) return;
  if ((slot === "lunch" || slot === "dinner") && normalize(s.category) === "fruit") { toast("Les fruits sont réservés au goûter et au petit-déjeuner"); return; }
  
  let arr = (plans[d][slot] || []).map(x => toMealItem(x)).filter(x => findStock(x) !== s);
  arr = arr.filter(x => { const o = findStock(x); return !o || !(clash(o, s) || (replace && normalize(o.category) === normalize(s.category))); });
  
  const newItem = { id: String(s.id), name: s.name, qtyPots: defaultPotsFor(slot, s) };
  plans[d][slot] = [...arr, newItem];
  save(); renderMenus();
}
window.swapAlt = (d, slot, id) => slotAdd(d, slot, id, true);
window.addAlt = (d, slot, id) => slotAdd(d, slot, id, false);

// Date réelle du jour planifié dans la semaine en cours (samedi → vendredi) : un repas coché en retard reste à son jour
const histKey = (d, slot) => { const t = new Date(); t.setDate(t.getDate() - dayIdx() + DAYS.findIndex(([k]) => k === d)); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}.${slot}`; };
window.consumeMeal = function(d, slot) {
  const items = plans[d][slot] || [];
  if (!items.length) return;
  const iso = todayISO();
  items.forEach(entry => {
    const item = toMealItem(entry);
    const s = findStock(item);
    if (!s) return;
    // Un aliment « à cuisiner frais » (forcé) ne consomme pas le stock ; sinon on retire au plus ce qui existe.
    const mi = mealInfo(d, slot, s, item.qtyPots);
    const potsToDeduct = mi.forced ? 0 : Math.min(qtyOf(s), Math.max(1, Number(item.qtyPots) || 1));
    s.qty = qtyOf(s) - potsToDeduct;
    s.lastUsed = iso;
    entry.__d = potsToDeduct;
  });
  // Le repas reste visible dans la semaine, marqué « pris » (remarque du 16/11) : on garde la vue d'ensemble
  plans[d][slot] = items.map(e => { const it = toMealItem(e); if (!it) return e; it.taken = iso; it.dPots = e.__d || 0; return it; });
  hist[histKey(d, slot)] = { u: Date.now(), foods: plans[d][slot].map(it => { const s = findStock(it); return s ? dispName(s) : it.name; }) };
  save(); renderAll();
  toast("Repas pris : stocks et dates mis à jour ✔");
};
// Annuler « repas pris » : les pots retirés reviennent dans le stock
window.undoMeal = function(d, slot) {
  if ((plans[d][slot] || []).some(e => e.taken)) hist[histKey(d, slot)] = { u: Date.now(), foods: [] };
  (plans[d][slot] || []).forEach(e => { const it = toMealItem(e), s = findStock(it); if (s && e.dPots) s.qty = qtyOf(s) + e.dPots; });
  plans[d][slot] = (plans[d][slot] || []).map(e => { const it = toMealItem(e); delete it.taken; delete it.dPots; return it; });
  save(); renderAll(); toast("Repas remis à prendre, stock rétabli");
};
// Retirer le repas de la vue, sans toucher au stock
window.dropMeal = function(d, slot) {
  const arr = plans[d][slot] || [];
  if (!arr.length) return;
  if (!arr.every(e => e.taken) && !confirm("Retirer ce repas de la semaine sans le compter comme pris (le stock ne bouge pas) ?")) return;
  plans[d][slot] = []; pruneFresh(); save(); renderMenus(); toast("Repas retiré de la vue");
};
window.removeItem = (d, slot, i) => { plans[d][slot].splice(i, 1); save(); renderMenus(); };

// Afficher / masquer un repas (enregistré et synchronisé : à activer dès que le p'tit déj ou le dîner démarrent)
window.toggleMealSlot = function(k) {
  const v = visibleSlots();
  if (v.includes(k) && v.length === 1) { toast("Au moins un repas doit rester affiché"); return; }
  settings.meals = { ...(settings.meals || {}), [k]: !v.includes(k) };
  ALL_SLOTS.forEach(x => { if (typeof settings.meals[x] !== "boolean") settings.meals[x] = v.includes(x); });
  save(); renderMenus();
  toast(`${SLOTS[k]} ${settings.meals[k] ? "affiché" : "masqué"}`);
};

// Cru ⇄ cuit sur une fiche (onglet Stocks)
function setPrep(s, raw) {
  const swap = { fruit_cru: "fruit_cuit", fruit_cuit: "fruit_cru", leg_cru: "leg_cuit", leg_cuit: "leg_cru", leg_pf: "leg_cru", oeuf: "oeuf_cru", oeuf_cru: "oeuf" };
  if (s.family && swap[s.family] && isRaw(s) !== raw) s.family = swap[s.family];
  s.cooking = raw ? "Crus" : "Cuits";
  if (s.extraData && "Crus ou cuits" in s.extraData) s.extraData["Crus ou cuits"] = s.cooking;
}
window.togglePrep = function(id) {
  const s = stocks.find(x => String(x.id) === String(id)); if (!s) return;
  const before = { cooking: s.cooking, family: s.family, extra: s.extraData?.["Crus ou cuits"] };
  setPrep(s, !isRaw(s));
  save(); renderAll();
  const msg = `« ${s.name} » passe en ${isRaw(s) ? "cru" : "cuit"}${isAllowed(s) ? "" : ` (autorisé à partir de ${getItemAgeReq(s)} mois)`}`;
  showUndo(msg, () => {
    s.cooking = before.cooking; if (before.family === undefined) delete s.family; else s.family = before.family;
    if (before.extra !== undefined) s.extraData["Crus ou cuits"] = before.extra;
    save(); renderAll();
  });
};

// Cru ⇄ cuit dans un repas : bascule vers la fiche jumelle (la crée au besoin)
window.swapPrep = function(d, slot, idx) {
  const item = toMealItem(plans[d]?.[slot]?.[idx]); const s = item && findStock(item); if (!s) return;
  const wantRaw = !isRaw(s);
  let t = twinOf(s), created = false;
  if (!t) {
    if (!confirm(`Il n'y a pas encore de fiche « ${s.name} » ${wantRaw ? "crue" : "cuite"}.\n\nLa créer (stock 0, à préparer frais) et l'utiliser dans ce repas ?`)) return;
    const { _u, family, ...base } = s;
    t = { ...JSON.parse(JSON.stringify(base)), id: Date.now(), qty: 0, frozen: false, freezeDate: "", lastUsed: "" };
    if (t.extraData) { t.extraData["Nombre restant"] = ""; t.extraData["Petits pots congels"] = "NON"; t.extraData["Date congel"] = ""; }
    setPrep(t, wantRaw);
    stocks.push(t); created = true;
  }
  if (!isAllowed(t)) {
    save(); renderAll();
    toast(`« ${dispName(t)} » n'est pas encore autorisé : à partir de ${getItemAgeReq(t)} mois (${ageDate(getItemAgeReq(t))})${created ? ". Fiche créée." : ""}`);
    return;
  }
  plans[d][slot][idx] = { id: String(t.id), name: t.name, qtyPots: item.qtyPots };
  plans[d].fresh = (plans[d].fresh || []).filter(f => f !== String(s.id));
  save(); renderAll();
  toast(`${SLOTS[slot]} : ${dispName(t)}${created ? " (nouvelle fiche)" : ""}`);
};

window.adjustQty = function(id, delta) {
  const st = stocks.find(s => s.id == id);
  if (!st) return;
  st.qty = Math.max(0, (Number(st.qty)||0) + delta);
  save();
  renderAll();
};

window.renderAll = function() {
  renderStocks();
  renderSummary();
  renderMenus();
  renderHist();
};
function renderHist() {
  const days = {};
  Object.entries(hist).forEach(([k, v]) => { const [d, slot] = k.split("."); if (v.foods.length) (days[d] ??= {})[slot] = v.foods.join(", "); });
  const fmt = d => new Date(d + "T12:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("histTable").innerHTML = `<thead><tr><th>Jour</th>${ALL_SLOTS.map(k => `<th>${SLOTS[k]}</th>`).join("")}</tr></thead><tbody>${Object.keys(days).sort().reverse().map(d => `<tr><td>${fmt(d)}</td>${ALL_SLOTS.map(k => `<td>${esc(days[d][k] || "")}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="5">Aucun repas pris pour l'instant.</td></tr>`}</tbody>`;
}

let currentEditId = null;
window.openStockEditor = function(id) {
  currentEditId = id;
  const st = stocks.find(s => s.id == id);
  $("eDelete").style.display = st ? "" : "none";
  $("stockModalTitle").textContent = st ? "Modifier Fiche Aliment" : "Ajouter un Aliment";
  $("eName").value = st ? st.name : "";
  $("eCat").value = st ? st.category : "Légume";
  $("eQty").value = st ? (st.qty || 0) : 1;
  $("eUnit").value = st ? unitOf(st) : 10;
  $("eFrozen").checked = st ? !!st.frozen : true;
  $("eFreezeDate").value = st ? (st.freezeDate || st.extraData?.Date_congel || "") : "";
  $("eLast").value = st ? (st.lastUsed || "") : "";
  $("eAgeMois").value = st && !toFill(st) ? ficheAge(st) : "";
  $("eCooking").value = st && isRaw(st) ? "Crus" : "Cuits";
  $("eFamily").dataset.chosen = st?.family && BIBLE_BY_KEY[st.family] ? st.family : "";
  $("eGoute").value = st ? (st.tasted || st.extraData?.['Goûté'] || "") : "";
  $("eAime").value = st ? (st.liked || st.extraData?.['Aimé'] || "") : "";
  $("eAllergies").value = st ? getItemAllergies(st) : "";
  $("eSeason").value = st ? (st.season || st.extraData?.['Saison'] || "") : "";
  $("eRemark").value = st ? (st.remark || st.extraData?.['Remarques'] || "") : "";
  updateSeasonPreview();
  updateFamilyInfo(true);
  $("stockModal").classList.add("active");
};

window.saveStockEditor = function() {
  const name = $("eName").value.trim();
  if (!name) { alert("Le nom est obligatoire"); return; }
  const data = {
    id: stocks.find(x => String(x.id) === String(currentEditId))?.id ?? Date.now(),
    name,
    category: parseCategory($("eCat").value),
    qty: Math.max(0, parseInt($("eQty").value) || 0),
    poidsUnitaire: Math.max(1, parseFloat($("eUnit").value) || 10),
    frozen: $("eFrozen").checked,
    freezeDate: $("eFreezeDate").value,
    lastUsed: $("eLast").value,
    ageMois: parseInt($("eAgeMois").value) || 0,
    cooking: $("eCooking").value,
    tasted: $("eGoute").value,
    liked: $("eAime").value,
    allergies: $("eAllergies").value,
    season: $("eSeason").value,
    remark: $("eRemark").value,
    extraData: stocks.find(x => x.id == currentEditId)?.extraData || {}
  };
  const fam = $("eFamily").value;
  if (fam) data.family = fam;
  if (data.extraData && "Crus ou cuits" in data.extraData) data.extraData["Crus ou cuits"] = data.cooking;
  if (currentEditId) {
    const idx = stocks.findIndex(s => s.id == currentEditId);
    if (idx >= 0) { stocks[idx] = { ...stocks[idx], ...data }; if (!fam) delete stocks[idx].family; }
    else stocks.push(data);
  } else {
    stocks.push(data);
  }
  save();
  closeModal('stockModal');
  renderAll();
  toast("Fiche enregistrée ✔");
};

window.deleteStock = function() {
  if (!currentEditId) return;
  if (!confirm("Supprimer cet aliment ?")) return;
  stocks = stocks.filter(s => s.id != currentEditId);
  save();
  closeModal('stockModal');
  renderAll();
  toast("Aliment supprimé");
};

// Famille de la frise dans l'éditeur : « Auto » suit le nom, la catégorie et la préparation
window.updateFamilyInfo = function(init) {
  const sel = $("eFamily"); if (!sel) return;
  const draft = { name: $("eName").value, category: parseCategory($("eCat").value), cooking: $("eCooking").value, ageMois: $("eAgeMois").value };
  const chosen = init === true ? sel.dataset.chosen : sel.value;
  const auto = BIBLE_BY_KEY[guessFamily(draft)];
  sel.innerHTML = `<option value="">Auto : ${esc(auto.label)}</option>` + BIBLE.filter(f => f.food).map(f => `<option value="${f.key}">${esc(f.label)} (dès ${f.from < 36 ? f.from + " mois" : f.from / 12 + " ans"})</option>`).join("");
  sel.value = chosen || "";
  const fam = BIBLE_BY_KEY[sel.value] || auto, fa = extractAgeInMonths(draft.ageMois), eff = Math.max(fa, fam.from);
  $("eFamilyInfo").innerHTML = `Âge retenu : <b>${eff} mois</b> (${ageDate(eff)})${fam.from > fa ? ` : la frise impose ${fam.from} mois pour « ${esc(fam.label)} »` : ""}${noteAt(fam, Math.max(eff, getBabyAgeMonths())) ? `<br>Consigne : ${esc(noteAt(fam, Math.max(eff, getBabyAgeMonths())))}` : ""}`;
};

window.updateSeasonPreview = function() {
  const val = $("eSeason").value;
  const p = $("seasonPreview");
  if (p) p.textContent = formatSeasonText(val);
};

const sanitizeKey = k => String(k ?? "").replace(/[.#$\/\[\]]/g, "_").trim();
function parseCSVText(t) {
  t = String(t).replace(/^\uFEFF/, "");
  const first = t.split(/\r?\n/, 1)[0];
  const del = [",", ";", "\t"].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let r = [], v = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; }
    else if (c === '"') q = true;
    else if (c === del) { r.push(v); v = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; r.push(v); v = ""; if (r.some(x => x.trim())) rows.push(r); r = []; }
    else v += c;
  }
  r.push(v); if (r.some(x => x.trim())) rows.push(r);
  return rows;
}

const CSV_RULES = {
  mapName: h => /\bnom\b|aliment|legume/.test(h),
  mapCat: h => /^type$|categ/.test(h),
  mapQty: h => /nombre|restant|quant|qty|stock/.test(h),
  mapFrozen: h => /congel/.test(h) && !/date/.test(h),
  mapFreezeDate: h => /date/.test(h) && /congel/.test(h),
  mapAge: h => /\bage\b/.test(h),
  mapCooking: h => /crus|cuit/.test(h),
  mapTasted: h => /gout|test/.test(h),
  mapLiked: h => /aime|avis/.test(h),
  mapAllergies: h => /allerg/.test(h)
};

function loadCSVText(text) {
  const rows = parseCSVText(text);
  if (rows.length < 2) { alert("CSV invalide"); return; }
  csvHeaders = rows[0].map(h => h.trim());
  csvRawRows = rows.slice(1).map(r => r.map(val => String(val ?? "").trim()));
  const hn = csvHeaders.map(normalize);
  Object.entries(CSV_RULES).forEach(([id, rule]) => {
    const sel = $(id);
    if (!sel) return;
    sel.innerHTML = `<option value="-1">— Ignorer —</option>` + csvHeaders.map((h, i) => `<option value="${i}">${esc(h)}</option>`).join("");
    const found = hn.findIndex(rule);
    sel.value = found >= 0 ? found : (id === "mapName" ? 0 : -1);
  });
  const mode0 = document.querySelector('input[name="csvMode"][value="replace"]'); if (mode0) mode0.checked = true;
  if ($("mapName")) $("mapName").onchange = updateCsvMode;
  updateCsvMode();
  $("csvMappingModal").classList.add("active");
}

window.handleCSVSelect = function(e) {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = evt => loadCSVText(evt.target.result);
  r.readAsText(f);
  e.target.value = "";
};

window.updateCsvMode = function() {
  const mode = document.querySelector('input[name="csvMode"]:checked')?.value || "replace";
  const box = $("csvDupBox");
  if (!box) return;
  box.hidden = mode !== "merge";
  if (mode === "merge") {
    const iName = parseInt($("mapName").value);
    const have = new Set(stocks.map(x => normalize(x.name)));
    const dups = csvRawRows.filter(r => iName >= 0 && have.has(normalize(r[iName] || ""))).length;
    $("csvDupInfo").textContent = dups ? `${dups} doublon(s) détecté(s) sur ${csvRawRows.length} lignes. Que faire des quantités ?` : "Aucun doublon détecté : tous les aliments seront ajoutés.";
  }
};

window.confirmCSVImport = function() {
  const ix = id => parseInt($(id).value);
  const [iName, iCat, iQty, iFrozen, iFreezeDate, iAge, iCooking, iTasted, iLiked, iAllergies] =
    ["mapName","mapCat","mapQty","mapFrozen","mapFreezeDate","mapAge","mapCooking","mapTasted","mapLiked","mapAllergies"].map(ix);
  const col = (row, i) => i >= 0 ? String(row[i] ?? "").trim() : "";
  const hn = csvHeaders.map(normalize);
  const iSeason = hn.findIndex(h => h.startsWith("saison"));
  const iRemark = hn.findIndex(h => h.startsWith("remarque"));
  const mode = document.querySelector('input[name="csvMode"]:checked')?.value || "replace";
  const dup = document.querySelector('input[name="csvDup"]:checked')?.value || "sum";

  const incoming = csvRawRows.filter(row => col(row, iName)).map((row, idx) => {
    const extra = {};
    csvHeaders.forEach((h, i) => { extra[sanitizeKey(h) || ("col_" + i)] = row[i] || ""; });
    return {
      id: Date.now() + idx,
      name: col(row, iName),
      category: col(row, iCat) ? parseCategory(col(row, iCat)) : null,
      qty: Math.max(0, parseInt(col(row, iQty)) || 0),
      frozen: /^(oui|vrai|true|1|x)$/i.test(col(row, iFrozen)),
      freezeDate: col(row, iFreezeDate),
      ageMois: extractAgeInMonths(col(row, iAge)),
      cooking: col(row, iCooking), tasted: formatBooleanCSV(col(row, iTasted)), liked: col(row, iLiked), allergies: col(row, iAllergies),
      season: col(row, iSeason), remark: col(row, iRemark),
      extraData: extra
    };
  });
  if (!incoming.length) { alert("Aucun aliment à importer (colonne du nom vide ?)."); return; }

  if (mode === "replace") {
    if (stocks.length && !confirm(`Écrasement complet : les ${stocks.length} aliments actuels seront remplacés par les ${incoming.length} du fichier (dates de dernier repas comprises). Continuer ?`)) return;
    stocks = incoming.map(n => ({ ...n, category: n.category || "Légume" }));
    toast(`Import CSV réussi : ${stocks.length} aliments ✔`);
  } else {
    let added = 0, updated = 0;
    incoming.forEach(n => {
      const old = stocks.find(x => normalize(x.name) === normalize(n.name));
      if (!old) { stocks.push({ ...n, category: n.category || "Légume" }); added++; return; }
      if (n.category) old.category = n.category;
      if (n.ageMois) old.ageMois = n.ageMois;
      ["season", "allergies", "cooking", "tasted", "liked", "remark"].forEach(f => { if (n[f] !== "") old[f] = n[f]; });
      old.extraData = { ...(old.extraData || {}), ...n.extraData };
      if (dup === "sum") {
        old.qty = qtyOf(old) + n.qty;
        old.frozen = !!old.frozen || n.frozen;
        if (n.frozen && n.freezeDate && (!old.freezeDate || freezeKey(n) < freezeKey(old))) old.freezeDate = n.freezeDate;
      } else {
        old.qty = n.qty; old.frozen = n.frozen; old.freezeDate = n.freezeDate;
      }
      updated++;
    });
    toast(`Fusion : ${added} ajouté(s), ${updated} mis à jour ✔`);
  }
  save();
  closeModal('csvMappingModal');
  renderAll();
};

let builderDay = null, builderSlot = null, builderStepIdx = 0, currentBuilderSelection = [];
window.openBuilder = function(dayKey, slotKey) {
  builderDay = dayKey;
  builderSlot = slotKey || "lunch";
  builderStepIdx = 0;
  currentBuilderSelection = (plans[builderDay]?.[builderSlot] || []).map(x => { const it = toMealItem(x), st = findStock(it); return st ? { id: String(st.id), name: st.name, qtyPots: it.qtyPots } : it; });
  $("builderModal").classList.add("active");
  renderBuilderStep();
};

window.renderBuilderStep = function() {
  const cats = SLOT_CATS[builderSlot] || ["Légume"];
  const currentCat = cats[builderStepIdx] || cats[0];
  $("stepLabel").textContent = `Étape ${builderStepIdx + 1}/${cats.length} : ${currentCat}`;
  $("builderTitle").textContent = `Repas : ${SLOTS[builderSlot]}`;
  
  const grid = $("selGrid");
  const available = getSmartSortedStock(stocks.filter(s => normalize(slotCat(s.category)) === normalize(currentCat) && isAllowed(s)));
  
  if (!available.length) {
    grid.innerHTML = `<p class="muted" style="grid-column:1/-1;text-align:center;padding:12px">Aucun aliment dans cette catégorie (${currentCat}).</p>`;
  } else {
    grid.innerHTML = available.map(s => {
      const selected = currentBuilderSelection.some(x => x.id === String(s.id));
      const q = Number(s.qty) || 0;
      return `
        <button type="button" class="sel ${selected ? "on" : ""}" data-act="pick" data-id="${esc(s.id)}">
          <div>
            <div>${esc(dispName(s))}</div>
            <small>${q} pot(s) ${s.frozen ? "❄️" : "🌱"}</small>
          </div>
        </button>`;
    }).join("");
  }

  $("prevBtn").style.display = builderStepIdx > 0 ? "block" : "none";
  $("nextBtn").textContent = builderStepIdx < cats.length - 1 ? "Suivant →" : "Terminer ✔";
};

window.toggleBuilderItem = function(id) {
  const st = stocks.find(k => String(k.id) === String(id));
  if (!st) return;
  const idx = currentBuilderSelection.findIndex(x => x.id === String(st.id));
  if (idx >= 0) {
    currentBuilderSelection.splice(idx, 1);
  } else {
    currentBuilderSelection = currentBuilderSelection.filter(x => { const o = stocks.find(k => String(k.id) === x.id); return !o || !clash(o, st); });
    currentBuilderSelection.push({ id: String(st.id), name: st.name, qtyPots: defaultPotsFor(builderSlot, st) });
  }
  renderBuilderStep();
};

window.nextStep = function() {
  const cats = SLOT_CATS[builderSlot] || ["Légume"];
  if (builderStepIdx < cats.length - 1) {
    builderStepIdx++;
    renderBuilderStep();
  } else {
    if (!plans[builderDay]) plans[builderDay] = { breakfast: [], lunch: [], snack: [], dinner: [], fresh: [] };
    plans[builderDay][builderSlot] = currentBuilderSelection;
    save();
    closeModal('builderModal');
    renderAll();
    toast("Repas mis à jour ✔");
  }
};

window.prevStep = function() {
  if (builderStepIdx > 0) {
    builderStepIdx--;
    renderBuilderStep();
  }
};

window.clearMeal = function() {
  currentBuilderSelection = [];
  renderBuilderStep();
};

const MAX_FRAIS = 3; // plafond de plats à cuisiner par jour dans « Remplir les vides » (frais du jour ou stock insuffisant) ; ne cède qu'en dernier recours pour ne laisser aucun repas vide
window.autoFillWeek = function() {
  if (!stocks.some(isAllowed)) { alert("Aucun aliment autorisé pour Violette actuellement."); return; }
  linkPlanIds();
  const vis = visibleSlots();
  const slotOrder = ["lunch", "snack", "dinner", "breakfast"].filter(k => vis.includes(k));
  const dates = weekDates();
  const rem = new Map(stocks.map(s => [String(s.id), qtyOf(s)]));
  const vl = new Map();
  const cnt = weekCounts(), days = planDays();
  const ptr = { "Légume": 0, "Féculent": 1, "Protéine": 2, "Fruit": 0 };

  // Stock déjà réservé par les repas existants
  DAYS.forEach(([d], di) => ALL_SLOTS.forEach(sl => (plans[d]?.[sl] || []).forEach(x => {
    const item = toMealItem(x), s = findStock(item); if (!s || item.taken) return; // déjà retiré du stock
    const pots = Math.ceil(mealInfo(d, sl, s, item.qtyPots).fromStock / unitOf(s) - 1e-9);
    rem.set(String(s.id), Math.max(0, rem.get(String(s.id)) - pots));
    vl.set(String(s.id), dates[di]);
  })));

  // wantFresh : ce créneau reçoit le frais du jour ; freshTaken : le frais du jour est déjà prévu ailleurs
  const place = (d, di, slot, cat, ctx, wantFresh, freshTaken) => {
    const { normal, fresh, reserve } = candidatesFor(cat, slot, ctx);
    const veg = isVeg(cat);
    const capped = !ctx.relax && ctx.cook.n >= MAX_FRAIS; // plafond atteint : ni frais, ni stock partiel
    const lists = capped ? [normal.filter(c => c.r >= c.P), reserve] : ctx.relax ? [normal, reserve, fresh] : wantFresh ? [fresh, normal, reserve] : (freshTaken ? [normal, reserve, fresh] : [normal, fresh, reserve]);
    for (const list of lists) {
      if (!list.length) continue;
      const pref = list.filter(c => !ctx.prev.has(String(c.s.id)));
      const src = pref.length ? pref : list;
      // Légumes et fruits : toujours celui mangé (ou prévu) il y a le plus longtemps
      const c = veg ? src[0] : src[ptr[cat]++ % Math.min(src.length, 4)];
      const id = String(c.s.id), isFresh = list === fresh;
      const part = !isFresh && c.r < c.P; // stock partiel : on sert ce qui reste, complété par un autre aliment
      // Frais : si le stock total suffirait à l'affichage (mais pas ce qui reste cette semaine), on le marque « à cuisiner »
      if (isFresh || part) ctx.cook.n++;
      if (isFresh) { if (qtyOf(c.s) >= c.P) plans[d].fresh.push(id); else rem.set(id, 0); }
      else rem.set(id, Math.max(0, c.r - c.P));
      ctx.used.add(id); ctx.used.add("n:" + normalize(c.s.name)); if (isChou(c.s)) ctx.used.add(CHOU);
      cnt.set(id, (cnt.get(id) || 0) + 1); vl.set(id, dates[di]);
      const k = normalize(c.s.name); if (!ctx.days.has(k)) ctx.days.set(k, new Set()); ctx.days.get(k).add(di);
      return { id, kind: c.s.category, name: c.s.name, qtyPots: part ? c.r : c.P, fresh: isFresh, slot, cat, missingG: part ? (c.P - c.r) * unitOf(c.s) : 0 };
    }
    // Plus aucun candidat « idéal » : on remplit quand même (hors saison…). Jamais pour un aliment déjà servi 2 fois.
    if (!ctx.relax) return place(d, di, slot, cat, { ...ctx, relax: true }, wantFresh, freshTaken);
    return null;
  };

  let filled = 0, freshN = 0, missing = 0, prev = new Set(); const missed = [];
  // Légumineuses : exactement 2 repas par semaine (à la place du féculent), répartis sur des jours vides
  const isLeg = x => famKey(findStock(x) || {}) === "legumineuses";
  const legDone = DAYS.reduce((n, [d]) => n + ALL_SLOTS.filter(sl => (plans[d]?.[sl] || []).some(isLeg)).length, 0);
  const legDays = DAYS.map(([d]) => d).filter(d => ["lunch", "dinner"].some(sl => vis.includes(sl) && !(plans[d]?.[sl] || []).length && needG(sl, "Féculent") > 0));
  const legNeed = Math.min(Math.max(0, BIBLE_BY_KEY.legumineuses.perWeek - legDone), legDays.length);
  const legAt = new Set(Array.from({ length: legNeed }, (_, k) => legDays[Math.floor((k + 0.5) * legDays.length / legNeed)]));
  let legMissed = 0;
  DAYS.forEach(([d], di) => {
    if (!plans[d]) plans[d] = { breakfast: [], lunch: [], snack: [], dinner: [], fresh: [] };
    plans[d].fresh = plans[d].fresh || [];
    const used = usedSet(ALL_SLOTS.flatMap(sl => plans[d][sl] || []));
    const cook = { n: vis.reduce((n, sl) => n + (plans[d][sl] || []).filter(x => freshIn(d, sl, x)).length, 0) }; let hasFresh = cook.n > 0;
    const rot = ["Légume", "Féculent", "Protéine"]; const rotCats = [...rot.slice(di % 3), ...rot.slice(0, di % 3)];
    const catsFor = sl => (sl === "lunch" || sl === "dinner") ? rotCats.filter(c => SLOT_CATS[sl].includes(c)) : SLOT_CATS[sl];
    const ctx = { rem, vl, cnt, used, prev, di, days, dates, cook };
    const placedHere = [];

    // Un frais visé par jour, à tour de rôle entre les repas affichés (midi, goûter, puis matin/soir s'ils sont affichés)
    const turn = [...vis.slice(di % vis.length), ...vis.slice(0, di % vis.length)];
    let fSlot = null, fCat = null;
    if (!hasFresh) for (const sl of turn) {
      if ((plans[d][sl] || []).length) continue;
      const c = catsFor(sl).find(c => needG(sl, c) > 0 && candidatesFor(c, sl, ctx).fresh.length);
      if (c) { fSlot = sl; fCat = c; break; }
    }

    slotOrder.forEach(slot => {
      if ((plans[d][slot] || []).length) return;
      const picks = [];
      SLOT_CATS[slot].forEach(cat => {
        if (needG(slot, cat) <= 0) return; // pas d'objectif (ex. protéines du dîner selon la frise)
        const wf = slot === fSlot && cat === fCat, ft = hasFresh || (fSlot && !wf);
        const leg = cat === "Féculent" && legAt.has(d) && (slot === "lunch" || slot === "dinner");
        if (leg) legAt.delete(d); // une seule légumineuse par jour
        let r = place(d, di, slot, cat, cat === "Féculent" ? { ...ctx, kind: leg ? "Légumineuse" : "Féculent" } : ctx, wf, ft);
        if (leg && !r) { legMissed++; r = place(d, di, slot, cat, { ...ctx, kind: "Féculent" }, wf, ft); }
        if (!r) { missing++; missed.push(`${DAYS[di][1]} ${SLOTS[slot].toLowerCase()} (${normalize(cat) === "legume" ? "légume" : cat.toLowerCase()})`); return; }
        picks.push({ id: r.id, name: r.name, qtyPots: r.qtyPots });
        placedHere.push(r);
        if (r.fresh) { hasFresh = true; freshN++; }
        // Stock partiel : on complète avec l'aliment suivant pour atteindre la portion (3 aliments au plus)
        for (let more = r.missingG, k = 0; more > 0 && k < 2; k++) {
          const c = place(d, di, slot, cat, { ...ctx, wantG: more, kind: r.kind }, false, true);
          if (!c) break;
          picks.push({ id: c.id, name: c.name, qtyPots: c.qtyPots });
          placedHere.push(c);
          more = c.missingG;
        }
      });
      if (picks.length) { plans[d][slot] = picks; filled++; }
    });

    // Aucun candidat « frais » : on fait cuisiner frais un des aliments placés, en suivant le tour de rôle
    if (!cook.n && placedHere.length) {
      let pick = null;
      for (const sl of turn) {
        const here = placedHere.filter(r => !r.fresh && r.slot === sl);
        pick = catsFor(sl).map(c => here.find(r => r.cat === c)).find(Boolean) || here[0];
        if (pick) break;
      }
      const s = pick && findStock(pick);
      if (s) {
        plans[d].fresh.push(String(s.id)); freshN++;
        rem.set(String(s.id), rem.get(String(s.id)) + (pick.qtyPots || defaultPotsFor(pick.slot, s)));
      }
    }
    prev = new Set([...used].filter(x => !x.startsWith("n:")));
  });

  // Fruits à coque : 1 cc en complément d'un repas de fruit, jusqu'à 2 fois par semaine (frise), répartis dans la semaine
  let coquesN = 0;
  const famC = BIBLE_BY_KEY.coques;
  const coques = stocks.filter(s => famKey(s) === "coques" && isAllowed(s)).sort((a, b) => String(a.lastUsed || "").localeCompare(String(b.lastUsed || "")));
  const fruitSlots = ["snack", "breakfast"].filter(k => vis.includes(k));
  const need = famC.perWeek - famCount(weekCounts(), "coques");
  if (coques.length && fruitSlots.length && need > 0) {
    // jamais en binôme avec un fruit cru : seulement sur un repas de fruits cuits
    const cookedSlot = d => fruitSlots.find(x => (plans[d][x] || []).length && plans[d][x].every(i => { const f = findStock(i); return f && !isRaw(f); }));
    const days = DAYS.map(([d]) => d).filter(cookedSlot);
    for (let k = 0; k < Math.min(need, days.length); k++) {
      const d = days[Math.floor((k + 0.5) * days.length / need)] || days[days.length - 1];
      const sl = cookedSlot(d);
      const c = coques[k % coques.length];
      if (sl && !(plans[d][sl] || []).some(x => findStock(x) === c)) { plans[d][sl].push({ id: String(c.id), name: c.name, qtyPots: 1 }); coquesN++; }
    }
  }

  pruneFresh();
  save();
  renderAll();
  toast(filled || coquesN ? `${filled} repas remplis · 🍳 ${freshN} à cuisiner${coquesN ? ` · 🥜 ${coquesN} fruit(s) à coque` : ""}` : "Aucun repas vide à remplir");
  if (legMissed) alert(`Seulement ${legNeed - legMissed} légumineuse(s) sur 2 cette semaine : aucune n'est disponible (fiche à compléter, âge ou allergie). Complète une fiche dans Stocks, ou ajoute-la à la main.`);
  if (missed.length) alert(`Rien à proposer pour : ${missed.join(", ")}.\n\nChaque aliment est déjà prévu 2 fois cette semaine (ou la veille pour un légume ou un fruit). Ajoute un aliment dans Stocks, ou choisis-le à la main.`);
};

window.clearWeek = function() {
  const snap = JSON.stringify(plans);
  plans = emptyWeek();
  openAlts.clear();
  save();
  renderAll();
  showUndo("Planning vidé", () => { plans = normPlans(JSON.parse(snap)); save(); renderAll(); toast("Planning restauré"); });
};

window.exportData = function() {
  const data = { app: "diversification-violette", schema: 2, exportedAt: new Date().toISOString(), stocks, weeklyMealPlans: plans, settings };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `violette_sauvegarde_${todayISO()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

window.handleJSONSelect = function(e) {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  const r = new FileReader();
  r.onload = evt => {
    let obj;
    try { obj = JSON.parse(evt.target.result); } catch (err) { alert("Fichier JSON illisible."); return; }
    replaceAllData(obj, "Import JSON");
  };
  r.readAsText(f);
};

function renderMonthAlert() {
  const age = getBabyAgeMonths();
  if (settings.validatedAge == null && birth()) { settings.validatedAge = age; persistLocal(); if (snap) snap.settings = stableStr(settings); } // initialisation automatique : ne compte pas comme une modification
  const pending = !!birth() && settings.validatedAge != null && age > settings.validatedAge;
  $("settingsBtn")?.classList.toggle("alert", pending);
  const box = $("monthAlert");
  if (!box) return;
  if (!birth()) { box.innerHTML = `<div class="card banner"><div class="card-title">🎂 Date de naissance de Violette</div><p class="muted" style="margin:6px 0 10px">Elle sert à calculer son âge (aliments permis, grammages). À saisir une fois : elle est enregistrée avec les données et arrive sur tous les appareils.</p><div class="row" style="margin:0"><button class="btn btn-primary sm" data-on-click="openSettings()">Saisir la date</button></div></div>`; return; }
  box.innerHTML = pending ? `<div class="card banner"><div class="card-title">🎂 Violette a maintenant ${age} mois</div>
    <p class="muted" style="margin:6px 0 10px">Les objectifs de grammage évoluent chaque mois. Vérifie-les : rien n'est modifié sans ta validation.</p>
    <div class="row" style="margin:0"><button class="btn btn-primary sm" data-on-click="openSettings()">Ajuster les objectifs</button><button class="btn btn-gray sm" data-on-click="keepTargets()">Garder tels quels</button></div></div>` : "";
}
window.keepTargets = function() { settings.validatedAge = getBabyAgeMonths(); save(); renderAll(); toast("Objectifs conservés pour ce mois ✔"); };
window.openSettings = function(focusGitHub) {
  const age = getBabyAgeMonths();
  $("setAgeInfo").textContent = `Violette a ${age} mois. Objectifs en grammes par repas et par catégorie (valeur 0 = pas d'objectif).`;
  $("setAutoProt").checked = autoProt();
  $("setBirth").value = settings.birthDate || "";
  $("setAutoProtLbl").textContent = `Protéines selon la frise : le midi uniquement, ${proteinDose(age)} g à ${age} mois (20 g dès 9 mois)`;
  renderTargetInputs();
  $("setSaveBtn").textContent = `Valider les objectifs (${age} mois)`;
  fillGitHubFields();
  $("settingsModal").classList.add("active");
  if (focusGitHub === true) setTimeout(() => $("ghOwner")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
};
window.renderTargetInputs = function() {
  const auto = $("setAutoProt").checked;
  const keep = {}; document.querySelectorAll("#setTargets input").forEach(i => { keep[i.dataset.s + i.dataset.c] = i.value; });
  $("setTargets").innerHTML = ["lunch", "snack", "dinner", "breakfast"].map(sl => `<div class="tg-slot">${SLOTS[sl]}${settings.meals?.[sl] ? "" : ' <small class="muted">(masqué)</small>'}</div><div class="tg-row">${SLOT_CATS[sl].map(c => {
    const lock = auto && c === "Protéine";
    const v = lock ? (sl === "lunch" ? proteinDose() : 0) : (keep[sl + c] ?? Math.max(0, Number(settings.targets?.[sl]?.[c]) || 0));
    return `<label class="field">${CAT_ICONS[c]} ${c} (g)<input class="input" type="number" min="0" step="5" inputmode="numeric" data-s="${sl}" data-c="${c}" value="${v}" ${lock ? 'disabled title="Réglé par la frise"' : ""}></label>`;
  }).join("")}</div>`).join("");
};

window.saveSettings = function() {
  settings.autoProtein = $("setAutoProt").checked;
  if (BIRTH_RE.test($("setBirth").value)) settings.birthDate = $("setBirth").value;
  document.querySelectorAll("#setTargets input:not([disabled])").forEach(i => { settings.targets[i.dataset.s][i.dataset.c] = Math.max(0, parseFloat(i.value) || 0); });
  settings.validatedAge = getBabyAgeMonths();
  const g = { owner: $("ghOwner").value.trim(), repo: $("ghRepo").value.trim(), branch: $("ghBranch").value.trim() || "main", path: $("ghPath").value.trim() || DEFAULT_GH_PATH, token: $("ghToken").value.trim() };
  const ghChanged = stableStr(g) !== stableStr({ ...ghCfg(), branch: ghCfg().branch, path: ghCfg().path });
  if (ghChanged) { gh = g; try { localStorage.setItem(LS.gh, JSON.stringify(gh)); } catch (e) {} shareGH(); }
  save(); closeModal("settingsModal"); renderAll(); toast("Réglages enregistrés ✔");
  if (ghChanged) { if (ghReady()) syncNow(); else setSync("off"); }
};
window.resetTargets = function() { settings.targets = DEFAULT_TARGETS(); settings.autoProtein = true; openSettings(); toast("Valeurs par défaut rechargées (à valider)"); };

function showUndo(msg, fn) {
  const t = $("toast"); if (!t) return;
  t.innerHTML = `${esc(msg)} <button class="toast-btn" id="undoBtn">Annuler</button>`;
  t.className = "toast show undo";
  $("undoBtn").onclick = () => { clearTimeout(t.timer); t.className = "toast"; fn(); };
  clearTimeout(t.timer);
  t.timer = setTimeout(() => t.className = "toast", 6000);
}

if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("sw.js").catch(() => {});

window.addEventListener("error", e => { try { toast("⚠️ " + (e.message || "Erreur inattendue")); } catch (_) {} });
window.addEventListener("unhandledrejection", e => { try { console.warn(e.reason); } catch (_) {} });
window.addEventListener("offline", () => { toast("Hors ligne : les modifications seront envoyées au retour du réseau"); if (ghReady()) setSync("offline"); });
window.addEventListener("online", () => { toast("Connexion rétablie"); if (ghReady()) syncNow(); });
document.addEventListener("visibilitychange", () => {
  if (!ghReady()) return;
  if (document.visibilityState === "visible") { if (Date.now() - SYNC.lastOk > 15000 || SYNC.timer) syncNow(); }
  else if (SYNC.timer) syncNow(); // envoie tout de suite les modifs en attente avant la mise en veille
});
setInterval(() => { if (ghReady() && document.visibilityState === "visible" && !SYNC.busy) syncNow(); }, 120000);

document.querySelectorAll(".modal").forEach(m => {
  m.addEventListener("click", e => { if (e.target === m) m.classList.remove("active"); });
  const box = m.querySelector(".modal-box");
  if (box) { box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); }
});
document.addEventListener("keydown", e => { if (e.key === "Escape") document.querySelectorAll(".modal.active").forEach(m => m.classList.remove("active")); });

// Clics sur les éléments liés à un aliment : l'identifiant reste une donnée (data-id), jamais du code dans un attribut
const ID_ACTS = { edit: id => openStockEditor(id), prep: id => togglePrep(id), minus: id => adjustQty(id, -1), plus: id => adjustQty(id, 1), swap: (id, el) => swapAlt(el.dataset.d, el.dataset.slot, id), add: (id, el) => addAlt(el.dataset.d, el.dataset.slot, id), pick: id => toggleBuilderItem(id) };
document.addEventListener("click", e => { const el = e.target.closest("[data-act]"); if (el) ID_ACTS[el.dataset.act]?.(el.dataset.id, el); }); // data-act="" : zone neutre (ne rouvre pas la fiche)

linkPlanIds();
takeSnap();
try { renderAll(); } catch (e) { console.error(e); try { toast("⚠️ Erreur d'affichage : " + e.message); } catch (_) {} }
if (ghReady()) syncNow(); else setSync("off");
setTimeout(() => { const a = getBabyAgeMonths(); if (settings.validatedAge != null && a > settings.validatedAge) toast("🎂 Violette a " + a + " mois : pense à vérifier les objectifs"); }, 900);
