"use strict";
{
const PARTY = {
  R: "Rødt", SV: "Sosialistisk Venstreparti", MDG: "Miljøpartiet De Grønne", A: "Arbeiderpartiet", Sp: "Senterpartiet",
  V: "Venstre", KrF: "Kristelig Folkeparti", H: "Høyre", FrP: "Fremskrittspartiet",
  PF: "Pasientfokus", Uav: "Uavhengig"
};
// The parliamentary terms. The current one has no prefix in the address
const TERMS = [{ id: "", name: "Siden oktober 2025", since: "siden oktober 2025" },
  { id: "2021-2025", name: "2021–2025", since: "fra oktober 2021 til september 2025" }];
const DIRECTIONS = { Supports: "Støtter", Mixed: "Blandet", Contradicts: "Taler imot", "Too little evidence": "For lite forskning" };
const STRENGTH = { High: "sterkt", Moderate: "middels", Low: "svakt" };
const LEVELS = [
  ["Uklart", "Verken sammendraget eller artikkelen, der den ble lest, sier hvordan studien er laget."],
  ["Randomiserte studier", "Loddtrekning avgjør hvem som får tiltaket. Gjelder også oversikter som mest bygger på slike studier."],
  ["Kvasieksperimenter", "En reform, en grense eller lignende skiller gruppene, nesten som i et forsøk. Gjelder også oversikter som blander randomiserte og andre studier."],
  ["Observasjonsstudier", "Sammenligner grupper eller tar hensyn til andre forklaringer, men uten forsøk. Gjelder også oversikter over slike studier."],
  ["Beskrivende studier", "Spørreundersøkelser, intervjuer, før og etter uten sammenligning, modellberegninger og faglige gjennomganger."]
];
const TRANSFER = { Direct: "god", Partial: "delvis", Weak: "svak" };
const REASON = {
  process: "Ber om en utredning, plan, rapport eller vurdering. Da finnes det ingen virkning å teste.",
  "no instrument": "Sier hva som skal oppnås, men ikke hvordan.",
  administrative: "Flytter bare ansvar, penger eller saksgang.",
  normative: "Handler hovedsakelig om verdier eller rettigheter."
};
const STATE = { decided: "ferdigbehandlet", "in committee": "til behandling i komité", received: "mottatt", withdrawn: "trukket" };
const MIN_RATED = 10;
const TOP = 5;
// Address of the feedback form, for example "https://nettskjema.no/a/123456"
const FEEDBACK_FORM = "https://nettskjema.no/a/685419";
const main = document.getElementById("main");
let term, earlierTrend, LEFT_TO_RIGHT, otherPeople, people, proposals, assessments, sources, meta, index, byId, personBySlug, reasoning;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const num = n => n.toLocaleString("nb-NO");
const plural = (n, one, many = one) => `${num(n)} ${n === 1 ? one : many}`;
const day = iso => new Date(iso + "T12:00").toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
const colour = p => `--c:var(--${PARTY[p] ? p : "soft"})`;
const partyName = p => PARTY[p] ? `${PARTY[p]} (${p})` : p || "Uten parti";
const dot = p => `<i class="dot" style="${colour(p)}"></i>`;
const fullName = p => `${p.first} ${p.last}`;
const countMeasures = list => list.reduce((n, p) => n + p.measures.length, 0);
const measuresOf = list => list.flatMap(p => p.measures);
const isGov = p => p.sender === "government";
// Sections of the method page that have their own address
const METHOD_PARTS = ["terms-method", "index-method", "thoroughness", "references", "hierarchy"];
const isRated = m => m.status === "assessed";
const get = async (name, id = term.id) => {
  const r = await fetch(`data/${id && id + "/"}${name}.json`);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.json();
};
const remember = (key, value) => { try { sessionStorage.setItem(term.id + key, JSON.stringify(value)); } catch {} };
const recall = key => { try { return JSON.parse(sessionStorage.getItem(term.id + key)) || {}; } catch { return {}; } };

// How the measures in one proposal came out, as small labels
function outcome(p) {
  const n = f => p.measures.filter(f).length;
  const tags = Object.entries(DIRECTIONS).map(([d, label]) => [d, label, n(m => m.direction === d)]).filter(x => x[2])
    .map(([d, label, k]) => `<span class="tag" data-d="${esc(d)}">${k} ${label.toLowerCase()}</span>`);
  const other = [["not ratable", "kan ikke vurderes"], ["waiting", "venter på vurdering"]]
    .map(([k, label]) => [label, n(m => m.status === k)]).filter(x => x[1]).map(([label, k]) => `<span class="tag none">${k} ${label}</span>`);
  return `<span class="tags">${tags.concat(other).join("")}</span>`;
}

function proposalItem(p) {
  const from = isGov(p) ? `Regjeringen${p.ministry ? `, ${esc(p.ministry)}` : ""}` : [...new Set(p.proposers.map(x => x.party))].map(x => dot(x) + esc(x)).join("&ensp;");
  return `<li><a href="#proposal-${esc(p.id)}"><b>${esc(p.title)}</b>
    <span class="meta"><span>${day(p.date)}</span><span>${plural(p.measures.length, "tiltak")}</span>
    <span>${from}</span></span>${outcome(p)}<span class="go">${p.measures.some(m => m.status === "assessed" || m.status === "not ratable") ? "Se vurderingen" : "Se forslaget"}</span></a></li>`;
}

function bars(rows, max = Math.max(...rows.map(r => r.n))) {
  return `<ul class="bars${rows.some(r => r.text) ? " wide" : ""}">${rows.map(r => {
    const inner = `<span>${esc(r.label)}</span><span class="track"><i style="width:${100 * r.n / max}%;${r.style || ""}"></i></span><span class="n">${esc(r.text ?? num(r.n))}</span>`;
    return `<li>${r.href ? `<a href="${r.href}">${inner}</a>` : `<span class="row">${inner}</span>`}</li>`;
  }).join("")}</ul>`;
}

const noCommittee = () => term.id ? "Ingen komité oppgitt" : "Ingen komité ennå";
function committeeRows(list, link) {
  const n = {};
  for (const p of list) { const c = p.committee || noCommittee(); n[c] = (n[c] || 0) + 1; }
  return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([label, n]) => ({ label, n, href: link ? "#proposals" : "" }));
}

function tally(list) {
  const all = measuresOf(list), rated = all.filter(isRated);
  const n = Object.fromEntries(Object.keys(DIRECTIONS).map(d => [d, rated.filter(m => m.direction === d).length]));
  return { all: all.length, rated: rated.length, unratable: all.filter(m => m.status === "not ratable").length,
    waiting: all.filter(m => m.status === "waiting").length, n, share: rated.length ? Math.round(100 * n.Supports / rated.length) : 0 };
}
// Short form for lists: supported of ratable
const shortScore = t => t.rated ? `${t.n.Supports} av ${t.rated}` : "–";

const spread = t => `<div class="scale">${Object.entries(DIRECTIONS).map(([d, label]) => `<div class="set"><b>${num(t.n[d])}</b>${label}</div>`).join("")}</div>`;

function scorePanel(list) {
  const t = tally(list);
  if (!t.all) return `<p><strong>Ingen score.</strong> Ingen forslag i denne stortingsperioden.</p>`;
  const progress = `<p class="small">${t.rated + t.unratable} av ${num(t.all)} tiltak er gjennomgått. ${t.unratable} av dem kan ikke vurderes, for eksempel fordi de bare ${list.every(isGov) ? "flytter ansvar eller endrer saksgang" : "ber om en utredning"}.${t.waiting ? ` ${num(t.waiting)} venter.` : ""}</p>`;
  if (!t.rated) return `<p><strong>Ingen score${term.id ? "" : " ennå"}.</strong> Ingen ${term.id ? "av tiltakene kan vurderes" : "vurderbare tiltak så langt"}.</p>${progress}`;
  const head = t.rated < MIN_RATED
    ? `<p class="score"><b>${t.n.Supports} av ${t.rated}</b> tiltak har støtte i forskning</p><p class="small">For få tiltak til å regne ut en prosent. Det trengs minst ${MIN_RATED}.</p>`
    : `<p class="score"><b>${t.share} %</b> av tiltakene har støtte i forskning</p><p class="small">${t.n.Supports} av ${t.rated} vurderbare tiltak.</p>`;
  return `${head}${spread(t)}${progress}`;
}

function seatMap() {
  const reps = people.filter(p => p.role === "representative")
    .sort((a, b) => LEFT_TO_RIGHT.indexOf(a.party) - LEFT_TO_RIGHT.indexOf(b.party) || a.proposals.length - b.proposals.length);
  const rows = 7, inner = 215, gap = 41, radii = [...Array(rows)].map((_, i) => inner + i * gap);
  const total = radii.reduce((a, b) => a + b);
  const counts = radii.map(r => Math.round(reps.length * r / total));
  counts[rows - 1] += reps.length - counts.reduce((a, b) => a + b);
  const seats = radii.flatMap((r, i) => [...Array(counts[i])].map((_, j) => {
    const t = Math.PI * j / (counts[i] - 1);
    return { t, x: 500 - r * Math.cos(t), y: 505 - r * Math.sin(t) };
  })).sort((a, b) => a.t - b.t);
  const angles = {};
  const circles = reps.map((p, i) => {
    const s = seats[i], n = p.proposals.length;
    (angles[p.party] ||= []).push(s.t);
    const fill = n === 0 ? "var(--bg)" : n < 10 ? `color-mix(in srgb,var(--${p.party}) 45%,var(--bg))` : `var(--${p.party})`;
    return `<circle class="seat" data-s="${esc(p.slug)}" cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="13.5" fill="${fill}" stroke="var(--${p.party})"/>`;
  }).join("");
  const labels = Object.entries(angles).filter(([, t]) => t.length > 1).map(([party, t]) => {
    const mid = t.reduce((a, b) => a + b) / t.length, r = inner + rows * gap + 4;
    return `<text class="plab" x="${(500 - r * Math.cos(mid)).toFixed(1)}" y="${(511 - r * Math.sin(mid)).toFixed(1)}">${party}</text>`;
  }).join("");
  return `<div class="hall"><svg viewBox="-24 -14 1048 540" role="img" aria-label="Plassene til ${reps.length} representanter, gruppert etter parti og tonet etter antall egne forslag. Siden Politikere viser det samme som liste.">${labels}${circles}</svg>
    <div class="desk" id="desk"></div></div>
    <div class="key"><span><i></i>Ingen egne forslag</span><span><i class="half"></i>1 til 9</span><span><i class="full"></i>10 eller flere</span></div><p class="small keynote">Tonet etter antall egne forslag. Gruppert etter parti, ikke etter den virkelige plasseringen i salen.</p>`;
}

function home(_, view) {
  const reps = people.filter(p => p.role === "representative"), t = tally(proposals), gov = tally(proposals.filter(isGov));
  const parties = LEFT_TO_RIGHT.map(id => ({ id, t: tally(proposals.filter(p => p.proposers.some(x => x.party === id))) }));
  const bar = ({ id, t }) => ({ label: partyName(id), n: t.rated < MIN_RATED ? 0 : t.share, text: t.rated < MIN_RATED ? shortScore(t) : `${t.share} % (${shortScore(t)})`, href: `#party-${id}`, style: colour(id) });
  const opening = term.id ? `<h1>Hvor evidensbasert var politikken i 2021–2025?</h1>
      <p>Her er forslagene fra forrige stortingsperiode, vurdert etter de samme reglene som dagens. Periodene holdes fra hverandre. <a href="#compare">Sammenlign dem</a></p>` : `<h1>Hvor evidensbasert er norsk politikk?</h1>
      <p>Denne nettsiden evaluerer hvor evidensbaserte forslag fra stortingsrepresentanter og regjering er, brutt ned på fagområder og partier.</p>
      <p>Dataene starter i oktober 2021. Nettsiden er et pilotprosjekt som vil oppdateres og forbedres kontinuerlig.</p>
      <p>Laget av <a href="#about">Tore Wig</a>, professor i statsvitenskap ved Universitetet i Oslo, med Claude Opus 5.6.</p>`;
  main.innerHTML = `<div class="top"><div class="wrap hero"><div>${opening}
      <p class="score"><b>${Math.round(index.headline[0].index)} av 100</b>på evidensindeksen</p>
      <p>Indeksen viser hvor sterk støtte forslagene har i forskning. Den er trolig litt for lav, fordi forskning kan være oversett: Et sannsynlig spenn er ${range(index.headline[0])}. ${num(t.n.Supports)} av ${num(t.rated)} vurderbare tiltak har støtte. <a href="#index">Se utviklingen uke for uke</a> eller <a href="#areas">hvert saksområde</a></p>
      <p>${t.waiting ? `Foreløpig er ${num(t.rated + t.unratable)} av ${num(t.all)} tiltak gjennomgått. ` : `Alle ${num(t.all)} tiltak ${term.since} er gjennomgått. `}Vurderingene er gjort av Claude Opus 5.6, en KI-modell.</p>
      <p class="actions"><a class="button" href="#proposals">Se alle forslag og vurderinger</a><a href="#politicians">Finn en politiker</a><a href="#government">Se regjeringen</a></p></div>
      <div>${seatMap()}</div></div></div>
    <section class="wrap"><h2>${term.id ? "Indeksen gjennom stortingsperioden" : "Indeksen siden oktober 2021"}</h2>${trendChart(term.id ? index.trend : allTrend())}</section>
    ${topList()}
    <section class="wrap"><div class="two"><div><h2>Hva forskningen sier om tiltakene</h2>${spread(t)}
      <p class="small">${num(t.unratable)} tiltak kan ikke vurderes, fordi de ikke har en virkning som kan testes.${t.waiting ? ` ${num(t.waiting)} tiltak venter.` : ""} <a href="#method">Slik vurderes tiltakene</a></p></div>
      <div><h2>Andel tiltak med støtte, etter parti</h2>${bars(parties.map(bar), 100)}<p class="small">Partiene vurderes etter representantenes egne forslag. Regjeringen vurderes for seg: ${gov.n.Supports} av ${gov.rated} vurderbare tiltak (${gov.share} %) har støtte. <a href="#government">Se regjeringens forslag</a></p><p class="small soft">Bruk ikke tallene til å rangere partier. For lite forskning trekker scoren ned, og kan skyldes at søkene ikke fant studien. Et tiltak fra flere partier teller hos alle. Partier med færre enn ${MIN_RATED} vurderbare tiltak får ingen prosent.${t.waiting ? " Tallene kan endre seg når flere saksområder er gjennomgått." : ""}</p></div></div></section>
    <section class="wrap"><h2>${term.id ? "Siste forslag i perioden" : "Nyeste forslag"}</h2><ul class="list">${proposals.slice(0, 6).map(proposalItem).join("")}</ul>
      <p style="margin-top:12px"><a href="#proposals">Alle ${num(proposals.length)} forslag</a></p></section>
    ${term.id ? "" : `<section class="wrap" id="about-site"><h2>Hvem står bak</h2>
      <p>Tore Wig er professor ved Institutt for statsvitenskap ved Universitetet i Oslo. Forskningen handler om demokratisering, væpnet konflikt og politikk i diktaturer, med vekt på kvantitative metoder og årsaksanalyse. Wig fikk Fridtjof Nansens pris for yngre forskere i 2024 og er medforfatter av bøkene «One Road to Riches?» og «The Deep Roots of Modern Democracy». <a href="https://www.sv.uio.no/isv/personer/vit/torewig/">Les mer hos universitetet</a></p>
      <p>Claude Opus 5.6, en KI-modell fra Anthropic, har bygget nettstedet, funnet studiene og skrevet vurderingene.</p></section>`}`;
  if (view === "about") setTimeout(() => document.getElementById("about-site").scrollIntoView());
  if (view === "toppliste") setTimeout(() => document.getElementById("top-list")?.scrollIntoView());
  wireTrend(term.id ? index.trend : allTrend());
  const desk = document.getElementById("desk"), svg = main.querySelector(".hall svg");
  const rest = `<b>${num(reps.length)} plasser</b>Pek på en for å se navnet`;
  desk.innerHTML = rest;
  const show = e => {
    const seat = e.target.closest(".seat");
    svg.querySelector(".on")?.classList.remove("on");
    if (!seat) { desk.innerHTML = rest; return; }
    const p = personBySlug[seat.dataset.s];
    seat.classList.add("on");
    desk.innerHTML = `<b>${esc(fullName(p))}</b>${esc(partyName(p.party))}<br>${plural(p.proposals.length, "eget forslag", "egne forslag")}`;
  };
  svg.addEventListener("pointerover", show);
  svg.addEventListener("pointerleave", () => show({ target: svg }));
  svg.addEventListener("click", e => { const s = e.target.closest(".seat"); if (s) location.hash = address(`person-${s.dataset.s}`); });
}

const monthYear = iso => new Date(iso + "T12:00").toLocaleDateString("nb-NO", { month: "long", year: "numeric" });
const shortDay = iso => new Date(iso + "T12:00").toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
const range = r => `${Math.round(r.low)} til ${Math.round(r.high)}`;
const samplingRange = r => `${Math.round(r.sampling_low)} til ${Math.round(r.sampling_high)}`;
// The drawing is narrower on phones, so its text stays readable
const CHART = { w: 900, h: 300, left: 30, right: 36, top: 14, bottom: 30 };
// Both terms on one time line. Each has its own line, and the weeks between them have no value
function allTrend() {
  const from = index.trend[0].week, between = [], d = new Date(earlierTrend.at(-1).week + "T12:00Z");
  for (d.setUTCDate(d.getUTCDate() + 7); d.toISOString().slice(0, 10) < from; d.setUTCDate(d.getUTCDate() + 7)) between.push({ week: d.toISOString().slice(0, 10), index: null, between: true });
  return [...earlierTrend, ...between, ...index.trend];
}
function trendScale(rows) {
  CHART.w = innerWidth < 600 ? 380 : 900;
  CHART.h = innerWidth < 600 ? 230 : 300;
  const max = Math.ceil(Math.max(...rows.map(r => r.high ?? 0)) / 10) * 10, last = rows.length - 1;
  return { max, x: i => CHART.left + (CHART.w - CHART.left - CHART.right) * i / Math.max(1, last), y: v => CHART.h - CHART.bottom - (CHART.h - CHART.top - CHART.bottom) * v / max };
}
const hasIndex = r => r.index != null;
// Weeks without enough proposals leave a gap in the line
function trendChart(rows = index.trend) {
  const { max, x, y } = trendScale(rows), runs = [], turn = rows.findIndex(r => r.between);
  rows.forEach((r, i) => { if (hasIndex(r)) (i && hasIndex(rows[i - 1]) ? runs.at(-1) : (runs.push([]), runs.at(-1))).push(i); });
  const pt = (i, k) => `${x(i).toFixed(1)},${y(rows[i][k]).toFixed(1)}`;
  const ticks = [...Array(max / 10 + 1)].map((_, i) => i * 10);
  const long = rows.length > 60;
  const months = rows.map((r, i) => [r.week, i]).filter(([w], i) => (i === 0 ? +w.slice(8) < 20 : w.slice(5, 7) !== rows[i - 1].week.slice(5, 7)) && (!long || (turn > 0 ? /-01-/ : /-0[17]-/).test(w)));
  const end = rows.length - 1, last = rows[end];
  const gap = rows.findIndex((r, i) => i && !hasIndex(r)), gapEnd = gap < 0 ? -1 : rows.findIndex((r, i) => i > gap && hasIndex(r));
  return `<div class="trend"><svg id="trend" viewBox="0 0 ${CHART.w} ${CHART.h}" role="img" aria-label="Evidensindeksen ${turn > 0 ? "siden oktober 2021 " : ""}for de siste ${index.trend_weeks} ukene, regnet ut hver uke. Tallene står i tabellen på indekssiden.">
    ${ticks.map(t => `<line class="grid" x1="${CHART.left}" x2="${CHART.w - CHART.right}" y1="${y(t)}" y2="${y(t)}"/><text x="${CHART.left - 8}" y="${y(t) + 5}" text-anchor="end">${t}</text>`).join("")}
    ${months.map(([w, i]) => `<text x="${x(i)}" y="${CHART.h - 6}" text-anchor="middle">${new Date(w + "T12:00").toLocaleDateString("nb-NO", { month: "short" }).replace(".", "")}${long ? ` ${w.slice(2, 4)}` : ""}</text>`).join("")}
    ${runs.map(r => `${["", "sampling_"].map(k => `<polygon class="band" points="${r.map(i => pt(i, k + "high")).concat([...r].reverse().map(i => pt(i, k + "low"))).join(" ")}"/>`).join("")}<polyline class="line" points="${r.map(i => pt(i, "index")).join(" ")}"/>`).join("")}
    ${gapEnd > 0 && x(gapEnd) - x(gap) > 60 ? `<text x="${(x(gap) + x(gapEnd - 1)) / 2}" y="${y(max / 2)}" text-anchor="middle"><tspan x="${(x(gap) + x(gapEnd - 1)) / 2}">For få</tspan><tspan x="${(x(gap) + x(gapEnd - 1)) / 2}" dy="1.2em">forslag</tspan></text>` : ""}
    ${hasIndex(last) ? `<circle class="mark" cx="${x(end)}" cy="${y(last.index)}" r="5"/><text x="${x(end) + 10}" y="${y(last.index) + 5}" style="fill:var(--ink);font-weight:700">${Math.round(last.index)}</text>` : ""}
    ${turn > 0 ? `<line class="turn" x1="${x(turn)}" x2="${x(turn)}" y1="${CHART.top}" y2="${CHART.h - CHART.bottom}"/><text x="${x(turn) - 6}" y="${CHART.top + 10}" text-anchor="end">2021–2025</text><text x="${x(turn) + 6}" y="${CHART.top + 10}">Nå</text>` : ""}
    <g id="cross" visibility="hidden"><line class="cross" y1="${CHART.top}" y2="${CHART.h - CHART.bottom}"/><circle class="mark" r="5"/></g></svg>
    <output id="trend-text"></output>
    <p class="small soft">Hvert punkt gjelder forslag fra de ${index.trend_weeks} ukene før, mens hovedtallet gjelder ${turn > 0 ? "bare perioden" : "hele perioden"} ${term.since}. Aksen stopper på ${max}, men skalaen går til 100. Sakene skifter gjennom året, så små utslag betyr ikke at politikken har endret seg.${long && gap > 0 ? " Linjen brytes der det var for få forslag." : ""}</p>${turn > 0 ? `
    <p class="small soft"><strong>To stortingsperioder:</strong> Dataene starter i oktober 2021, og første punkt kommer etter ${index.trend_weeks} uker. Periodene er vurdert og kontrollert hver for seg. Kontrollen fant mer oversett forskning for 2021–2025, så usikkerheten er ikke den samme. <a href="#compare">Sammenlign periodene</a></p>` : ""}
    <p class="small soft"><strong>Usikkerheten:</strong> Det smale feltet rundt linjen er et 95 % konfidensintervall fra klynge-bootstrapping. Hele forslag, med alle tiltakene sine, trekkes på nytt 2&nbsp;000 ganger. Det brede feltet legger til en simulering av at KI-en kan ha oversett forskning eller vurdert feil. Det strekker seg mest oppover, fordi nye søk oftest fant mer støtte. <a href="#index-method">Slik er det regnet ut</a></p></div>`;
}
function wireTrend(rows = index.trend) {
  const svg = document.getElementById("trend"), out = document.getElementById("trend-text"), cross = document.getElementById("cross");
  const { x, y } = trendScale(rows);
  const say = i => {
    const r = rows[i];
    if (r.between) { out.innerHTML = `<strong>Ingen verdi</strong> i uken fram til ${day(r.week)}. En ny stortingsperiode begynte i oktober 2025, og kurven starter på nytt etter ${index.trend_weeks} uker.`; return; }
    out.innerHTML = `<strong>${hasIndex(r) ? `${Math.round(r.index)} av 100` : "Ingen verdi"}</strong> i uken fram til ${day(r.week)}. ${hasIndex(r) ? `95&nbsp;% intervall: ${samplingRange(r)}, med mulige feil i vurderingene ${range(r)}. ` : ""}${plural(r.measures, "vurderbart tiltak", "vurderbare tiltak")} fra ${plural(r.proposals, "forslag")}.`;
  };
  const rest = () => { cross.setAttribute("visibility", "hidden"); say(term.id ? rows.findLastIndex(hasIndex) : rows.length - 1); };
  svg.addEventListener("pointermove", move);
  svg.addEventListener("pointerdown", move);
  svg.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") rest(); });
  function move(e) {
    const box = svg.getBoundingClientRect(), px = (e.clientX - box.left) * CHART.w / box.width;
    const i = Math.max(0, Math.min(rows.length - 1, Math.round((px - x(0)) / (x(1) - x(0)))));
    say(i);
    cross.setAttribute("visibility", "visible");
    const [line, dot] = cross.children;
    line.setAttribute("x1", x(i)); line.setAttribute("x2", x(i));
    dot.setAttribute("cx", x(i)); dot.setAttribute("cy", hasIndex(rows[i]) ? y(rows[i].index) : -99);
  }
  rest();
}
function rangeList(rows) {
  const max = Math.ceil(Math.max(...rows.map(r => r.high ?? 0)) / 10) * 10;
  return `<ul class="ranges">${rows.map(r => `<li${r.colour ? ` style="${r.colour}"` : ""}><span>${r.label}</span>${hasIndex(r)
    ? `<span class="plot"><i style="left:${100 * r.low / max}%;width:${100 * (r.high - r.low) / max}%"></i><i class="in" style="left:${100 * r.sampling_low / max}%;width:${100 * (r.sampling_high - r.sampling_low) / max}%"></i><b style="left:${100 * r.index / max}%"></b></span><span class="n"><strong>${Math.round(r.index)}</strong> (${range(r)})</span>
      <span class="soft">${r.measures} vurderbare tiltak, ${Math.round(100 * r.too_little / r.measures)} % med for lite forskning</span>`
    : `<span></span><span class="n">Ingen verdi</span><span class="soft">${plural(r.measures, "vurderbart tiltak", "vurderbare tiltak")}. Det trengs minst ${index.min_group}.</span>`}</li>`).join("")}</ul><p class="small soft" style="margin-top:10px">Prikken er indeksen. Den mørke streken er intervallet fra klynge-bootstrapping, og den lyse, med tallene i parentes, tar også med mulige feil i vurderingene. Skalaen i figuren går fra 0 til ${max}.</p>`;
}
const areaRows = () => [...index.areas].sort((a, b) => (b.index ?? -1) - (a.index ?? -1)).map(r => ({ ...r, label: `<a href="#areas-${encodeURIComponent(r.group)}">${esc(r.group)}</a>` }));
function areaPage(id) {
  const rows = areaRows(), pct = (n, t) => Math.round(100 * n / t.rated);
  const card = r => {
    const list = proposals.filter(p => p.area === r.group), t = tally(list), n = t.n;
    const measures = list.flatMap(p => p.measures.filter(m => m.direction && m.direction !== "Too little evidence").map(m => ({ p, m })))
      .sort((a, b) => Object.keys(DIRECTIONS).indexOf(a.m.direction) - Object.keys(DIRECTIONS).indexOf(b.m.direction));
    return `<section class="wrap area" id="area-${encodeURIComponent(r.group)}"><h2>${esc(r.group)}</h2>
      ${hasIndex(r) ? `<p class="score"><b>${Math.round(r.index)} av 100</b>på evidensindeksen, sannsynlig spenn ${range(r)}</p>` : `<p><strong>For få tiltak til en indeks.</strong> Det trengs minst ${index.min_group} som kan vurderes.</p>`}
      <p>${t.rated ? `${n.Supports} av ${plural(t.rated, "vurderbart tiltak", "vurderbare tiltak")} har støtte i forskning (${pct(n.Supports, t)} %). For ${n["Too little evidence"]} (${pct(n["Too little evidence"], t)} %) er det for lite forskning. ` : ""}${plural(t.unratable, "tiltak")} kan ikke vurderes.</p>
      ${t.rated ? `<div class="split" role="img" aria-label="${Object.entries(DIRECTIONS).map(([d, l]) => `${l}: ${n[d]}`).join(", ")}">${Object.keys(DIRECTIONS).filter(d => n[d]).map(d => `<i data-d="${d}" style="flex:${n[d]}"></i>`).join("")}</div>
      <p class="small splitkey">${Object.entries(DIRECTIONS).map(([d, l]) => `<span><i data-d="${d}"></i>${l}: ${n[d]}</span>`).join("")}</p>` : ""}
      ${measures.length ? `<details><summary>Vis ${plural(measures.length, "tiltak")} der forskningen gir et svar</summary><ul class="list">${measures.map(({ p, m }) => `<li><a href="#proposal-${esc(p.id)}"><b>${tag(m)}${esc(clip(m.text))}</b><span class="meta"><span>${esc(p.title)}</span></span></a></li>`).join("")}</ul></details>` : ""}
      <p><a class="area-all" data-area="${esc(r.group)}" href="#proposals">Alle ${plural(list.length, "forslag")} på området</a></p></section>`;
  };
  main.innerHTML = `<div class="top"><div class="wrap"><h1>Hvor evidensbasert er hvert saksområde?</h1>
      <p>Regnet ut fra KI-vurderingene av alle forslag ${term.since}, fra både representanter og regjering. Saksområdene følger komiteene på Stortinget.</p></div></div>
    <section class="wrap"><h2>Alle saksområdene</h2>${rangeList(rows)}
      <p>Områdene står etter indeksen, men spennene overlapper mye. Små forskjeller bør derfor ikke tolkes som at ett område er mer evidensbasert enn et annet. Noen områder er også lettere å forske på enn andre.</p></section>
    ${rows.map(card).join("")}`;
  for (const a of main.querySelectorAll(".area-all")) a.addEventListener("click", () => remember("proposals", { area: a.dataset.area }));
  if (id) document.getElementById("area-" + encodeURIComponent(id))?.scrollIntoView();
}
function indexPage() {
  const h = index.headline[0], little = Math.round(100 * h.too_little / h.measures);
  const { missed, wrong } = index.recheck, sum = x => Object.values(x).reduce((a, b) => a + b);
  const missedAll = sum(missed), found = missedAll - missed.stay, checked = missedAll + sum(wrong);
  const names = { representatives: "Stortingsrepresentantene", government: `<a href="#government">Regjeringen</a>` };
  const senders = [...index.senders].reverse().map(r => ({ ...r, label: names[r.group] }));
  const parties = LEFT_TO_RIGHT.map(id => ({ id, r: index.parties.find(r => r.group === id) })).filter(x => x.r)
    .map(({ id, r }) => ({ ...r, label: `<a href="#party-${id}">${esc(partyName(id))}</a>`, colour: colour(id) }));
  main.innerHTML = `<div class="top"><div class="wrap"><h1>Evidensindeksen</h1>
      <p class="figure">${Math.round(h.index)}<small>av 100</small></p>
      <p style="margin-top:12px"><strong>Tallet er trolig litt lavt.</strong> Når vi regner med at KI-en kan ha oversett forskning eller vurdert feil, går 95 % usikkerhetsintervallet fra ${range(h)}. Uten slike feil går det fra ${samplingRange(h)}.</p><p>Indeksen gjelder ${num(h.measures)} vurderbare tiltak i ${num(h.proposals)} forslag fra stortingsrepresentanter og regjering ${term.since}, fram til ${day(index.week)}.</p>
      <p>Indeksen er 100 hvis randomiserte studier støtter alle tiltakene, og 0 hvis ingen av dem har støtte. <a href="#method">Slik regnes den ut</a></p></div></div>
    <section class="wrap"><h2>Uke for uke</h2>${trendChart()}
      <details><summary>Vis tallene i en tabell</summary><table><thead><tr><th>Uke fram til</th><th>Indeks</th><th>95 % intervall</th><th>Med mulige feil</th><th>Vurderbare tiltak</th><th>For lite forskning</th></tr></thead><tbody>${[...index.trend].reverse().map(r => `<tr><td><strong>${day(r.week)}</strong></td><td data-l="Indeks">${hasIndex(r) ? Math.round(r.index) : "Ingen verdi"}</td><td data-l="95 % intervall">${hasIndex(r) ? samplingRange(r) : ""}</td><td data-l="Med mulige feil">${hasIndex(r) ? range(r) : ""}</td><td data-l="Vurderbare tiltak">${r.measures}</td><td data-l="For lite forskning">${hasIndex(r) ? `${Math.round(100 * r.too_little / r.measures)} %` : ""}</td></tr>`).join("")}</tbody></table></details></section>
    <section class="wrap"><h2>Oversett forskning trekker indeksen ned</h2>
      <p>KI-en vurderte ${num(checked)} tilfeldig trukne begrunnelser på nytt, med nye søk og uten å slå opp det gamle svaret. ${found} av ${missedAll} med for lite forskning fikk da støtte eller blandede funn. Skjer det samme for resten, er den riktige verdien trolig noe høyere enn ${Math.round(h.index)}. Midten av simuleringene er <strong>${Math.round(h.middle)}</strong>.</p>
      <p>Spennet avhenger av hvor ofte vurderingene er feil:</p>
      <table><thead><tr><th>Feil i vurderingene</th><th>Midten</th><th>95 % intervall</th></tr></thead><tbody>${index.sensitivity.map(x => `<tr><td><strong>${{ 0.5: "Halvparten så ofte", 1: "Som i kontrollen", 2: "Dobbelt så ofte" }[x.scale]}</strong></td><td data-l="Midten">${Math.round(x.middle)}</td><td data-l="95 % intervall">${range(x)}</td></tr>`).join("")}</tbody></table>
      <p class="small soft" style="margin-top:10px"><a href="#index-method">Slik er simuleringen laget</a></p></section>
    <section class="wrap"><h2>${little} % av tiltakene har for lite forskning, og det trekker indeksen ned</h2>
      <p>For lite forskning gir 0 poeng, fordi støtten ikke er dokumentert. Det betyr ikke at tiltaket er dårlig. Noen ganger betyr det bare at søket ikke fant studien.</p>
      <p>Uten disse tiltakene ville indeksen vært <strong>${Math.round(h.index_known)}</strong>, men da ut fra bare ${num(h.measures - h.too_little)} tiltak. Hvis nivå 1 til 3 i evidenshierarkiet telte likt, ville den vært <strong>${Math.round(h.index_equal)}</strong>.</p></section>
    <section class="wrap"><h2>Representantene og regjeringen</h2>${rangeList(senders)}<p>De to gruppene foreslår ulike typer tiltak, og regjeringen har få som kan vurderes. Forskjellen sier derfor lite om hvem som er mest evidensbasert.</p></section>
    <section class="wrap"><h2>Etter saksområde</h2>${rangeList(areaRows())}<p><a href="#areas">Se hva som ligger bak tallene for hvert saksområde</a></p></section>
    <section class="wrap"><h2>Etter parti</h2><p>Gjelder bare representantenes egne forslag. Bruk ikke tallene til å rangere partier. Intervallene er brede, og partiene foreslår tiltak på ulike områder. Et tiltak fra flere partier teller hos alle.</p>${rangeList(parties)}</section>
    <section class="wrap"><h2>Hva indeksen ikke måler</h2><p>Den gjelder forslag, ikke vedtatt politikk. Statsbudsjettet og endringer i det er ikke med. Den sier heller ikke om målene er gode. Vurderingene bak er gjort av Claude Opus 5.6, en KI-modell.</p></section>`;
  wireTrend();
}

// Both terms side by side, from their index files
async function compare() {
  main.innerHTML = `<p class="wrap load">Laster begge periodene …</p>`;
  let old, now;
  try { [old, now] = await Promise.all([get("index", "2021-2025"), get("index", "")]); } catch {
    main.innerHTML = `<div class="wrap load"><h1>Fikk ikke lastet dataene</h1><p>Last siden på nytt.</p></div>`;
    return;
  }
  if (parse().page !== "compare") return;
  const a = old.headline[0], b = now.headline[0], pct = (n, h) => `${Math.round(100 * n / h.measures)} %`;
  const missed = i => { const m = i.recheck.missed, all = m.stay + m.Supports + m.Mixed + m.Contradicts; return `${all - m.stay} av ${all}`; };
  const line = (label, f) => `<tr><td><strong>${label}</strong></td><td data-l="2021–2025">${f(a, old)}</td><td data-l="Siden oktober 2025">${f(b, now)}</td></tr>`;
  const pairs = (key, name) => rangeList([...new Set([...now[key], ...old[key]].map(r => r.group))]
    .map(g => [g, old[key].find(r => r.group === g), now[key].find(r => r.group === g)]).filter(([, x, y]) => x && y && (hasIndex(x) || hasIndex(y)))
    .sort((x, y) => (y[2].index ?? -1) - (x[2].index ?? -1))
    .flatMap(([g, x, y]) => [{ ...x, label: `<strong>${name(g)}</strong> 2021–2025` }, { ...y, label: `<span class="again">${name(g)}</span> siden oktober 2025` }]));
  main.innerHTML = `<div class="top"><div class="wrap"><h1>To stortingsperioder side om side</h1>
      <p>Evidensindeksen er <strong>${Math.round(a.index)}</strong> for 2021–2025 og <strong>${Math.round(b.index)}</strong> for perioden siden oktober 2025. ${a.sampling_low < b.sampling_high && b.sampling_low < a.sampling_high ? "Intervallene overlapper, så tallene viser ikke at politikken har blitt mer eller mindre evidensbasert." : "Intervallene fra klynge-bootstrapping overlapper ikke, men forskjellen kan også skyldes ulike saker og feil i vurderingene."}</p></div></div>
    <section class="wrap"><h2>Hovedtallene</h2><table><thead><tr><th></th><th>2021–2025</th><th>Siden oktober 2025</th></tr></thead><tbody>
      ${line("Evidensindeksen", h => `${Math.round(h.index)} av 100`)}
      ${line("95 % intervall", samplingRange)}
      ${line("Med mulige feil", range)}
      ${line("Vurderbare tiltak", h => num(h.measures))}
      ${line("Støtter", h => pct(h.supports, h))}
      ${line("Blandet", h => pct(h.mixed, h))}
      ${line("Taler imot", h => pct(h.contradicts, h))}
      ${line("For lite forskning", h => pct(h.too_little, h))}
      ${line("Oversett i kontrollen", (h, i) => missed(i))}</tbody></table>
      <p class="small soft" style="margin-top:10px">Den siste raden viser hvor mange tilfeldig trukne vurderinger med for lite forskning som fikk et annet svar ved et nytt søk.</p></section>
    <section class="wrap"><h2>Hva du bør vite før du sammenligner</h2>
      <ul><li>Reglene, formelen og kravet til søk er de samme. Forskning teller uansett når den kom ut, også etter forslaget. <a href="#terms-method">Hvorfor</a></li>
      <li>Kontrollen fant mer oversett forskning for 2021–2025. Derfor ligger intervallet med mulige feil høyere der.</li>
      <li>Den første perioden er fire hele år. Den andre er ikke ferdig, og sakene er ikke de samme.</li>
      <li>For 2021–2025 er fagfelt og styrke satt med faste regler. Det påvirker ikke indeksen. <a data-term="2021-2025" href="#thoroughness">Les mer om vurderingene</a></li></ul></section>
    <section class="wrap"><h2>Representantene og regjeringen</h2>${pairs("senders", g => g === "government" ? "Regjeringen" : "Representantene")}</section>
    <section class="wrap"><h2>Etter saksområde</h2>${pairs("areas", esc)}</section>
    <section class="wrap"><h2>Etter parti</h2><p>Gjelder representantenes egne forslag. Bruk ikke tallene til å rangere partier. Partier uten nok vurderbare tiltak i begge periodene er utelatt.</p>${pairs("parties", g => esc(partyName(g)))}</section>`;
}

const options = (list, value) => list.map(([v, t]) => `<option value="${esc(v)}"${v === value ? " selected" : ""}>${esc(t)}</option>`).join("");
const partyOptions = () => [["", "Alle partier"], ...LEFT_TO_RIGHT.map(p => [p, partyName(p)])];

function filterPage(key, intro, fields, render) {
  const saved = recall(key);
  main.innerHTML = `<div class="top"><div class="wrap">${intro}</div></div><section class="wrap"><form id="${key}-form" role="search">${fields(saved)}</form><p id="count" class="soft" role="status"></p><div id="results"></div></section>`;
  const form = main.querySelector("form");
  const run = () => { const v = Object.fromEntries(new FormData(form)); remember(key, v); render(v); };
  form.addEventListener("input", run);
  form.addEventListener("submit", e => e.preventDefault());
  run();
}

// 95 % interval for a share, resampling whole proposals. Seeded, so the page shows the same numbers every time
function shareInterval(list) {
  const c = list.map(p => { const t = tally([p]); return [t.n.Supports, t.rated]; }).filter(x => x[1]);
  let seed = 1;
  const pick = () => { seed = (seed * 48271) % 2147483647; return c[Math.floor(seed / 2147483647 * c.length)]; };
  const draws = [...Array(2000)].map(() => {
    let yes = 0, n = 0;
    for (let i = 0; i < c.length; i++) { const x = pick(); yes += x[0]; n += x[1]; }
    return 100 * yes / n;
  }).sort((a, b) => a - b);
  return { low: draws[50], high: draws[1949] };
}

// Ranked on the rounded share that is shown, so equal percentages share a place
function topList() {
  const able = people.map(p => ({ p, t: tally(p.proposals) })).filter(x => x.t.rated >= index.min_group)
    .sort((a, b) => b.t.share - a.t.share || a.p.last.localeCompare(b.p.last, "nb"));
  if (able.length < TOP) return "";
  const top = able.filter(x => x.t.share >= able[TOP - 1].t.share).map(x => ({ ...x, place: 1 + able.filter(y => y.t.share > x.t.share).length, r: shareInterval(x.p.proposals) }));
  const max = Math.ceil(Math.max(...top.map(x => x.r.high)) / 10) * 10;
  const sum = top.reduce((n, x) => n + x.t.rated, 0), unique = tally([...new Set(top.flatMap(x => x.p.proposals))]).rated;
  return `<section class="wrap" id="top-list"><h2>Topp ${TOP}: politikerne med størst andel tiltak med støtte</h2>
    <p>Listen omfatter de ${able.length} politikerne med minst ${index.min_group} vurderbare tiltak. Lik prosent gir delt plass.</p>
    <ol class="ranges">${top.map(({ p, t, place, r }) => `<li style="${colour(p.party)}"><span>${place}. <a href="#person-${esc(p.slug)}">${esc(fullName(p))}</a> (${esc(p.party)})</span>
      <span class="plot"><i class="in" style="left:${100 * r.low / max}%;width:${100 * (r.high - r.low) / max}%"></i><b style="left:${100 * t.share / max}%"></b></span><span class="n"><strong>${t.share} %</strong></span>
      <span class="soft">${t.n.Supports} av ${t.rated} tiltak har støtte. 95 % intervall: ${Math.round(r.low)} til ${Math.round(r.high)} %</span></li>`).join("")}</ol>
    <p class="small soft" style="margin-top:10px">Prikken er andelen, og streken er intervallet fra klynge-bootstrapping. Figuren går fra 0 til ${max} %. Der intervallene overlapper mye, er rekkefølgen usikker. Mulige feil i KI-vurderingene er ikke regnet med.</p>
    <p class="small soft">Listen måler forslagene, ikke personen. Et forslag teller likt for alle som står bak det: De ${num(sum)} tiltakene på listen er ${num(unique)} når hvert tiltak telles én gang. For lite forskning trekker andelen ned, så saksområdet påvirker plasseringen. <a href="#method">Slik regnes scoren ut</a></p></section>`;
}

function politicians() {
  filterPage("politicians", `<h1>Politikere</h1><p>${term.id ? `De ${people.filter(p => p.role === "representative").length} valgte representantene og ${people.filter(p => p.role === "deputy").length} vararepresentanter som la fram forslag. Statsrådene har ingen egne sider for denne perioden.` : `De ${people.length} medlemmene av Stortinget og regjeringen. Statsråder vurderes etter forslagene fra departementet sitt.`} «3 av 7» betyr at 3 av 7 vurderbare tiltak har støtte i forskning. En strek betyr at ingen egne tiltak er vurdert. <a href="#toppliste">Se topplisten</a></p>`,
    v => `<label class="wide">Navn eller fylke<input id="pol-q" name="q" type="search" value="${esc(v.q)}" autocomplete="off"></label>
      <label>Parti<select id="pol-party" name="party">${options(partyOptions(), v.party)}</select></label>
      <label>Rolle<select id="pol-role" name="role">${options([["", "Alle"], ["representative", term.id ? "Valgte representanter" : "Stortinget"], term.id ? ["deputy", "Vararepresentanter"] : ["government", "Regjeringen"]], v.role)}</select></label>`,
    v => {
      const q = (v.q || "").toLowerCase().trim();
      const list = people.filter(p => (!v.party || p.party === v.party) && (!v.role || p.role === v.role) &&
        (!q || `${fullName(p)} ${p.county || ""} ${p.title || ""}`.toLowerCase().includes(q)))
        .sort((a, b) => a.last.localeCompare(b.last, "nb") || a.first.localeCompare(b.first, "nb"));
      document.getElementById("count").textContent = list.length ? plural(list.length, "politiker", "politikere") : "Ingen treff. Prøv et kortere navn eller et annet parti.";
      document.getElementById("results").innerHTML = `<ul class="list people">${list.map(p => `<li><a href="#person-${esc(p.slug)}"><span>${dot(p.party)}<strong>${esc(p.last)}</strong>, ${esc(p.first)}<span class="meta">${esc(p.party)}, ${esc(place(p))}</span></span><span class="n">${shortScore(tally(p.proposals))}</span></a></li>`).join("")}</ul>`;
    });
}

let shown = 40, matches = [];
function proposalList() {
  const committees = [...new Set(proposals.map(p => p.committee).filter(Boolean))].sort((a, b) => a.localeCompare(b, "nb"));
  const areaNames = [...new Set(proposals.map(p => p.area).filter(Boolean))].sort((a, b) => a.localeCompare(b, "nb"));
  filterPage("proposals", `<h1>Forslag</h1><p>Alle representantforslag og regjeringens lovforslag og andre proposisjoner ${term.since}, uten budsjettsakene. Trykk på et forslag for å se vurderingen av hvert tiltak, begrunnelsen og studiene.</p>`,
    v => `<label class="wide">Søk i titler, tiltak og navn<input id="pro-q" name="q" type="search" value="${esc(v.q)}" placeholder="for eksempel fastlege" autocomplete="off"></label>
      <label>Avsender<select id="pro-sender" name="sender">${options([["", "Alle"], ["representatives", "Stortingsrepresentanter"], ["government", "Regjeringen"]], v.sender)}</select></label>
      <label>Parti<select id="pro-party" name="party">${options(partyOptions(), v.party)}</select></label>
      <label>Saksområde<select id="pro-area" name="area">${options([["", "Alle saksområder"], ...areaNames.map(c => [c, c])], v.area)}</select></label>
      <label>Komité<select id="pro-committee" name="committee">${options([["", "Alle komiteer"], ...committees.map(c => [c, c]), ["-", noCommittee()]], v.committee)}</select></label>
      <label>Forskningen<select id="pro-show" name="show">${options([["", "Alle forslag"], ["Supports", "Støtter minst ett tiltak"], ["Mixed", "Er blandet for minst ett tiltak"], ["Contradicts", "Taler imot minst ett tiltak"], ["Too little evidence", "For lite forskning om minst ett tiltak"], ["randomised", "Randomisert studie bak minst ett tiltak"], ["not ratable", "Har tiltak som ikke kan vurderes"], ["waiting", "Venter på vurdering"]], v.show)}</select></label>`,
    v => {
      const words = (v.q || "").toLowerCase().split(/\s+/).filter(Boolean);
      matches = proposals.filter(p => (!v.party || p.proposers.some(x => x.party === v.party)) &&
        (!v.sender || p.sender === v.sender) && (!v.area || p.area === v.area) && (!v.committee || (p.committee || "-") === v.committee) &&
        (!v.show || p.measures.some(m => m.status === v.show || m.direction === v.show || (v.show === "randomised" && isRandomised(m)))) &&
        words.every(w => p.search.includes(w)));
      shown = 40;
      drawMatches();
    });
}
function drawMatches() {
  document.getElementById("count").textContent = matches.length ? `${plural(matches.length, "forslag")} med ${plural(countMeasures(matches), "tiltak")}, nyeste først` : "Ingen treff. Prøv et annet ord eller færre filtre.";
  const box = document.getElementById("results");
  box.innerHTML = `<ul class="list" id="plist">${matches.slice(0, shown).map(proposalItem).join("")}</ul>${matches.length > shown ? `<button id="more" type="button">Vis ${Math.min(40, matches.length - shown)} til</button>` : ""}`;
  document.getElementById("more")?.addEventListener("click", () => {
    const from = shown; shown += 40; drawMatches();
    box.querySelectorAll("#plist>li>a")[from]?.focus();
  });
}

const place = p => p.title || p.county || "vararepresentant";
// Earlier parties in the term, and a link to the same person in the other term
function history(p) {
  const before = {};
  for (const x of p.proposals) { const then = x.proposers.find(y => y.slug === p.slug)?.party; if (then && then !== p.party) before[then] = (before[then] || 0) + 1; }
  const other = TERMS.find(t => t !== term);
  return Object.entries(before).map(([id, n]) => `<p class="small">${plural(n, "av forslagene", "av forslagene")} ble lagt fram for ${esc(partyName(id))}, og teller i det partiets score.</p>`).join("") +
    (otherPeople.has(p.slug) ? `<p class="small"><a data-term="${other.id}" href="#person-${esc(p.slug)}">Se samme person ${other.since}</a></p>` : "");
}

function person(slug) {
  const p = personBySlug[slug];
  if (!p) return missing();
  const list = p.proposals, minister = p.role === "government";
  const others = minister ? [...new Set(list.flatMap(x => x.ministers))].filter(x => x !== slug).map(x => personBySlug[x]) : [];
  const own = minister ? (list.length ? `${scorePanel(list)}<p class="small">Gjelder alle forslagene fra ${esc(list[0].ministry)} ${term.since}, også fra før en eventuell statsrådsendring.${others.length ? ` Departementet ledes også av ${others.map(x => `<a href="#person-${esc(x.slug)}">${esc(fullName(x))}</a>`).join(" og ")}, og scoren er felles.` : ""}</p>` : `<p><strong>Ingen egen score.</strong> Ingen av forslagene som er med, kommer fra et departement ${esc(p.last)} leder.</p>`)
    : list.length ? scorePanel(list) : `<p><strong>Ingen egen score.</strong> ${esc(p.last)} ${term.id ? "la ikke" : "har ikke lagt"} fram egne representantforslag ${term.since}.</p>`;
  main.innerHTML = `<div class="top"><div class="wrap"><h1>${esc(fullName(p))}</h1>
      <p>${dot(p.party)}<a href="#party-${esc(p.party)}">${esc(partyName(p.party))}</a>, ${esc(place(p))}</p>${history(p)}</div></div>
    <section class="wrap"><div class="two">
      <div class="panel"><h2>${minister ? "Forslag fra departementet" : "Egne forslag"}</h2>${own}</div>
      <div class="panel"><h2>Partiet: ${esc(PARTY[p.party] || p.party)}</h2>${scorePanel(ofParty(p.party))}</div></div>
      <p class="small soft" style="margin-top:14px">Vurdert av Claude Opus 5.6, en KI-modell. Scoren sier noe om tiltakene, ikke om personen er ærlig eller dyktig.</p></section>
    ${measureTable(list)}
    ${list.length ? `<section class="wrap"><div class="two"><div><h2>${plural(list.length, "forslag")}, ${plural(countMeasures(list), "tiltak")}</h2><ul class="list">${list.map(proposalItem).join("")}</ul></div>
      <div><h2>Komiteene som fikk dem</h2>${bars(committeeRows(list))}</div></div></section>` : ""}`;
}

const ofParty = id => proposals.filter(p => p.proposers.some(x => x.party === id));
const clip = s => s.length > 220 ? s.slice(0, 220).replace(/\s\S*$/, "") + " …" : s;
// What the score rests on, so a reader can check it
function measureTable(list) {
  const rows = Object.keys(DIRECTIONS).flatMap(d => list.flatMap(p => p.measures.filter(m => m.direction === d).map(m => ({ p, m }))));
  if (!rows.length) return "";
  return `<section class="wrap"><h2>Tiltakene bak scoren</h2><details><summary>Vis ${plural(rows.length, "tiltak")}</summary><ul class="list">${rows.map(({ p, m }) =>
    `<li><a href="#proposal-${esc(p.id)}"><b>${tag(m)}${esc(clip(m.text))}</b><span class="meta"><span>${esc(p.title)}</span></span></a></li>`).join("")}</ul></details></section>`;
}

function party(id) {
  if (!LEFT_TO_RIGHT.includes(id)) return missing();
  const members = people.filter(p => p.party === id && p.role === "representative").sort((a, b) => a.last.localeCompare(b.last, "nb"));
  const list = ofParty(id), deputies = people.filter(p => p.party === id && p.role === "deputy").sort((a, b) => a.last.localeCompare(b.last, "nb"));
  const row = p => `<li><a href="#person-${esc(p.slug)}"><span><strong>${esc(p.last)}</strong>, ${esc(p.first)}</span><span class="n">${shortScore(tally(p.proposals))}</span></a></li>`;
  main.innerHTML = `<div class="top"><div class="wrap"><h1>${esc(PARTY[id])}</h1><p>${dot(id)}${esc(id)}, ${plural(members.length, term.id ? "valgt representant" : "representant", term.id ? "valgte representanter" : "representanter")}. De ${term.id ? "la" : "har lagt"} fram ${plural(list.length, "forslag")} med ${plural(countMeasures(list), "tiltak")} ${term.since}.</p></div></div>
    <section class="wrap"><div class="two"><div class="panel"><h2>Partiets score</h2>${scorePanel(list)}<p class="small">Bygger på alle forslag som partiets representanter har lagt fram, alene eller med andre.${id === "A" || (term.id && id === "Sp") ? ` <a href="#government">Regjeringens forslag</a> vurderes for seg.` : ""} Partiprogram og stemmegivning er ikke med ennå.</p></div><div><h2>Komiteene som fikk forslagene</h2>${list.length ? bars(committeeRows(list)) : "<p>Ingen.</p>"}</div></div></section>
    ${measureTable(list)}
    <section class="wrap"><h2>Representantene</h2><p>Tallet er tiltak med støtte i forskning, av de egne tiltakene som kan vurderes.</p><ul class="list people">${members.map(row).join("")}</ul>${deputies.length ? `<h3 style="margin-top:24px">Vararepresentanter som la fram forslag</h3><ul class="list people">${deputies.map(row).join("")}</ul>` : ""}</section>
    ${list.length ? `<section class="wrap"><h2>${term.id ? "Siste forslag i perioden" : "Nyeste forslag"}</h2><ul class="list">${list.slice(0, 10).map(proposalItem).join("")}</ul>${list.length > 10 ? `<p style="margin-top:14px"><a id="all-party" href="#proposals">Alle ${plural(list.length, "forslag")} fra ${esc(PARTY[id])}</a></p>` : ""}</section>` : ""}`;
  document.getElementById("all-party")?.addEventListener("click", () => remember("proposals", { party: id }));
}

const tag = m => `<span class="tag" data-d="${esc(m.direction)}">${DIRECTIONS[m.direction]}</span>`;
const doiLink = doi => /^https:/.test(doi) ? `<a href="${esc(doi)}">Les rapporten</a>` : `<a href="https://doi.org/${encodeURI(doi)}">https://doi.org/${esc(doi)}</a>`;
const source = doi => { const s = sources[doi]; return `<li><span class="ref">${esc(s.authors_full)} (${esc(s.year)}). ${esc(s.title)}${/[?!]$/.test(s.title) ? "" : "."} <i>${esc(s.journal)}</i>${s.locator ? `, ${esc(s.locator)}` : ""}. ${doiLink(doi)}</span>${s.correction ? `<span class="soft">Det er publisert en rettelse: ${doiLink(s.correction)}</span>` : ""}<span class="lvl" data-l="${s.level}">${s.level ? `Nivå ${s.level}: ` : ""}${esc(s.design)}</span></li>`; };
const bestLevel = a => Math.min(...a.dois.map(d => sources[d].level || 9));
const isRandomised = m => m.direction && m.direction !== "Too little evidence" && bestLevel(assessments[m.assessment]) === 1;
function verdict(m) {
  if (m.status === "waiting") return `<span class="state">Venter på vurdering</span>`;
  if (m.status === "not ratable") return `<p class="state"><strong>Kan ikke vurderes.</strong> ${REASON[m.reason]}</p>`;
  const a = assessments[m.assessment];
  return `<div class="panel verdict">${tag(m)}<p><strong>Mål:</strong> ${esc(m.aim)}</p><p>${esc(a.basis)}</p>
    ${a.strength ? `<p class="small"><strong>Beste design: nivå ${bestLevel(a)} av 4, ${LEVELS[bestLevel(a)][0].toLowerCase()}.</strong> Kunnskapsgrunnlag: ${STRENGTH[a.strength]}. Overførbarhet til tiltaket: ${TRANSFER[m.transferability]}.</p>` : ""}
    ${a.dois.length ? `<p class="small srch"><strong>${a.note === "weak" || a.note === "unclear" ? "Studier som ikke er sterke nok alene" : m.direction === "Too little evidence" ? "Beslektede studier" : "Studier vurderingen bygger på"}</strong></p><ul class="src">${a.dois.map(source).join("")}</ul>` : ""}
    ${a.before ? `<p class="small soft">Endret fra «${DIRECTIONS[a.before]}»${a.before === (a.recheck_before || a.direction) ? " med sterkere grunnlag" : ""} da <a href="#method">evidenshierarkiet</a> ble tatt i bruk.</p>` : ""}
    ${a.check === "direction" ? `<p class="small soft">Endret fra «For lite forskning» etter <a href="#method">kontrollen av referansene</a>.</p>` : ""}
    ${a.recheck_before ? `<p class="small soft">Endret fra «${DIRECTIONS[a.recheck_before]}» etter <a href="#thoroughness">et grundigere søk</a>.</p>` : ""}
    <p class="small soft"><a href="#thoroughness">Søk</a>: ${a.searches ? `grundig, ${a.searches} nye søk i OpenAlex` : "bare første runde"}.</p></div>`;
}

const repSenders = p => `<section class="wrap"><h2>${plural(p.proposers.length, "forslagsstiller", "forslagsstillere")}</h2><ul class="chips">${p.proposers.map(x => `<li>${dot(x.party)}${x.slug ? `<a href="#person-${esc(x.slug)}">${esc(x.name)}</a>` : esc(x.name)} (${esc(x.party)})</li>`).join("")}</ul>
      ${p.proposers.some(x => !x.slug) ? `<p class="small soft">Navn uten lenke ${term.id ? "mangler i Stortingets oversikt for perioden" : "har ikke plass på Stortinget nå, for eksempel fordi de møtte som vara"}.</p>` : ""}</section>`;
const govSender = p => p.ministers.length ? `<section class="wrap"><h2>Ansvarlig statsråd nå</h2><ul class="chips">${p.ministers.map(x => personBySlug[x]).map(x => `<li>${dot(x.party)}<a href="#person-${esc(x.slug)}">${esc(fullName(x))}</a> (${esc(x.title.toLowerCase())})</li>`).join("")}</ul></section>` : "";

const NO_MINISTRY = "Departement ikke oppgitt";
function government() {
  const list = proposals.filter(isGov), r = index.senders.find(x => x.group === "government"), ministries = {};
  for (const p of list) (ministries[p.ministry || NO_MINISTRY] ||= []).push(p);
  const ministryRow = ([name, l]) => `<li><a ${l[0].ministers.length ? `href="#person-${esc(l[0].ministers[0])}"` : `class="by-ministry" data-q="${name === NO_MINISTRY ? "" : esc(name)}" href="#proposals"`}><span><strong>${esc(name)}</strong><span class="meta">${plural(l.length, "forslag")}${l[0].ministers.length ? `. ${l[0].ministers.map(x => esc(fullName(personBySlug[x]))).join(" og ")}` : ""}</span></span><span class="n">${shortScore(tally(l))}</span></a></li>`;
  main.innerHTML = `<div class="top"><div class="wrap"><h1>Regjeringen</h1><p>${plural(list.length, "lovforslag eller annen proposisjon", "lovforslag og andre proposisjoner")} med ${plural(countMeasures(list), "tiltak")} ${term.since}. Statsbudsjettet og endringer i det er ikke med.</p>${term.id ? `<p>Nesten alle kom fra regjeringen Støre. Fire av dem, Prop. 3 til 6 L (2021–2022), kom fra regjeringen Solberg før skiftet i oktober 2021.</p>` : ""}</div></div>
    <section class="wrap"><div class="two"><div class="panel"><h2>Regjeringens score</h2>${scorePanel(list)}</div>
      <div class="panel"><h2>På evidensindeksen</h2>${hasIndex(r) ? `<p class="score"><b>${Math.round(r.index)} av 100</b></p><p class="small">95 % usikkerhetsintervall fra ${range(r)}, medregnet mulige feil i vurderingene. <a href="#index">Om indeksen</a></p>` : "<p>For få vurderbare tiltak.</p>"}
      <p class="small">Mange proposisjoner endrer regler, ansvar eller saksgang, eller innfører avtaler og EØS-regler. Slike tiltak kan ofte ikke vurderes.</p></div></div>
      <p class="small soft" style="margin-top:14px">Vurdert av Claude Opus 5.6, en KI-modell. Modellen visste at forslagene kom fra regjeringen.</p></section>
    ${measureTable(list)}
    <section class="wrap"><h2>Etter departement</h2><p>Tallet er tiltak med støtte i forskning, av tiltakene som kan vurderes.</p><ul class="list people">${Object.entries(ministries).sort((a, b) => a[0].localeCompare(b[0], "nb")).map(ministryRow).join("")}</ul></section>
    <section class="wrap"><h2>${term.id ? "Siste forslag i perioden" : "Nyeste forslag"}</h2><ul class="list">${list.slice(0, 10).map(proposalItem).join("")}</ul><p style="margin-top:14px"><a id="all-gov" href="#proposals">Alle ${plural(list.length, "forslag")} fra regjeringen</a></p></section>`;
  for (const a of main.querySelectorAll(".by-ministry")) a.addEventListener("click", () => remember("proposals", { sender: "government", q: a.dataset.q }));
  document.getElementById("all-gov").addEventListener("click", () => remember("proposals", { sender: "government" }));
}

function proposal(id) {
  const p = byId[id];
  if (!p) return missing();
  const requests = p.measures.filter(m => m.kind === "request"), legal = p.measures.filter(m => m.kind !== "request");
  main.innerHTML = `<div class="top"><div class="wrap"><h1 style="font-size:clamp(26px,3.6vw,38px)">${esc(p.title)}</h1>
      <p>Fra ${isGov(p) ? `<a href="#government">regjeringen</a>${p.ministry ? ` ved ${esc(p.ministry)}` : ""}` : [...new Set(p.proposers.map(x => x.party))].map(x => dot(x) + esc(x)).join(", ")}. ${esc(p.reference)}, ${day(p.date)}${p.date_fixed ? " (dokumentet oppgir feil år)" : ""}.${STATE[p.state] ? ` Status: ${STATE[p.state]}.` : ""}</p>
      <p><a href="https://www.stortinget.no/no/Saker-og-publikasjoner/Saker/Sak/?p=${encodeURIComponent(p.case)}">Les saken hos Stortinget</a>${p.link ? `, eller <a href="${esc(p.link)}">hele proposisjonen hos regjeringen</a>` : ""}</p></div></div>
    <section class="wrap"><h2>${p.measures.some(m => m.status !== "waiting") ? `Vurdering av ${plural(p.measures.length, "tiltak")}` : plural(p.measures.length, "tiltak")}</h2>${outcome(p)}${p.measures.some(isRated) ? `<p class="small soft">Vurdert av Claude Opus 5.6, en KI-modell, ut fra sammendrag av studier.</p>` : ""}${isGov(p) ? `<p class="small soft">Tiltakene er skrevet av KI-modellen ut fra sammendrag av proposisjonen, med høyst fem per forslag. De er ikke sitater.</p>` : ""}<ol class="measures">${[...requests, ...legal].map(m => `<li><span class="no">${m.no}</span><div>
      ${m.kind === "request" ? `<p>${esc(m.text)}</p>` : `<details><summary>Forslag til lovtekst</summary><p>${esc(m.text)}</p></details>`}
      ${verdict(m)}${m.status === "waiting" ? "" : reportLink(p, m)}</div></li>`).join("")}</ol></section>
    ${isGov(p) ? govSender(p) : repSenders(p)}
    <section class="wrap"><h2>${isGov(p) ? "Sammendrag av proposisjonen" : "Forslagsstillernes begrunnelse"}</h2><div id="reason"><button id="show-reason" type="button">Vis hele teksten</button></div></section>`;
  document.getElementById("show-reason").addEventListener("click", async e => {
    e.target.disabled = true; e.target.textContent = "Laster …";
    const box = document.getElementById("reason");
    try {
      reasoning ||= Object.fromEntries((await get("reasoning")).map(r => [r.id, r.text]));
      box.innerHTML = `<div class="reason">${esc(reasoning[id] || "Fant ingen tekst i dataene.")}</div>`;
    } catch { e.target.disabled = false; e.target.textContent = "Fikk ikke lastet teksten. Prøv igjen"; }
  });
}

// Every study cited for the ratable measures in these proposals, counted once
const studiesOf = list => [...new Set(measuresOf(list).filter(isRated).flatMap(m => assessments[m.assessment].dois))].map(d => sources[d]);
function fieldRows(studies) {
  const n = {};
  for (const s of studies) n[s.field] = (n[s.field] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "nb")).map(([label, n]) => ({ label, n }));
}
function fieldCard(title, list) {
  const rated = measuresOf(list).filter(isRated), studies = studiesOf(list);
  if (!rated.length) return "";
  const backed = rated.filter(m => assessments[m.assessment].dois.length).length;
  return `<div><h3>${title}</h3><p class="small soft">${plural(studies.length, "studie", "studier")}. ${backed} av ${plural(rated.length, "vurderbart tiltak", "vurderbare tiltak")} har minst én.</p>${studies.length ? bars(fieldRows(studies)) : ""}</div>`;
}
function fields() {
  const all = studiesOf(proposals), rows = fieldRows(all), rated = measuresOf(proposals).filter(isRated);
  const without = rated.filter(m => !assessments[m.assessment].dois.length).length;
  const committees = [...new Set(proposals.map(p => p.committee).filter(Boolean))]
    .map(c => ({ c, list: proposals.filter(p => p.committee === c) })).sort((a, b) => studiesOf(b.list).length - studiesOf(a.list).length);
  const strong = rows.map(r => { const s = all.filter(x => x.field === r.label), k = s.filter(x => x.level === 1 || x.level === 2).length;
    return { label: r.label, n: 100 * k / s.length, text: `${k} av ${s.length}` }; });
  const two = rows.slice(0, 2);
  main.innerHTML = `<div class="top"><div class="wrap"><h1>${Math.round(100 * (two[0].n + two[1].n) / all.length)} % av studiene kommer fra ${two[0].label.toLowerCase()} eller ${two[1].label.toLowerCase()}</h1>
      <p>Her ser du hvilke fag forskningen bak vurderingene kommer fra. Tallene gjelder ${num(all.length)} studier og tiltak foreslått ${term.since}.</p></div></div>
    <section class="wrap"><div class="two"><div><h2>Studier etter fagfelt</h2>${bars(rows)}</div>
      <div><h2>Slik leser du tallene</h2>
        <p>Hver studie har ett hovedfelt, satt av KI-modellen ut fra tidsskrift og tema. Mange studier kunne stått i flere. En økonomisk studie av skolen står for eksempel under økonomi.</p>
        <p>Tallene viser forskningen søkene fant, ikke all forskning som finnes. ${num(without)} av ${num(rated.length)} vurderbare tiltak har ingen studie i det hele tatt. Studier som bare er beslektet med tiltaket, er også med.</p>
        <p>En studie telles én gang i hver gruppe, men kan stå i flere grupper. Når en gruppe har få studier, kan én studie endre bildet mye.</p></div></div></section>
    <section class="wrap"><h2>Etter saksområde</h2><p>Saksområdet er komiteen som fikk forslaget.</p><div class="fieldgrid">${committees.map(x => fieldCard(esc(x.c), x.list)).join("")}</div></section>
    <section class="wrap"><h2>Etter parti</h2><p>Forskjellene mellom partiene følger mest av hvilke saker de fremmer forslag om, og hvor mange forslag de har. Regjeringens forslag står for seg.</p><div class="fieldgrid">${fieldCard(`<a href="#government">Regjeringen</a>`, proposals.filter(isGov))}${LEFT_TO_RIGHT.map(id => fieldCard(`${dot(id)}<a href="#party-${id}">${esc(partyName(id))}</a>`, ofParty(id))).join("")}</div></section>
    <section class="wrap"><h2>Randomiserte studier og kvasieksperimenter i hvert felt</h2><p>Antall studier på nivå 1 eller 2 i <a href="#method">evidenshierarkiet</a>.</p><div style="max-width:760px">${bars(strong, 100)}</div></section>`;
}

function method() {
  const defs = [["Støtter", "De fleste relevante studiene finner den ønskede virkningen, og ingen av de sterkere finner klart det motsatte."],
    ["Blandet", "Studiene spriker, eller virkningen gjelder bare under noen forhold."],
    ["Taler imot", "De fleste relevante studiene finner ingen virkning eller det motsatte, med nok presisjon til å utelukke en nyttig virkning."],
    ["For lite forskning", "Søkene fant ingen studie som tester tiltaket, eller noe som ligner nok, mot dette målet. Det betyr ikke at tiltaket ikke virker."]];
  const reasons = [["Prosess", REASON.process], ["Uten virkemiddel", REASON["no instrument"]], ["Administrativt", REASON.administrative], ["Verdispørsmål", REASON.normative]];
  const coverage = [["Representantforslag (Dokument 8)", "Hentet", `Alle ${term.since}`],
    ["Regjeringens lovforslag og andre proposisjoner", "Hentet", `Alle ${term.since}, uten budsjettsakene`],
    ["Statsbudsjettet og stortingsmeldinger", "Ikke ennå", "Budsjettsakene har flere hundre bevilgninger som ikke lett kan leses som enkelttiltak"],
    ["Stemmegivning", "Ikke ennå", "Skal inn i partiets score"],
    ["Partiprogram", "Ikke ennå", "Skal inn i partiets score"],
    ["Nyhetsmedier", "Ikke ennå", "Skal vises på profilene, men holdes utenfor scoren"]];
  const checks = [["Bytte om partinavn og se om vurderingene endrer seg", "Ikke startet."]];
  const used = Object.values(sources), afterHierarchy = m => assessments[m.assessment].recheck_before || m.direction;
  const changed = measuresOf(proposals).filter(m => m.assessment && assessments[m.assessment].before && assessments[m.assessment].before !== afterHierarchy(m));
  const lost = changed.filter(m => afterHierarchy(m) === "Too little evidence");
  const rc = index.recheck, sum = x => Object.values(x).reduce((a, b) => a + b), searched = Object.values(assessments).filter(a => a.searches), first = a => a.recheck_before || a.direction;
  const lacked = searched.filter(a => first(a) === "Too little evidence"), others = searched.filter(a => first(a) !== "Too little evidence"), moved = list => list.filter(a => a.recheck_before);
  const rated = measuresOf(proposals).filter(isRated), deep = rated.filter(m => assessments[m.assessment].searches);
  const few = rated.filter(m => m.direction === "Too little evidence"), none = few.filter(m => !assessments[m.assessment].dois.length);
  const levelCount = l => proposals.flatMap(p => p.measures).filter(m => isRated(m) && m.direction !== "Too little evidence" && bestLevel(assessments[m.assessment]) === l).length;
  const byCommittee = {};
  for (const p of proposals) for (const m of p.measures) {
    const c = byCommittee[p.committee || noCommittee()] ||= { all: 0, done: 0, rated: 0 };
    c.all++; c.done += m.status !== "waiting"; c.rated += isRated(m);
  }
  const progress = Object.entries(byCommittee).sort((a, b) => b[1].all - a[1].all);
  main.innerHTML = `<div class="top"><div class="wrap"><h1>Slik vurderes tiltakene</h1><p>Nettstedet ser på om forskning støtter at et tiltak når målet det er ment for. Den sjekker ikke fakta, bedømmer ikke ærlighet og tar ikke stilling til selve målene.</p></div></div>
    <section class="wrap"><h2>Claude Opus 5.6 har gjort vurderingene</h2>
      <p>Claude Opus 5.6, en språkmodell fra Anthropic, har vurdert alle tiltakene. Bruk dem som et første utkast, ikke som en dom over en politiker eller et parti.</p>
      <p>Modellen søkte i forskningsdatabasen OpenAlex og på nettet, og leste sammendrag av studiene, ikke hele artikler. Relevante studier kan mangle, særlig norske rapporter som ikke ligger i slike databaser. «For lite forskning» er derfor det mest usikre svaret. Under står det <a href="#thoroughness">hvor grundig søkene har vært</a>.</p>
      <p>Navn og partier var fjernet fra representantforslagene under vurderingen. Modellen kan likevel ha kjent igjen noen av forslagene, og hadde sett enkelte av dem med navn tidligere.</p></section>
    <section class="wrap" id="thoroughness"><h2>Hvor grundig er tiltakene undersøkt?</h2>
      ${term.id ? `<p>Alle nye begrunnelser for denne perioden bygger på minst tre søk i OpenAlex med ulike formuleringer, uansett svar. Navn, partier og forslagets begrunnelse var ikke synlige da modellen søkte.</p>
      <dl><dt>Nye begrunnelser</dt><dd>955 av ${num(Object.keys(assessments).length)}. Det vanligste var tre søk per begrunnelse, og det meste var elleve. Flere tiltak kan dele begrunnelse.</dd>
      <dt>Gjenbrukte begrunnelser</dt><dd>Når et tiltak og målet er det samme som i dagens stortingsperiode, brukes den samme begrunnelsen. ${num(Object.values(assessments).filter(a => !a.searches).length)} av disse har bare vært gjennom første runde med søk. Det står på dem.</dd>
      <dt>Tiltak uten studier</dt><dd>${num(none.length)} av ${num(few.length)} tiltak med for lite forskning viser ikke til noen studie.</dd>
      <dt>Hva som er lest</dt><dd>${num(used.filter(s => s.read_in === "abstract").length)} av ${num(used.length)} studier er bare lest som sammendrag. Vi har ikke vurdert kvaliteten på hver enkelt studie systematisk.</dd>
      <dt>Satt med faste regler</dt><dd>For nye begrunnelser er fagfeltet satt ut fra tidsskrift og tema, og rundt 200 studier er sett over etterpå. Kunnskapsgrunnlaget er satt ut fra nivået på studiene, og overførbarheten er satt til delvis. I dagens periode er dette vurdert for hvert tiltak. Svaret og nivået på studiene er vurdert på samme måte i begge.</dd>
      <dt>Utelatt</dt><dd>74 rader som bare var tall fra en budsjettabell, er ikke regnet som tiltak.</dd></dl>` : `      <p>Grundigheten varierer. ${num(deep.length)} av ${num(rated.length)} vurderbare tiltak har vært gjennom et grundig søk. De andre ${num(rated.length - deep.length)} har bare vært gjennom første runde. Under hver vurdering står det hvilket søk den har fått.</p>
      <dl><dt>Første runde</dt><dd>1 017 ulike søk i OpenAlex er loggført for hele runden. Mange tiltak fikk bare ett eller to søk. Antallet per tiltak kan ikke tallfestes, fordi søkene ikke ble koblet til tiltakene på en ensartet måte. Vi søkte også på nettet, men de søkene ble ikke loggført.</dd>
      <dt>Grundig søk</dt><dd>Minst tre nye søk i OpenAlex med ulike formuleringer, uten å slå opp det gamle svaret først. Det er gjort ${num(searched.reduce((n, a) => n + a.searches, 0))} slike søk for ${num(searched.length)} begrunnelser: alle som hadde for lite forskning etter første runde, og ${num(others.length)} tilfeldig trukne av de andre. Flere tiltak kan dele begrunnelse.</dd>
      <dt>Tiltak uten studier</dt><dd>${num(none.length)} av ${num(few.length)} tiltak med for lite forskning viser ikke til noen studie.</dd>
      <dt>Hva som er lest</dt><dd>${num(used.filter(s => s.read_in === "abstract").length)} av ${num(used.length)} studier er bare lest som sammendrag. For de andre brukte vi også artikkelen, en rapport eller en annen omtale. Vi har ikke vurdert kvaliteten på hver enkelt studie systematisk.</dd>
      <dt>Regjeringens forslag</dt><dd>Tiltakene er formulert ut fra sammendrag, ikke fra hele proposisjonen.</dd>
      <dt>Referansene</dt><dd>Alle er <a href="#references">slått opp på nytt</a> i bibliografiske registre, bortsett fra en rapport og et arbeidsnotat som er lest hos oppdragsgiveren og utgiveren.</dd></dl>
      <p style="margin-top:20px">De grundige søkene ga ${num(moved(lacked).length)} av ${num(lacked.length)} begrunnelser med for lite forskning et nytt svar. Blant de ${num(others.length)} andre fikk ${num(moved(others).length)} et nytt svar. Gamle og nye studier ble veid sammen. Endrede vurderinger er merket med det første svaret.</p>`}
      <p style="margin-top:20px">Også grundige søk kan overse forskning. Da vi etterpå søkte på nytt for ${sum(rc.missed) + sum(rc.wrong)} tilfeldig trukne begrunnelser, fikk ${rc.missed.Supports + rc.missed.Mixed + rc.missed.Contradicts} av ${sum(rc.missed)} med for lite forskning et annet svar. Det gjaldt også ${rc.wrong.step + rc.wrong.lost} av ${sum(rc.wrong)} andre.</p></section>
    <section class="wrap" id="terms-method"><h2>Forskning teller uansett når den kom ut</h2>
      <p>Vurderingene gjelder hva forskningen sier nå, ikke hva politikerne kunne vite da de la fram forslaget. Studier som kom senere, teller derfor med. Det gjelder likt for begge stortingsperiodene.</p>
      <p>Et forslag hører til perioden det ble lagt fram i. Periodene har hver sin indeks og hver sin kontroll, og blandes aldri. <a href="#compare">Sammenlign periodene</a></p></section>
    <section class="wrap" id="government-method"><h2>Regjeringens forslag deles opp av KI-modellen</h2>
      <p>Representantforslag har ferdige, nummererte punkter. Regjeringens proposisjoner har ikke det. Modellen har derfor skrevet ned de viktigste endringene i hver proposisjon med egne, nøytrale ord, høyst fem per forslag. Den brukte sammendraget fra regjeringen og, der den finnes, komiteens innstilling. Den har ikke lest hele proposisjonene.</p>
      <p>Tiltakene vurderes etter de samme reglene, men avsenderen kunne ikke skjules. ${term.id ? "Forslagene teller for regjeringen, ikke for regjeringspartienes score. Statsrådene har ingen egne sider for denne perioden, fordi Stortingets data bare oppgir dagens." : "Forslagene teller for regjeringen og statsråden som leder departementet nå, ikke for Arbeiderpartiets score."} Listen kommer fra regjeringens egen oversikt over proposisjoner.</p></section>
    <section class="wrap"><h2>Fire mulige svar</h2><dl>${defs.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>
      <p style="margin-top:20px">Kunnskapsgrunnlaget (sterkt, middels, svakt) bygger på studienes design og hvor samstemte de er. Overførbarheten (god, delvis, svak) sier om de passer for Norge og for tiltaket slik det er skrevet.</p></section>
    <section class="wrap" id="hierarchy"><h2>Evidenshierarkiet: randomiserte studier øverst</h2>
      <p>Hver studie har et nivå etter hvordan den er laget. Jo høyere opp, desto sikrere er det at virkningen skyldes tiltaket og ikke noe annet.</p>
      <ol class="levels">${[1, 2, 3, 4, 0].map(l => `<li data-l="${l}"><strong>${l ? `Nivå ${l}: ` : ""}${LEVELS[l][0]}</strong><span>${LEVELS[l][1]}</span><span class="soft">${plural(used.filter(s => s.level === l).length, "studie", "studier")}${l && l < 4 ? `. Beste nivå bak ${plural(levelCount(l), "tiltak")}` : ""}</span></li>`).join("")}</ol>
      <p style="margin-top:20px">Nivået påvirker vurderingen slik:</p>
      <ul><li>Støtter, Blandet og Taler imot krever minst én studie på nivå 1 til 3. Beskrivende studier eller uklart design er ikke nok alene.</li>
      <li>Når studiene er uenige, veier de på nivå 1 og 2 mest.</li>
      <li>Sterkt kunnskapsgrunnlag krever randomiserte studier, eller flere studier på nivå 2.</li></ul>
      <p>Reglene ble skrevet før studiene ble plassert. ${term.id ? "Vurderingene for denne perioden fulgte reglene fra starten." : `Hierarkiet kom etter at de første 640 tiltakene var vurdert, og endret svaret for ${num(changed.length)} av dem: ${num(lost.length)} gikk til For lite forskning og ${num(changed.length - lost.length)} fra Støtter til Blandet. Ingen fikk et mer positivt svar. Tiltakene som er vurdert senere, fulgte reglene fra starten.`}</p>
      <p>Mange tiltak, som skatter, store reformer og vern av natur, kan sjelden prøves med loddtrekning. At randomiserte studier mangler, betyr derfor ikke at tiltaket er dårlig. Noen tiltak med for lite forskning har studier av selve spørsmålet, men med for svakt eller uklart design. Det står da på tiltaket.</p>
      <p>Nivået er satt av en KI-modell ut fra sammendragene, og fra artikkelen selv for noen få studier. Det sier ikke hvor godt hver studie er gjennomført.</p></section>
    <section class="wrap" id="references"><h2>Alle referansene er slått opp på nytt</h2>
      ${term.id ? `<p>Hver av de ${num(used.length)} referansene er slått opp i bibliografiske registre, og opplysningene er hentet derfra. KI-modellen gjorde også denne kontrollen.</p>` : `<p>I en egen kontroll ble hver av de ${num(used.length)} referansene sjekket mot bibliografiske registre, og sammendraget ble lest på nytt mot det vurderingen sier om studien. KI-modellen gjorde også denne kontrollen, først for 246 referanser og så for de nye som kom til senere.</p>`}
      <dl><dt>Finnes studien?</dt><dd>Ja, for alle. ${num(used.filter(s => s.verified_in === "Crossref og OpenAlex").length)} står i både Crossref og OpenAlex, ${num(used.filter(s => s.verified_in === "OpenAlex").length)} bare i OpenAlex. En rapport og et arbeidsnotat står ikke i registrene og er lest hos oppdragsgiveren og utgiveren.</dd>
      <dt>Stemmer opplysningene?</dt><dd>${term.id ? "Forfattere, år, tittel og tidsskrift er hentet fra registrene." : `${num(used.filter(s => s.check === "corrected").length)} referanser ble rettet, for eksempel med riktig år, undertittel, utgiver eller design. Ingen ble fjernet.`}</dd>
      <dt>Handler den om det vi sier?</dt><dd>${term.id ? "Begrunnelsene er skrevet ut fra sammendragene. De nye er ikke lest på nytt mot sammendragene i en egen kontroll, slik de første i dagens periode er." : `${num(Object.values(assessments).filter(a => a.check).length)} begrunnelser ble rettet. To av dem fikk nytt svar, fra For lite forskning til Blandet, fordi kontrollen fant resultater som manglet første gang.`}</dd>
      <dt>Er studien rettet?</dt><dd>${num(used.filter(s => s.correction).length)} studier har en publisert rettelse. Den er lenket under referansen. ${term.id ? "Vi har ikke undersøkt hva alle rettelsene gjelder." : "Vi fant ut hva tre av dem gjelder, og de endrer ikke resultatene."} Ingen studier var markert som trukket tilbake.</dd></dl>
      <p style="margin-top:20px">Lenkene bruker DOI-adressen som registrene oppgir. Vi har ikke åpnet hver enkelt. ${used.some(s => s.read_in === "news summary") ? "For én studie, Milligan-Saville mfl. (2017), er resultatet hentet fra en nyhetsartikkel om studien, ikke fra studien selv." : ""}</p></section>
    <section class="wrap"><h2>Scoren er andelen tiltak med støtte</h2>
      <p>Scoren er antall tiltak der forskningen støtter, delt på alle tiltak som kan vurderes. Blandede funn og for lite forskning teller altså ikke som støtte. Studienes styrke påvirker ikke scoren, men vises på hvert tiltak.</p>
      <p>En representant får score fra egne forslag${term.id ? "" : ", og en statsråd fra forslagene til departementet sitt"}. Partiets score bygger på alle forslag fra partiets representanter${term.id ? ", etter partiet de hadde da forslaget ble lagt fram" : ""}. Prosent vises først ved ${MIN_RATED} vurderbare tiltak, en foreløpig grense. Forslag med flere forslagsstillere teller likt for alle.</p>
      <p><a href="#toppliste">Topplisten</a> rangerer etter den samme andelen, avrundet til hel prosent, og krever minst ${index.min_group} vurderbare tiltak. Det er samme grense som for partier og saksområder i indeksen. Grensen ble valgt etter at tallene var kjent.</p></section>
    <section class="wrap" id="index-method"><h2>Evidensindeksen veier støtte etter studienes design</h2>
      <p>Hvert vurderbart tiltak får poeng. <a href="#index">Indeksen</a> er gjennomsnittet, ganget med 100.</p>
      <dl><dt>Støtter</dt><dd>1 poeng når beste studie er på nivå 1, 0,8 på nivå 2 og 0,6 på nivå 3.</dd>
      <dt>Blandet</dt><dd>Halvparten: 0,5, 0,4 eller 0,3 poeng.</dd>
      <dt>For lite forskning</dt><dd>0 poeng.</dd>
      <dt>Taler imot</dt><dd>0 poeng. Indeksen måler støtte, så den skiller ikke mellom manglende forskning og forskning som taler imot. Antallet vises alltid for seg.</dd></dl>
      <p style="margin-top:20px">Hovedtallet gjelder alle forslag ${term.since}, fra både representanter og regjering, og kurven de siste ${index.trend_weeks}. En uke regnes ut først når alle tiltak fram til da er vurdert, og bare når vinduet har minst 30 vurderbare tiltak i 10 forslag. Partier og saksområder trenger ${index.min_group} vurderbare tiltak.</p>
      <h3>Usikkerheten har to deler</h3>
      <p><strong>Hvilke forslag som er med.</strong> Tiltak i samme forslag henger sammen. Vi bruker derfor klynge-bootstrapping: Hele forslag trekkes på nytt med tilbakelegging 2 000 ganger, og indeksen regnes ut hver gang. Intervallet går fra 2,5- til 97,5-persentilen. Vi har nesten alle forslagene, så det gir mest mening hvis de ses som et utvalg av mulige forslag.</p>
      <p><strong>Feil i vurderingene.</strong> I hver av de 2 000 trekningene simulerer vi også at noen av KI-vurderingene er feil. Feilratene kommer fra en kontroll der KI-en vurderte ${num(sum(rc.missed) + sum(rc.wrong))} tilfeldig trukne begrunnelser på nytt med minst tre nye søk, etter at alle ${term.id ? "tiltakene i perioden var vurdert" : "de grundige søkene var gjort"}:</p>
      <ul><li>${rc.missed.Supports + rc.missed.Mixed + rc.missed.Contradicts} av ${sum(rc.missed)} med for lite forskning fikk et annet svar: ${rc.missed.Supports} støtte og ${rc.missed.Mixed} blandet.</li>
      <li>${rc.wrong.step + rc.wrong.lost} av ${sum(rc.wrong)} andre fikk et annet svar: ${rc.wrong.lost} mistet støtten og ${rc.wrong.step} ${term.id ? "byttet mellom støtte, blandet og taler imot" : "byttet mellom støtte og blandet"}.</li>
      <li>${rc.level.moved} av ${sum(rc.level)} som beholdt poeng, fikk et annet nivå i evidenshierarkiet.</li></ul>
      <p>Ratene er selv usikre, så de trekkes på nytt hver gang fra en Dirichlet-fordeling. Alle vurderinger i samme trekning deler rater, og tiltak med samme begrunnelse er feil samtidig. Vurderingene i kontrollen holdes fast.</p>
      <p>Regelen ble skrevet før kontrollen og før intervallet ble regnet ut. Intervallet er ikke flyttet for å passe rundt indeksen. For partier og saksområder brukes de samme ratene.</p>
      <h3>Hva simuleringen ikke fanger opp</h3>
      <ul><li>Den samme KI-modellen gjorde begge vurderingene. Kontrollen kom rett etter ${term.id ? "vurderingene" : "de grundige søkene"}, så modellen kjente igjen mange av tiltakene. Den virkelige feilen er derfor trolig større.</li>
      <li>Vi antar at feil er like vanlige på alle områder og for alle avsendere, og at nyfunnet støtte har samme nivå som støtten vi allerede kjenner. Det er ikke testet.</li>
      <li>Den tar ikke med at et tiltak kan være feilplassert som vurderbart eller ikke vurderbart.</li></ul>
      <p>Der kontrollen fant noe nytt, ble gamle og nye studier veid sammen, og svaret rettet når det var grunn til det. Der den bare hadde oversett en studie vi allerede kjente, ble svaret stående. Resultater av senere stikkprøver kan erstatte feilratene.</p>
      <h3>Oppdatering og versjoner</h3>
      ${term.id ? `<p>Perioden er avsluttet, så indeksen endres bare hvis en vurdering blir rettet. Formelen er den samme som for dagens periode, metodeversjon ${index.version}. Kontrollen førte til at sju begrunnelser fikk et nytt svar.</p>` : `<p>Nye forslag hentes og vurderes hver mandag, og så regnes indeksen ut på nytt. Formelen er metodeversjon ${index.version} og ble skrevet før indeksen ble regnet ut, men etter at de første vurderingene var kjent. Versjon 1 gjaldt bare representantforslag fra 2026 og ga 14 av 100. Versjon 2 tok med regjeringens forslag og hele stortingsperioden, og ga 16. Versjon 3 har samme formel, men tar med feil i vurderingene i intervallet. Den ga 17, fordi noen vurderinger ble rettet etter den første kontrollen. Versjon 4 bygger på grundige søk for alle tiltak med for lite forskning og på feilrater målt på nytt etterpå. Da den ble tatt i bruk, gikk indeksen til 23. Disse endringene skyldes bedre søk, ikke ny politikk. Hver ukes første verdi lagres med versjon og dato. Slik kan endrede vurderinger skilles fra endret politikk.</p>`}</section>
    <section class="wrap"><h2>Noen tiltak kan ikke vurderes</h2><p>De teller verken for eller mot forslagsstilleren.</p><dl>${reasons.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl></section>
    <section class="wrap"><h2>Reglene er tilpasset flere områder</h2>
      <p>Reglene ble først prøvd på helse. For andre områder gjelder også dette:</p>
      <dl><dt>Forslagets eget mål teller</dt><dd>Et forslag om mer oljeleting vurderes mot målet om høyere produksjon, også når det kan øke utslippene. Kjente bivirkninger står i begrunnelsen.</dd>
      <dt>Modellberegninger veier lite</dt><dd>Beregninger av hva som kan skje, uten målinger av hva som skjedde, gir høyst svakt kunnskapsgrunnlag.</dd>
      <dt>Suverenitet og etikk er verdispørsmål</dt><dd>Det gjelder for eksempel tilknytning til EU, religiøse plagg og jakt når begrunnelsen handler om verdier.</dd>
      <dt>Målet må være noe mer enn tiltaket</dt><dd>Hvis målet bare er å innføre tiltaket, brukes det neste målet i begrunnelsen.</dd></dl></section>
    <section class="wrap"><h2>Hvor langt gjennomgangen har kommet</h2><table><thead><tr><th>Komité</th><th>Gjennomgått</th><th>Kan vurderes</th></tr></thead><tbody>${progress.map(([c, x]) => `<tr><td><strong>${esc(c)}</strong></td><td data-l="Gjennomgått">${x.done} av ${x.all} tiltak</td><td data-l="Kan vurderes">${x.rated}</td></tr>`).join("")}</tbody></table></section>
    <section class="wrap"><h2>Hva som er med</h2><table><thead><tr><th>Kilde</th><th>Status</th><th>Merknad</th></tr></thead><tbody>${coverage.map(r => `<tr><td><strong>${r[0]}</strong></td><td data-l="Status">${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</tbody></table></section>
    <section class="wrap"><h2>Kontroll som gjenstår</h2><dl>${checks.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl></section>`;
}

// Readers' comments go to a private form. FEEDBACK_FORM is empty until the form exists.
// Nettskjema fills in the question with the codebook name "tiltak" from the address.
const reportLink = (p, m) => `<p class="small report"><a href="${FEEDBACK_FORM ? esc(`${FEEDBACK_FORM}?CBtiltak=${encodeURIComponent(`${p.reference}, tiltak ${m.no} (${p.id})`)}`) : "#feedback"}">Meld feil i denne vurderingen</a></p>`;
function feedback() {
  main.innerHTML = `<div class="top"><div class="wrap"><h1>Tilbakemelding</h1>
      <p>Har du funnet en feil, eller har du et forslag til hvordan nettsiden kan bli bedre? Skriv en kommentar, så går Claude, en KI-modell, gjennom den.</p>
      ${FEEDBACK_FORM ? `<p class="actions"><a class="button" href="${esc(FEEDBACK_FORM)}">Skriv en kommentar</a></p>` : `<p><strong>Skjemaet åpner snart.</strong> Foreløpig kan siden ikke ta imot kommentarer.</p>`}</div></div>
    <section class="wrap"><h2>Hva du kan skrive om</h2>
      <dl><dt>Feil i en vurdering</dt><dd>For eksempel en studie som mangler, er misforstått eller er plassert på feil nivå. Lenk gjerne til studien. Bruker du lenken «Meld feil i denne vurderingen» under et tiltak, er tiltaket fylt inn.</dd>
      <dt>Forslag til forbedring</dt><dd>For eksempel noe som er uklart, mangler eller burde vært gjort på en annen måte.</dd></dl></section>
    <section class="wrap"><h2>Hva som skjer med kommentaren</h2>
      <dl><dt>Den er ikke offentlig</dt><dd>Kommentarene legges ikke ut. De leses av Tore Wig og av Claude, en KI-modell fra Anthropic. Du trenger ikke oppgi navn. Ikke skriv personlige opplysninger.</dd>
      <dt>Claude vurderer den</dt><dd>Den slår opp studiene du viser til og prøver påstanden mot de <a href="#method">samme reglene</a> som vurderingene.</dd>
      <dt>Et menneske bestemmer</dt><dd>Claude gir en anbefaling til Tore Wig, som avgjør om noe skal endres. En kommentar endrer aldri en vurdering av seg selv.</dd></dl></section>`;
}

const missing = () => { main.innerHTML = `<div class="wrap load"><h1>Fant ikke siden</h1><p>Personen eller forslaget kan ha gått ut av Stortingets data. <a href="#home">Gå til forsiden</a></p></div>`; };

// The address of a page in the term on screen, or in another one
const address = (page, id = term.id) => `#${id && id + "/"}${page}`;
function parse() {
  const hash = decodeURIComponent(location.hash.slice(1)), slash = hash.indexOf("/"), found = slash > 0 && TERMS.find(t => t.id === hash.slice(0, slash));
  return { wanted: found || TERMS[0], page: found ? hash.slice(slash + 1) : hash };
}
// Templates write plain addresses. Links on the page then get the prefix of the term, so they stay in it
function keepTerm(root) {
  for (const a of root.querySelectorAll('a[href^="#"]')) {
    a.dataset.page ??= a.getAttribute("href").slice(1);
    a.setAttribute("href", address(a.dataset.page, a.dataset.term ?? term.id));
  }
}
new MutationObserver(() => keepTerm(main)).observe(main, { childList: true, subtree: true });

function termLinks(view, page) {
  const same = ["politicians", "government", "proposals", "index", "areas", "fields", "method"].includes(view) || (view === "person" && otherPeople.has(page.slice(7)));
  for (const a of document.querySelectorAll("#terms a[data-term]")) {
    const here = a.dataset.term === term.id && view !== "compare";
    a.setAttribute("href", address(here || same ? page : "home", a.dataset.term));
    here ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
  }
  const compared = document.getElementById("to-compare");
  view === "compare" ? compared.setAttribute("aria-current", "true") : compared.removeAttribute("aria-current");
}

function route(focus) {
  const { page: hash } = parse(), cut = hash.indexOf("-");
  const [view, id] = cut < 0 || METHOD_PARTS.includes(hash) ? [METHOD_PARTS.includes(hash) ? "method" : hash, ""] : [hash.slice(0, cut), hash.slice(cut + 1)];
  ({ "": home, home, about: home, toppliste: home, politicians, government, index: indexPage, areas: areaPage, fields, proposals: proposalList, method, feedback, compare, person, party, proposal }[view] || missing)(id, view);
  keepTerm(document.querySelector("nav"));
  termLinks(view, hash);
  if (METHOD_PARTS.includes(hash)) { document.getElementById(hash).scrollIntoView(); focus = false; }
  const section = METHOD_PARTS.includes(hash) ? "method" : { person: "politicians", party: "politicians", proposal: "proposals" }[view] || view;
  for (const a of document.querySelectorAll("nav a")) a.dataset.page === section ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  if (focus && view !== "about" && view !== "toppliste" && !(view === "areas" && id)) { scrollTo(0, 0); main.focus({ preventScroll: true }); }
}

addEventListener("claude:export", e => {
  if (document.getElementById("plist")) e.detail.setRows("#plist", matches.map(p => ({ Title: p.title, Date: p.date, Reference: p.reference, Proposers: isGov(p) ? `Regjeringen, ${p.ministry || NO_MINISTRY}` : p.proposers.map(x => `${x.name} (${x.party})`).join(", "), Measures: p.measures.map(m => m.text).join(" | ") })));
});

async function load(wanted) {
  const other = TERMS.find(t => t !== wanted);
  const [data, others] = await Promise.all([Promise.all(["people", "proposals", "assessments", "sources", "meta", "index"].map(n => get(n, wanted.id))), get("people", other.id)]);
  earlierTrend ||= (await get("index", "2021-2025")).trend;
  term = wanted;
  [people, proposals, assessments, sources, meta, index] = data;
  otherPeople = new Set(others.map(p => p.slug));
  reasoning = null;
  LEFT_TO_RIGHT = Object.keys(PARTY).filter(id => people.some(p => p.party === id));
  assessments = Object.fromEntries(assessments.map(a => [a.id, a]));
  sources = Object.fromEntries(sources.map(s => [s.doi, s]));
  byId = Object.fromEntries(proposals.map(p => [p.id, p]));
  personBySlug = Object.fromEntries(people.map(p => [p.slug, Object.assign(p, { proposals: [] })]));
  for (const p of proposals) {
    p.search = [p.title, p.reference, isGov(p) ? `regjeringen ${p.ministry || ""}` : "", ...p.proposers.map(x => x.name), ...p.measures.map(m => m.text)].join(" ").toLowerCase();
    for (const x of p.proposers) if (x.slug) personBySlug[x.slug].proposals.push(p);
    for (const x of p.ministers || []) personBySlug[x].proposals.push(p);
  }
  document.getElementById("scope").textContent = `Pilot. Forslag fra representanter og regjering ${term.since}. Statsbudsjettet, partiprogram, stemmegivning og nyheter er ikke med.`;
  document.getElementById("collected").textContent = term.id ? "" : `Hentet ${day(meta.collected.slice(0, 10))}.${meta.failed_texts ? ` ${plural(meta.failed_texts, "tekst", "tekster")} kunne ikke hentes.` : ""}`;
}

// Shows the page in the address, and fetches the term first when it is not on screen
async function show(focus) {
  const { wanted, page } = parse();
  if (page === "main") return;
  if (wanted !== term) {
    main.innerHTML = `<p class="wrap load">Laster forslagene fra Stortinget …</p>`;
    try { await load(wanted); } catch {
      main.innerHTML = `<div class="wrap load"><h1>Fikk ikke lastet dataene</h1><p>Last siden på nytt. Hvis du åpnet filen direkte, må mappen vises fra en webserver.</p></div>`;
      return;
    }
    if (parse().wanted !== wanted) return;
  }
  route(focus);
}
addEventListener("hashchange", () => show(true));
show(false);
}
