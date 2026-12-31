// Moteur sans affichage : contenu, répétition espacée, niveau adaptatif, correction des réponses.
const DAY = 864e5, CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"], ORDER = ["es", "pt", "en"];
const rnd = n => Math.floor(Math.random() * n), pick = a => a[rnd(a.length)];
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const day0 = (t = Date.now()) => { const d = new Date(t); d.setHours(4, 0, 0, 0); if (d > t) d.setDate(d.getDate() - 1); return +d; };
const dayKey = (t = Date.now()) => { const d = new Date(day0(t)); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const cefr = lv => CEFR[Math.min(5, Math.max(0, Math.floor(lv) - 1))];
const slug = s => s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60);

// ---- contenu : un seul catalogue par langue, id -> élément
const POOL = {};
function vocabItem(term, fr, ex, exfr, L, extra) { return { id: "v:" + slug(term), k: "v", t: term, f: fr, ex, exf: exfr, L, ...extra }; }
function buildPool(l) {
  const P = POOL[l] = new Map(), D = LANGS[l]; let lev = 1, buf = [];
  const flush = () => { buf.forEach((r, i) => { const it = vocabItem(...r, lev + 0.9 * i / buf.length); P.set(it.id, it); }); buf = []; };
  for (const line of D.vocab.split("\n").filter(x => x.trim())) { if (line[0] === "#") { flush(); lev = +line.slice(1); } else buf.push(line.split("|")); }
  flush();
  D.grammar.forEach(g => P.set("g:" + g.id, { id: "g:" + g.id, k: "g", L: g.l, t: g.t, x: g.x, e: g.e, q: g.q }));
  (D.verbs || []).forEach(([v, fr, off, forms]) => D.tenses.forEach(([tid, tn, tl]) => {
    if (forms[tid]) P.set(`c:${v}:${tid}`, { id: `c:${v}:${tid}`, k: "c", L: tl + off, t: v, f: fr, tn, tid, forms: forms[tid], all: forms });
  }));
  (D.irregular || []).forEach(([v, fr, L, past, pp], i) => P.set("c:" + v, { id: "c:" + v, k: "c", irr: 1, L: L + (i % 9) / 10, t: v, f: fr, forms: [past, pp] }));
}
function addPack(l, pack) {
  for (const v of pack.v || []) { const it = vocabItem(v.t, v.f, v.ex, v.exf, pack.L, { gen: 1 }); if (!POOL[l].has(it.id)) POOL[l].set(it.id, it); }
}
ORDER.forEach(buildPool);

// ---- état d'une carte :
// [0 intervalle en jours, 1 facilité, 2 échéance (date), 3 révisions, 4 oublis, 5 dernière fois, 6 étape,
//  7 échéance (numéro d'exercice), 8 réussites espacées de suite, 9 première réponse réussie sans leçon]
// Une carte revient dès que l'UNE des deux échéances est atteinte : le temps ou le nombre d'exercices.
// Étapes 0 à 3 : une réussite peut être un coup de chance, il en faut quatre, de plus en plus espacées, pour passer à 4 (acquis).
const DONE = 4, MIN = 6e4;
const STEP_N = [3, 8, 15, 40], STEP_T = [10 * MIN, 60 * MIN, 0, 0]; // 0 = le lendemain
const LONG_N = [100, 250, 600, 1500, 3000];
// Cartes enregistrées avant cette version : l'étape 2 voulait dire « acquis ».
const upgrade = c => c.length > 7 ? [...c] : [...c.slice(0, 6), c[6] >= 2 ? DONE : c[6], null, 1, 0];
const newState = () => ({ langs: Object.fromEntries(ORDER.map(l => [l, { lv: LANGS[l].start, pr: LANGS[l].probe, n: 0, ok: 0, k: { v: [0, 0], g: [0, 0], c: [0, 0] }, t: 0 }])), days: {}, cards: { es: {}, pt: {}, en: {} } });
let ST = newState();
const card = (l, id) => ST.cards[l][id];
const isDue = (l, c) => c[2] <= Date.now() || (c[7] != null && ST.langs[l].n >= c[7]);
const dueIds = l => Object.keys(ST.cards[l]).filter(id => POOL[l].has(id) && isDue(l, card(l, id)));
const strength = c => c[6] < 2 ? 0 : c[6] < DONE ? 1 : c[0] < 5 ? 2 : c[0] < 21 ? 3 : c[0] < 60 ? 4 : 5;

// note : 0 raté, 1 difficile, 2 bien, 3 facile.
// probe : jamais vu, testé d'emblée. guess : QCM, où l'on peut tomber juste par hasard. lucky : l'élève dit avoir deviné.
function grade(l, id, g, { probe = false, combo = 0, guess = false, lucky = false, now = Date.now() } = {}) {
  const it = POOL[l].get(id), S = ST.langs[l], old = card(l, id);
  const c = old ? [...old] : [0, 2.5, now, 0, 0, 0, 0, 0, 0, 0];
  const late = c[5] ? (now - c[5]) / DAY : 0, due = !old || isDue(l, c), byDate = c[2] <= now;
  S.n++; if (g) S.ok++; S.k[it.k][1]++; if (g && !lucky) S.k[it.k][0]++;
  // Attendu selon l'écart de niveau, avec la part de chance d'un QCM : réussir facile compte peu, réussir difficile compte beaucoup.
  const odds = 0.25 + 0.75 / (1 + Math.exp(-2.2 * (S.lv - it.L)));
  if (lucky) { c[6] = Math.min(c[6], 1); c[8] = 0; c[9] = 0; if (c[0] > 1) c[0] = Math.max(1, c[0] / 2); }
  else if (probe) {
    S.lv += 0.065 * ((g ? 1 : 0) - odds) * (g && combo >= 4 ? 2 : 1);
    if (g) { c[6] = guess ? 2 : 3; c[1] = 2.8; c[9] = 1; S.pr += (1 - S.pr) * 0.12; } else { c[6] = 0; S.pr -= S.pr * 0.12; }
  } else if (c[6] < DONE) {
    if (g) { if (due && !(g === 1 && c[6] >= 2)) c[6]++; if (c[6] === DONE) { c[0] = c[4] ? 1 : c[9] ? 4 : 2; c[8] = 0; S.lv += 0.06 * (1 - odds); } }
    else { if (c[9]) { S.lv -= 0.03; S.pr -= S.pr * 0.12; c[9] = 0; } c[6] = c[6] >= 2 ? 1 : 0; c[1] = Math.max(1.3, c[1] - 0.1); S.lv -= 0.005; }
  } else if (!g) { c[4]++; c[1] = Math.max(1.3, c[1] - 0.2); c[0] = Math.max(1, Math.round(c[0] * 0.2)); c[6] = 1; c[8] = 0; S.lv -= 0.01; }
  else if (due) {
    // Revue déclenchée par le nombre d'exercices avant la date : l'intervalle en jours ne grandit qu'en proportion du temps réellement passé.
    const f = g === 1 ? 1.2 : 1 + (c[1] - 1) * (g === 3 ? 1.35 : 1) * (guess ? 0.5 : 1), part = byDate ? 1 : Math.min(1, late / Math.max(1, c[0]));
    const base = Math.max(c[0], Math.min(late, c[0] * 2));
    c[0] = Math.min(365, c[0] + part * Math.max(byDate ? 1 : 0, base * f - c[0]));
    c[1] = Math.min(3, Math.max(1.3, c[1] + [0, -0.12, 0.02, 0.12][g])); if (!guess && g > 1) c[8]++; S.lv += 0.02 * (1 - odds);
  }
  if (c[6] < DONE) { c[2] = STEP_T[c[6]] ? now + STEP_T[c[6]] : day0(now) + DAY; c[7] = S.n + STEP_N[c[6]]; }
  else if (due || c[7] == null) { c[2] = day0(now) + Math.max(1, Math.round(c[0] * (c[0] > 5 ? 0.92 + Math.random() * 0.16 : 1))) * DAY; c[7] = S.n + LONG_N[Math.min(c[8], LONG_N.length - 1)]; }
  c[0] = Math.round(c[0] * 10) / 10; c[1] = Math.round(c[1] * 100) / 100; c[3]++; c[5] = now;
  S.lv = Math.round(Math.min(6.95, Math.max(1, S.lv)) * 1000) / 1000; S.pr = Math.min(0.95, Math.max(0.1, S.pr)); S.t = now;
  ST.cards[l][id] = c; const k = dayKey(now); ST.days[k] = (ST.days[k] || 0) + 1;
  return c;
}
function introduce(l, id, now = Date.now()) { if (!card(l, id)) ST.cards[l][id] = [0, 2.5, now + STEP_T[0], 0, 0, now, 0, ST.langs[l].n + STEP_N[0], 0, 0]; }

// ---- choix de la prochaine carte. sess = {i, seen: {id: rang}, recent: []}
const MIX = { es: { v: 5, c: 3, g: 3 }, pt: { v: 6, c: 3, g: 2 }, en: { v: 6, c: 1, g: 3 } };
function unseen(l, k) { const S = ST.langs[l]; return [...POOL[l].values()].filter(x => !card(l, x.id) && (!k || x.k === k) && (x.gen || x.L <= S.lv + 1.1)); }
function pickNew(l) {
  const S = ST.langs[l], w = { ...MIX[l] };
  for (const k in w) { const [ok, n] = S.k[k]; if (n > 8) w[k] *= 1 + 1.5 * (1 - ok / n); if (!unseen(l, k).length) w[k] = 0; }
  let r = Math.random() * (w.v + w.c + w.g); const k = ["v", "c", "g"].find(k => (r -= w[k]) < 0); if (!k) return null;
  const U = unseen(l, k), gen = U.filter(x => x.gen); if (gen.length && Math.random() < 0.6) return pick(gen).id;
  const easy = S.pr >= 0.35, d = x => easy ? Math.abs(x.L - S.lv - 0.2) + (x.L < S.lv - 0.7 ? 1 : 0) : x.L;
  return pick(U.sort((a, b) => d(a) - d(b)).slice(0, easy ? 6 : 3)).id;
}
function next(l, sess) {
  const S = ST.langs[l], gapOk = (id, g) => sess.seen[id] === undefined || sess.i - sess.seen[id] >= g;
  const all = Object.keys(ST.cards[l]).filter(id => POOL[l].has(id)), step = id => card(l, id)[6], due = all.filter(id => isDue(l, card(l, id)) && gapOk(id, 3));
  const learn = due.filter(id => step(id) < 2), conf = due.filter(id => step(id) >= 2 && step(id) < DONE), rev = due.filter(id => step(id) >= DONE);
  const late = id => { const c = card(l, id); return Math.max((Date.now() - c[2]) / DAY / Math.max(1, c[0]), c[7] == null ? -9 : (S.n - c[7]) / 40); };
  const top = (a, n) => pick([...a].sort((x, y) => late(y) - late(x)).slice(0, n));
  if (learn.length && (learn.length > 3 || Math.random() < 0.75)) return { id: top(learn, 2), mode: "learn" };
  const old = all.filter(id => step(id) >= DONE && gapOk(id, 25) && Date.now() - card(l, id)[5] > 0.5 * DAY);
  const n = conf.length + rev.length, share = n > 40 ? 0.85 : n > 8 ? 0.65 : 0.5;
  const again = () => conf.length && (!rev.length || Math.random() < 0.6) ? { id: top(conf, 3), mode: "confirm" } : { id: top(rev, 6), mode: "review" };
  if (n && Math.random() < share) return again();
  if (old.length > 4 && Math.random() < 0.08) return { id: top(old, 5), mode: "past" };
  if (all.filter(id => step(id) < 2).length < 9) { const id = pickNew(l); if (id) return { id, mode: Math.random() < S.pr && !POOL[l].get(id).gen ? "probe" : "new" }; }
  if (n) return again();
  if (learn.length) return { id: top(learn, 2), mode: "learn" };
  const rest = all.filter(id => gapOk(id, 3)); // plus rien d'échu : on avance ce qui l'est presque
  return rest.length ? { id: top(rest, 5), mode: "past" } : all.length ? { id: pick(all), mode: "past" } : null;
}

// ---- fabrication des exercices
const frHead = s => s.replace(/\s*\([^)]*\)/g, "").split(",")[0].trim();
const pos = it => /^(le |la |l'|les |un |une )/i.test(it.f) ? "n" : /^(se |s'|ne )?\S*(er|ir|re|oir)(\s|,|$)/.test(it.f) ? "v" : "x";
function similar(l, it, n) {
  const all = [...POOL[l].values()].filter(x => x.k === "v" && x.id !== it.id && frHead(x.f) !== frHead(it.f) && !it.f.split(", ").some(p => x.f.split(", ").includes(p)));
  const s = x => Math.abs(x.L - it.L) + (pos(x) === pos(it) ? 0 : 3) + Math.random();
  return all.map(x => [s(x), x]).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);
}
const options = (good, bad) => shuffle([good, ...[...new Set(bad)].filter(x => x && x !== good).slice(0, 3)]);
const clozeOf = it => { const m = it.ex.match(/\*(.+?)\*/); return m && it.ex.split("*").length === 3 ? { form: m[1], before: it.ex.slice(0, m.index), after: it.ex.slice(m.index + m[0].length) } : null; };
const plain = s => s.replace(/\*/g, "");
function subjSe(w) { return w.replace(/ra(s|mos|is|n)?$/, "se$1"); }
function exercise(l, id, mode, audio) {
  const it = POOL[l].get(id), c = card(l, id), st = c ? strength(c) : 0, step = c ? c[6] : 0;
  const base = { l, id, mode, it };
  if (mode === "new") return { ...base, type: it.k === "v" ? "intro" : it.k === "g" ? "lesson" : "table" };
  if (it.k === "g") {
    const qi = c ? (c[3] + rnd(2)) % it.q.length : rnd(it.q.length), [p, a, bad, why] = it.q[qi];
    const typed = /\([^)]*\)\s*$/.test(p) && step >= 2 && a !== "—" && Math.random() < 0.8;
    return typed ? { ...base, type: "type", kind: "Grammaire", sub: it.t, gap: p, answers: a.split("/"), why }
      : { ...base, type: "mcq", kind: "Grammaire", sub: it.t, gap: p, answer: a.split("/")[0], opts: options(a.split("/")[0], bad), why };
  }
  if (it.k === "c") {
    const typed = mode !== "probe" ? step >= 2 || (step === 1 && Math.random() < 0.5) : st >= 0 && Math.random() < 0.5;
    if (it.irr) {
      const i = rnd(2), a = it.forms[i], bad = [it.forms[1 - i], it.t + "ed", it.t, it.t.replace(/e?$/, "en")];
      const b = { ...base, kind: "Verbe irrégulier", big: "to " + it.t, hint: it.f + " · " + (i ? "participe passé" : "prétérit"), why: `${it.t}, ${it.forms.join(", ")}` };
      return typed ? { ...b, type: "type", answers: [a] } : { ...b, type: "mcq", answer: a, opts: options(a, bad) };
    }
    const P = LANGS[l].persons, i = pick(it.forms.map((f, i) => f ? i : -1).filter(i => i >= 0)), a = it.forms[i], who = pick(P[i]);
    const others = shuffle(it.forms.filter(f => f && f !== a)), cross = shuffle(Object.values(it.all).map(f => f[i]).filter(f => f && f !== a));
    const b = { ...base, kind: "Conjugaison", sub: it.tn, big: it.t, who: who, hint: it.f, why: `${it.t} · ${it.tn.toLowerCase()} · ${who} ${a}`, forms: Object.values(it.all).flat() };
    return typed ? { ...b, type: "type", answers: it.tid === "subi" && l === "es" ? [a, subjSe(a)] : [a] } : { ...b, type: "mcq", answer: a, opts: options(a, [others[0], cross[0], others[1], cross[1], others[2]]) };
  }
  const z = clozeOf(it), words = plain(it.ex).replace(/[.,;:!?¡¿"]/g, "").split(" ");
  let types;
  if (mode === "probe") types = ["fr2t", "t2fr"];
  else if (step === 0) types = ["t2fr", "t2fr", "cloze"];
  else if (step === 1) types = ["fr2t", "cloze", "order"];
  else if (step < DONE) types = step === 2 ? ["typecloze", "order", "listen", "cloze"] : ["typecloze", "typeterm", "listen"]; // confirmer sans choix multiple
  else if (st <= 2) types = ["typecloze", "flash", "fr2t", "order", "listen"];
  else types = ["typecloze", "typecloze", "typeterm", "flash", "listen", "order"];
  types = types.filter(t => (audio || t !== "listen") && (z || !/cloze/.test(t)) && (t !== "order" || (words.length >= 4 && words.length <= 11)));
  const t = pick(types) || "typeterm", why = `${it.t} : ${it.f}`;
  if (t === "t2fr") return { ...base, type: "mcq", kind: "Que veut dire", big: it.t, say: it.t, answer: it.f, opts: options(it.f, similar(l, it, 3).map(x => x.f)), why };
  if (t === "fr2t") return { ...base, type: "mcq", kind: "Comment dit-on", big: it.f, answer: it.t, opts: options(it.t, similar(l, it, 3).map(x => x.t)), why, sayAfter: it.t };
  if (t === "cloze") return { ...base, type: "mcq", kind: "Complète la phrase", gap: z.before + "___" + z.after, hint: it.exf, answer: z.form, opts: options(z.form, similar(l, it, 6).map(x => (clozeOf(x) || {}).form)), why, sayAfter: plain(it.ex) };
  if (t === "typecloze") return { ...base, type: "type", kind: "Écris le mot manquant", gap: z.before + "___" + z.after, hint: it.exf, answers: [z.form], why, sayAfter: plain(it.ex) };
  if (t === "typeterm") return { ...base, type: "type", kind: "Traduis", big: it.f, answers: [it.t], first: 1, why, sayAfter: it.t };
  if (t === "listen") return { ...base, type: "type", kind: "Écoute et écris", listen: it.t, answers: [it.t], why, sayAfter: it.t };
  if (t === "order") return { ...base, type: "order", kind: "Remets la phrase dans l'ordre", big: it.exf, words, bank: shuffle(words), why: plain(it.ex), sayAfter: plain(it.ex) };
  return { ...base, type: "flash", kind: "Carte mémoire", big: it.f };
}

// ---- correction : {g, note}
const norm = s => s.normalize("NFC").toLowerCase().replace(/[’‘]/g, "'").replace(/[.,;:!?¡¿"«»]/g, "").replace(/\s+/g, " ").trim();
const bare = s => norm(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const noArt = (l, s) => s.replace(l === "en" ? /^(to|the|an?) / : l === "es" ? /^(el|la|los|las|un|una) / : /^(o|a|os|as|um|uma) /, "");
function dist(a, b) { const d = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] !== b[j - 1])); p = t; } } return d[b.length]; }
function check(ex, input) {
  const l = ex.l, a = norm(input), A = ex.answers.map(norm), strict = ex.it.k !== "v";
  if (!a) return { g: 0 };
  if (A.includes(a)) return { g: 2 };
  if (ex.it.k === "c" && !ex.it.irr) { const w = LANGS[l].persons.flat().map(norm).find(p => a.startsWith(p + " ")); if (w && A.includes(a.slice(w.length + 1))) return { g: 2 }; }
  if (ex.forms && ex.forms.map(norm).includes(a)) return { g: 0, note: "Cette forme existe, mais pour une autre personne ou un autre temps." };
  if (ex.answers.some(x => bare(x) === bare(input))) return { g: 1, note: "Presque : attention aux accents." };
  if (strict) return { g: 0 };
  const na = noArt(l, a);
  for (const x of A) {
    const nx = noArt(l, x);
    if (na === nx || bare(na) === bare(nx)) return l === "en" || na === nx && a === nx && l === "en" ? { g: 2 } : { g: 1, note: "Bon mot, mais vérifie l'article." };
    if (nx.length >= 6 && dist(bare(na), bare(nx)) === 1) return { g: 1, note: "Presque : une lettre à corriger." };
  }
  const syn = [...POOL[l].values()].find(x => x.k === "v" && x.id !== ex.it.id && noArt(l, norm(x.t)) === na && x.f.split(", ").some(f => ex.it.f.split(", ").includes(f)));
  if (syn && ex.big) return { g: 1, note: `« ${syn.t} » convient aussi. Ici, on révisait « ${ex.it.t} ».` };
  return { g: 0 };
}
if (typeof module !== "undefined") module.exports = { upgrade, isDue, strength, POOL, get ST() { return ST; }, set ST(v) { ST = v; }, grade, introduce, next, exercise, check, newState, dueIds, clozeOf, norm, unseen, cefr, card, DAY };
