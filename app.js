'use strict';
/* ============================================================
   CORE: a copy of the News app that remembers the screen the
   spectator stopped on, then finds their word with a progressive
   anagram shown in the Get News+ button.
   ============================================================ */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ============================================================
   Haptics, the SERAPH / HARMONY technique. A real finger flicking a
   native switch fires the taptic engine, so every label[data-hap]
   gets a hidden switch inside, and every [data-tap] row gets an
   invisible label over it holding one.
   ============================================================ */
const Haptics = (() => {
    let n = 0;
    function makeSwitch() {
        const sw = document.createElement('input');
        sw.type = 'checkbox'; sw.className = 'hap-sw'; sw.id = 'hap-' + (++n);
        sw.setAttribute('switch', ''); sw.tabIndex = -1; sw.setAttribute('aria-hidden', 'true');
        ['click', 'change', 'input'].forEach(t => sw.addEventListener(t, e => e.stopPropagation()));
        sw.addEventListener('focus', () => sw.blur());
        return sw;
    }
    function arm() {
        document.querySelectorAll('label[data-hap]').forEach(el => {
            if (el.querySelector(':scope > .hap-sw')) return;
            const sw = makeSwitch(); el.htmlFor = sw.id; el.appendChild(sw);
        });
        document.querySelectorAll('[data-tap]').forEach(el => {
            if (el.querySelector(':scope > .hap-cover')) return;
            const cover = document.createElement('label'), sw = makeSwitch();
            cover.className = 'hap-cover'; cover.setAttribute('aria-hidden', 'true');
            cover.htmlFor = sw.id; cover.appendChild(sw); el.prepend(cover);
        });
        document.querySelectorAll('.switch input[type=checkbox]:not([switch])').forEach(i => i.setAttribute('switch', ''));
    }
    new MutationObserver(arm).observe(document.documentElement, { childList: true, subtree: true });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arm); else arm();
    return { arm };
})();

/* ============================================================
   Preferences
   ============================================================ */
const LS = 'core';
const DEFAULTS = {
    appearance: 'dark', settle: 2500, minLen: 7, skipCommon: true, mergeTwo: false,
    startDelay: 2500, yesDir: 'up', wordCase: 'upper', undo: true, showCount: true,
    region: 'fr', sources: {}, keys: {}, chrono: true, force: 73, randN: true,
    prefetch: true, chipWords: true, welcomed: false, lastCapture: null,
    live: false, code: '', psToken: '', prefsV: 2, phone: '',
};
const newCode = () => Array.from({ length: 6 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)]).join('');
let P = DEFAULTS;
let lsWasEmpty = true;
try { lsWasEmpty = !localStorage.getItem(LS); } catch (e) {}
try { P = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(LS)) || {}); } catch (e) {}
P.sources = P.sources || {};
P.region = 'fr';
// Settings saved before Dec 2026 move to the new defaults once.
if ((P.prefsV || 1) < 2) {
    Object.assign(P, { settle: 2500, minLen: 7, skipCommon: true, startDelay: 2500, yesDir: 'up', wordCase: 'upper', undo: true, showCount: true, chipWords: true, prefsV: 2 });
}
if (!P.code) P.code = newCode();
if (!P.phone) P.phone = /Android/i.test(navigator.userAgent) ? 'android' : 'ios';
const droid = () => P.phone === 'android';
// The Android look is a generic app: its own name, and "Premium" in place of News+.
const BRAND = () => droid() ? 'À la une' : 'News';
const PLUS = () => droid() ? 'Premium' : 'News+';
const srcOn = k => P.sources[k] !== false;
function save() { try { localStorage.setItem(LS, JSON.stringify(P)); } catch (e) {} }
save();

function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}
const darkMQ = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
const isDark = () => P.appearance === 'dark' || (P.appearance === 'auto' && darkMQ && darkMQ.matches);
function applyLook() {
    document.body.classList.toggle('light', !isDark());
    document.body.classList.toggle('droid', droid());
    const b = $('brand-name'); if (b) b.textContent = BRAND();
    if (typeof Reveal !== 'undefined' && !Reveal.active) setGP('Obtenir ' + PLUS());
    setThemeColor();
}
if (darkMQ && darkMQ.addEventListener) darkMQ.addEventListener('change', applyLook);

/* ============================================================
   Publishers
   ============================================================ */
const PUBS = {
    franceinfo: { name: 'franceinfo', wm: '<span class="wmk sans">franceinfo</span>' },
    vingtminutes: { name: '20 Minutes', wm: '<span class="wmk caps">20 MINUTES</span>' },
    lemonde: { name: 'Le Monde', wm: '<span class="wmk guardian">Le Monde</span>' },
    france24: { name: 'France 24', wm: '<span class="wmk caps">FRANCE 24</span>' },
    bfmtv: { name: 'BFMTV', wm: '<span class="wmk caps">BFMTV</span>' },
    lequipe: { name: 'L’Équipe', wm: '<span class="wmk mirror">L’ÉQUIPE</span>' },
};
const wm = src => (PUBS[src] || {}).wm || `<span class="wmk generic">${esc(src)}</span>`;

// La France : ses médias (les unes d'abord, dans l'ordre où la une les mélange), puis les rubriques.
// Flux repris de listes publiques de flux RSS : à tester dans l'app (un flux mort est simplement ignoré).
const REGIONS = {
    fr: {
        name: 'France', locale: 'fr-FR', local: 'Paris, Lille, Lyon', hero: ['franceinfo', 'vingtminutes', 'lemonde'],
        pubs: ['franceinfo', 'vingtminutes', 'lemonde', 'france24', 'bfmtv', 'lequipe'],
        feeds: [
            { src: 'franceinfo', u: 'https://www.francetvinfo.fr/titres.rss' },
            { src: 'vingtminutes', u: 'https://www.20minutes.fr/feeds/rss-une.xml' },
            { src: 'lemonde', u: 'https://www.lemonde.fr/rss/une.xml' },
            { src: 'france24', u: 'https://www.france24.com/fr/rss' },
            { src: 'bfmtv', u: 'https://www.bfmtv.com/rss/info/flux-rss/flux-toutes-les-actualites/' },
            { src: 'franceinfo', u: 'https://www.francetvinfo.fr/france.rss' },
            { src: 'franceinfo', u: 'https://www.francetvinfo.fr/monde.rss' },
            { src: 'franceinfo', topic: 'Sport', u: 'https://www.francetvinfo.fr/sports.rss' },
            { src: 'lequipe', topic: 'Sport', u: 'https://www.lequipe.fr/rss/actu_rss.xml' },
            { src: 'franceinfo', topic: 'Santé', u: 'https://www.francetvinfo.fr/sante.rss' },
            { src: 'franceinfo', topic: 'Économie', u: 'https://www.francetvinfo.fr/economie.rss' },
            { src: 'lemonde', topic: 'Économie', u: 'https://www.lemonde.fr/economie/rss_full.xml' },
            { src: 'franceinfo', topic: 'Culture', u: 'https://www.francetvinfo.fr/culture.rss' },
            { src: 'lemonde', topic: 'Culture', u: 'https://www.lemonde.fr/culture/rss_full.xml' },
            { src: 'franceinfo', topic: 'Politique', u: 'https://www.francetvinfo.fr/politique.rss' },
            { src: 'franceinfo', topic: 'Sciences', u: 'https://www.francetvinfo.fr/sciences.rss' },
            { src: 'franceinfo', topic: 'Société', u: 'https://www.francetvinfo.fr/societe.rss' },
        ],
    },
};
const REG = () => REGIONS.fr;
const LOCALE = () => REG().locale;
const TOPICS = ['Sport', 'Santé', 'Économie', 'Culture', 'Politique', 'Sciences'];
// Pages that aren't articles: live blogs, video, galleries, audio.
const SKIP_LINK = /\/(live|directs?|videos?|vidéos?|diaporamas?|replay|replay-radio|podcasts?|emissions?|audio|gallery|galleries)\/|-en-direct|\/direct-|liveblog/i;

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
const stripHtml = s => { const d = document.createElement('div'); d.innerHTML = s || ''; return (d.textContent || '').replace(/\s+/g, ' ').trim(); };
function widthOf(u) { const m = /[?&](?:width|w)=(\d+)/.exec(u) || /\/(\d{3,4})\//.exec(u) || /\/s(\d{2,4})\//.exec(u); return m ? +m[1] : 0; }
function bestImage(it) {
    const c = [];
    const e = it.enclosure || {};
    if (e.link && !/video|audio/.test(e.type || '')) c.push(e.link);
    (e.media || []).forEach(m => m && m.link && m.medium !== 'video' && c.push(m.link));
    if (it.thumbnail) c.push(it.thumbnail);
    const im = /<img[^>]+src="([^"]+)"/i.exec(it.content || it.description || '');
    if (im) c.push(im[1]);
    if (!c.length) return '';
    c.sort((a, b) => widthOf(b) - widthOf(a));
    return upgradeImg(c[0]);
}
function upgradeImg(u) {
    if (!u) return '';
    u = u.replace(/^http:/, 'https:');
    if (/ichef\.bbci\.co\.uk/.test(u)) u = u.replace(/\/ace\/(standard|ws)\/\d+\//, '/ace/$1/976/');
    if (/mirror\.co\.uk|irishmirror|reachplc/.test(u)) u = u.replace(/\/ALTERNATES\/s\d+\//, '/ALTERNATES/s1200/');
    if (/s\.abcnews\.com/.test(u)) u = u.replace(/_(\d+x\d+t?)_\d{2,4}\.jpg/, '_$1_992.jpg');
    if (/brightspotcdn|npr\.org/.test(u)) u = u.replace(/\/resize\/\d+x\d+!?\//, '/resize/1200/');
    if (/i\.dailymail/.test(u)) u = u.replace(/-image-[a-z]-\d+_/, m => m);
    return u;
}
function parseDate(s) {
    if (!s) return Date.now();
    // rss2json gives "2026-11-30 00:09:35" in UTC
    const t = Date.parse(/^\d{4}-\d\d-\d\d \d/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
    return isNaN(t) ? Date.now() : t;
}
function ago(t) {
    const m = Math.max(1, Math.round((Date.now() - t) / 60000));
    if (m < 60) return 'il y a ' + m + ' min';
    const h = Math.round(m / 60);
    if (h < 24) return 'il y a ' + h + ' h';
    const d = Math.round(h / 24);
    return d < 7 ? 'il y a ' + d + ' j' : 'il y a ' + Math.round(d / 7) + ' sem.';
}

/* ---- Fetching feeds: rss2json first (CORS-friendly JSON), raw XML through a proxy as a fallback ---- */
async function fetchJSON(url, ms) {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), ms || 9000);
    try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    finally { clearTimeout(tm); }
}
async function fetchText(url, ms, opts) {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), ms || 12000);
    try { const r = await fetch(url, Object.assign({ signal: ctl.signal }, opts || {})); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); }
    finally { clearTimeout(tm); }
}
// Everything through the free reader goes in single file, three at a time, and is tried again
// if the reader says "slow down" (it allows about 20 a minute).
const Jina = {
    running: 0, waiting: [],
    async get(url, ms) {
        if (this.running >= 3) await new Promise(r => this.waiting.push(r));
        this.running++;
        try {
            for (let k = 0; ; k++) {
                try { return await fetchText('https://r.jina.ai/' + url, ms, { headers: { 'X-Return-Format': 'html' } }); }
                catch (e) { if (k >= 2 || !/HTTP (429|50[234])/.test(String(e.message))) throw e; await sleep(2500 * (k + 1)); }
            }
        } finally { this.running--; const n = this.waiting.shift(); if (n) n(); }
    },
};
function parseXmlFeed(xml) {
    const d = new DOMParser().parseFromString(String(xml).trim(), 'text/xml');
    return [...d.querySelectorAll('item')].map(n => {
        const g = sel => { const e = n.getElementsByTagName(sel)[0]; return e ? e.textContent : ''; };
        const media = [...n.getElementsByTagName('media:content'), ...n.getElementsByTagName('media:thumbnail'), ...n.getElementsByTagName('enclosure')]
            .map(e => ({ link: e.getAttribute('url'), medium: e.getAttribute('medium') || 'image' })).filter(m => m.link);
        return { title: g('title'), link: g('link'), pubDate: g('pubDate'), author: g('dc:creator') || g('author'), description: g('description'), enclosure: { link: media[0] && media[0].link, media } };
    });
}
async function loadFeed(f) {
    try {
        const j = await fetchJSON('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(f.u), 9000);
        if (j.status !== 'ok') throw new Error(j.message || 'feed');
        return j.items || [];
    } catch (e) {
        // rss2json turns away feeds it hasn't seen when too many arrive at once; the reader passes raw XML through.
        try {
            const items = parseXmlFeed(await Jina.get(f.u, 15000));
            if (items.length) return items;
        } catch (e2) {}
        const xml = await fetchText('https://api.allorigins.win/raw?url=' + encodeURIComponent(f.u), 12000);
        return parseXmlFeed(xml);
    }
}
function normalise(raw, f) {
    const link = (raw.link || '').trim();
    const title = stripHtml(raw.title);
    if (!link || !title || SKIP_LINK.test(link)) return null;
    if (/^(en direct|direct|vidéo|video|diaporama|quiz|podcast|replay|à écouter|à regarder)\s*[:|–-]/i.test(title)) return null;
    let author = stripHtml(raw.author || '').replace(/^(par|by)\s+/i, '');
    if (author.length > 40 || /@/.test(author)) author = '';
    return {
        id: hash(link.replace(/[?#].*$/, '')), link, title, src: f.src, topic: f.topic || '',
        img: bestImage(raw), date: parseDate(raw.pubDate), author, desc: stripHtml(raw.description).slice(0, 400),
    };
}

const News = {
    items: [], loadedAt: 0, loading: null,
    restore() {
        try { const c = JSON.parse(localStorage.getItem('core.feed')); if (c && c.items && c.items.length && (c.region || 'uk') === P.region) { this.items = c.items; this.loadedAt = c.t; } } catch (e) {}
    },
    fresh() { return this.items.length && Date.now() - this.loadedAt < 12 * 60000; },
    refresh(force) {
        const reg = P.region;
        if (this.loading && this.loadingFor === reg) return this.loading;
        if (!force && this.fresh()) return Promise.resolve(this.items);
        const feeds = REG().feeds.filter(f => srcOn(f.src));
        this.loadingFor = reg;
        const run = this.loading = Promise.allSettled(feeds.map(f => loadFeed(f).then(list => list.map(r => normalise(r, f)).filter(Boolean))))
            .then(results => {
                const all = [], seen = new Set();
                results.forEach(r => { if (r.status === 'fulfilled') r.value.forEach(it => { const k = it.title.toLowerCase().slice(0, 60); if (!seen.has(it.id) && !seen.has(k)) { seen.add(it.id); seen.add(k); all.push(it); } }); });
                if (reg !== P.region) return this.items; // the country changed while this was loading
                if (all.length < 8) throw new Error('No news came back');
                this.items = all; this.loadedAt = Date.now();
                try { localStorage.setItem('core.feed', JSON.stringify({ t: this.loadedAt, region: P.region, items: all })); } catch (e) {}
                Menu.setHeadlines(all.map(i => i.title));
                return all;
            })
            .finally(() => { if (this.loading === run) this.loading = null; renderNewsStatus(); });
        return run;
    },
};

/* ============================================================
   The Today feed
   ============================================================ */
const DOTS = '<span class="dots"><svg viewBox="0 0 19 5" fill="currentColor"><circle cx="2.5" cy="2.5" r="2"/><circle cx="9.5" cy="2.5" r="2"/><circle cx="16.5" cy="2.5" r="2"/></svg></span>';
const CHEV = '<svg viewBox="0 0 9 15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 1.5 7.5 7.5 1.5 13.5"/></svg>';
const byId = new Map();
function metaLine(it) { return `<div class="meta"><span>${ago(it.date)}${it.author ? ' · ' + esc(it.author) : ''}</span>${DOTS}</div>`; }
const imgTag = (it, cls) => it.img ? `<img class="img ${cls || ''}" src="${esc(upgradeImg(it.img))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : '';
function heroCard(it) {
    return `<div class="card hero" data-id="${it.id}">${imgTag(it)}<div class="tx"><div class="wm">${wm(it.src)}</div><h3>${esc(it.title)}</h3>${metaLine(it)}</div></div>`;
}
function smallCard(it, opts) {
    opts = opts || {};
    return `<div class="card small" data-id="${it.id}"><div class="row2"><div><div class="wm">${wm(it.src)}</div><h3>${esc(it.title)}</h3></div>${imgTag(it)}</div>${opts.topic && it.topic ? `<div class="topic">${esc(it.topic)}</div>` : ''}${metaLine(it)}</div>`;
}
function buildFeed(items) {
    byId.clear(); items.forEach(i => byId.set(i.id, i));
    const used = new Set();
    const now = Date.now();
    const recent = items.filter(i => now - i.date < 48 * 3600e3);
    const pool = (recent.length > 20 ? recent : items).slice();
    // Front pages: round-robin across publishers, newest first within each.
    const bySrc = {};
    pool.filter(i => !i.topic).sort((a, b) => b.date - a.date).forEach(i => (bySrc[i.src] = bySrc[i.src] || []).push(i));
    const order = REG().pubs.filter(s => bySrc[s]);
    const front = [];
    for (let k = 0; order.some(s => bySrc[s][k]); k++) order.forEach(s => bySrc[s][k] && front.push(bySrc[s][k]));
    const take = (list, n, needImg) => {
        const out = [];
        // D'abord les articles illustrés ; s'il n'y en a pas assez (certains flux français n'ont pas d'image), on complète sans image.
        for (const strict of needImg ? [true, false] : [false]) {
            for (const i of list) { if (out.length >= n) break; if (used.has(i.id) || (strict && !i.img)) continue; used.add(i.id); out.push(i); }
        }
        return out;
    };
    const topic = t => pool.filter(i => i.topic === t).sort((a, b) => b.date - a.date);
    const heroFrom = list => take(list.filter(i => REG().hero.includes(i.src)), 1, true)[0] || take(list, 1, true)[0];
    let h = '';
    const section = (title, cls, sub) => `<div class="n-sec ${cls || ''}" ${title ? `data-sec="${esc(title)}"` : ''}>${esc(title)}</div>${sub ? `<div class="n-sec-sub">${esc(sub)}</div>` : ''}`;

    // Top Stories
    const top1 = heroFrom(front);
    h += section('À la une', 'red');
    if (top1) h += heroCard(top1);
    take(front, 4, true).forEach(i => h += smallCard(i, { topic: true }));
    h += `<div class="local"><div class="t"><b>Actualités de votre région</b><small>Avec ${REG().local} et plus encore ›</small></div><div class="pin"><svg viewBox="0 0 22 26" fill="#fff"><path d="M11 0C5 0 0 4.8 0 10.7 0 18 11 26 11 26s11-8 11-15.3C22 4.8 17 0 11 0zm0 15a4.3 4.3 0 1 1 0-8.6 4.3 4.3 0 0 1 0 8.6z"/></svg></div></div>`;
    h += `<div class="n-chosen">${droid() ? 'Choisi par nos rédacteurs' : 'Choisi par les rédacteurs d’Apple News'}</div><div class="n-more">Plus d’articles à la une${CHEV}</div>`;

    // Trending
    const trend = take(front, 5, true);
    if (trend.length) { h += section('Articles tendance'); trend.forEach(i => h += smallCard(i)); }

    // Must Reads
    const mr = heroFrom(front.slice().reverse());
    if (mr) { h += section('À lire absolument', 'red') + heroCard(mr); take(front, 2, true).forEach(i => h += smallCard(i)); }

    // Reader Favourites
    const rf = heroFrom(topic('Culture').concat(front));
    if (rf) { h += section('Les favoris des lecteurs') + heroCard(rf); take(front, 2, true).forEach(i => h += smallCard(i)); }

    // For You
    const fy = heroFrom(topic('Santé').concat(topic('Société')));
    const fyList = topic('Société').concat(topic('Santé'), front);
    if (fy || fyList.length) {
        h += section('Pour vous', 'green', 'Recommandations selon les sujets et chaînes que vous lisez.');
        if (fy) h += heroCard(fy);
        take(fyList, 3, true).forEach(i => h += smallCard(i, { topic: true }));
    }

    // Topic desks
    TOPICS.forEach(t => {
        const list = topic(t);
        const got = take(list, 3, true);
        if (!got.length) return;
        h += section(t);
        h += heroCard(got[0]);
        got.slice(1).forEach(i => h += smallCard(i));
    });
    // Anything left from the front pages
    const rest = take(front, 8, true);
    if (rest.length) { h += section('Plus d’articles'); rest.forEach(i => h += smallCard(i)); }

    $('feed-body').innerHTML = h;
    Chips.topics = TOPICS.filter(t => $('feed-body').querySelector(`[data-sec="${t}"]`)).concat(['Monde', 'Tech', 'Cuisine']).slice(0, 8);
    Chips.render();
    // Fetch the top of the page ahead, in the order a spectator meets it.
    if (P.prefetch) [...$('feed-body').querySelectorAll('.card')].slice(0, 12).forEach(c => Reader.queue(byId.get(c.dataset.id)));
}
function spinner(el) { el.innerHTML = Array.from({ length: 8 }, (_, k) => `<i style="transform:rotate(${k * 45}deg);animation-delay:${(k - 8) * 0.1}s"></i>`).join(''); }

// Affiche l'erreur à l'écran au lieu d'un fil vide, pour pouvoir la signaler.
function safeBuild(items) {
    try {
        buildFeed(items);
        if (!$('feed-body').querySelector('.card')) $('feed-body').insertAdjacentHTML('beforeend', '<div class="n-empty">Aucun article affichable (' + items.length + ' chargés).</div>');
    } catch (e) { $('feed-body').innerHTML = '<div class="n-empty">Erreur d’affichage :<br>' + esc(e && e.message || e) + '</div>'; }
}
async function openFeed() {
    $('n-date').textContent = new Date().toLocaleDateString(LOCALE(), { day: 'numeric', month: 'long' });
    const feed = $('feed');
    if (!feed.dataset.built || !News.fresh()) {
        if (News.items.length && (News.fresh() || !navigator.onLine)) safeBuild(News.items);
        else {
            $('feed-body').innerHTML = '<div class="n-loading"><div class="spinner" id="feed-spin"></div></div>'; spinner($('feed-spin'));
            try { safeBuild(await News.refresh(true)); }
            catch (e) { if (News.items.length) safeBuild(News.items); else $('feed-body').innerHTML = '<div class="n-empty">Impossible de charger les articles pour le moment.<br>Vérifiez votre connexion et réessayez.</div>'; }
        }
        feed.dataset.built = '1';
        feed.scrollTop = 0;
    }
}

/* ============================================================
   The reader: full stories through r.jina.ai (a free reader that
   returns any page's HTML with CORS), cleaned up with Readability.
   ============================================================ */
const KICK = { politique: 'Politique', sport: 'Sport', sports: 'Sport', football: 'Football', foot: 'Football', rugby: 'Rugby', tennis: 'Tennis', basket: 'Basket', sante: 'Santé', economie: 'Économie', eco: 'Économie', entreprises: 'Entreprises', culture: 'Culture', cinema: 'Cinéma', musique: 'Musique', livres: 'Livres', series: 'Séries', television: 'Télévision', medias: 'Médias', sciences: 'Sciences', decouverte: 'Découverte', technologies: 'Technologies', internet: 'Tech', tech: 'Tech', 'high-tech': 'High-tech', monde: 'Monde', international: 'International', europe: 'Europe', france: 'France', societe: 'Société', 'faits-divers': 'Faits divers', justice: 'Justice', education: 'Éducation', environnement: 'Environnement', planete: 'Planète', climat: 'Climat', opinions: 'Opinions', idees: 'Idées', tribunes: 'Tribunes', voyage: 'Voyage', gastronomie: 'Gastronomie', cuisine: 'Cuisine', people: 'People', 'actu-generale': 'Actualités', actualite: 'Actualités', 'm-styles': 'Styles' };
function kicker(it) {
    try {
        const segs = new URL(it.link).pathname.split('/').filter(Boolean);
        for (const s of segs) if (KICK[s]) return KICK[s];
    } catch (e) {}
    return it.topic || 'Actualités';
}
const JUNK = /^(publicité|sponsorisé|abonnez-vous|s.abonner|lire aussi|à lire aussi|lire la suite|lire également|sur le même sujet|articles? (liés|similaires)|suivez-nous|rejoignez-nous|cliquez ici|partager (cet|sur)|copyright|©|newsletter|les plus lus|le plus lu|regarder\s*:|écouter\s*:|vidéo\s*:|contactez-nous|ne manquez pas|politique de confidentialité|vous aimerez aussi|à voir aussi|crédit photo|source de l.image|suivez l.actualité|en savoir plus|réservé aux abonnés|article réservé|advertisement|read more)/i;
const KEEP = new Set(['P', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'FIGURE', 'FIGCAPTION', 'IMG', 'A', 'STRONG', 'B', 'EM', 'I', 'BR']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'FORM', 'BUTTON', 'SVG', 'VIDEO', 'AUDIO', 'NOSCRIPT', 'TABLE', 'INPUT', 'SELECT', 'TEXTAREA', 'ASIDE', 'NAV', 'FOOTER', 'HEADER', 'OBJECT', 'EMBED', 'CANVAS', 'TEMPLATE']);
function cleanBody(html, title, heroUrl) {
    const src = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html').body.firstChild;
    const out = document.createElement('div');
    function walk(node, into) {
        for (const n of [...node.childNodes]) {
            if (n.nodeType === 3) { into.appendChild(document.createTextNode(n.data)); continue; }
            if (n.nodeType !== 1) continue;
            let tag = n.tagName;
            if (DROP.has(tag)) continue;
            if (tag === 'H1' || tag === 'H4' || tag === 'H5' || tag === 'H6') tag = 'H3';
            if (tag === 'PICTURE') { const im = n.querySelector('img'); if (im) walk({ childNodes: [im] }, into); continue; }
            if (!KEEP.has(tag)) {
                // Block wrappers become paragraphs only when they hold bare text.
                if (/^(DIV|SECTION|ARTICLE|MAIN|SPAN|HGROUP|DETAILS|SUMMARY|TIME|SMALL|SUP|SUB|U|MARK|CITE|Q|ABBR|DD|DT|DL)$/.test(tag)) walk(n, into);
                continue;
            }
            if (tag === 'IMG') {
                let s = n.getAttribute('src') || '';
                const ss = n.getAttribute('srcset');
                if (ss) { const parts = ss.split(',').map(p => p.trim().split(/\s+/)); const big = parts.sort((a, b) => (parseInt(b[1]) || 0) - (parseInt(a[1]) || 0))[0]; if (big && /^https?:/.test(big[0])) s = big[0]; }
                const w = +n.getAttribute('width') || 0;
                if (!/^https?:/.test(s) || (w && w < 120) || /placeholder|spacer|pixel|blank\.|1x1|logo|icon|avatar|grey-placeholder/i.test(s)) continue;
                if (heroUrl && sameImage(s, heroUrl)) continue;
                const img = document.createElement('img'); img.src = upgradeImg(s); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
                img.setAttribute('onerror', "this.closest('figure')?this.closest('figure').remove():this.remove()");
                if (into.tagName === 'FIGURE') into.appendChild(img);
                else { const f = document.createElement('figure'); f.appendChild(img); into.appendChild(f); }
                continue;
            }
            const el = document.createElement(tag);
            if (tag === 'A') { /* links are styled but never followed */ }
            walk(n, el);
            into.appendChild(el);
        }
    }
    walk(src, out);
    // Tidy: drop junk paragraphs, empty blocks, a repeated headline, empty figures, BBC caption prefixes.
    out.querySelectorAll('figcaption').forEach(fc => { fc.textContent = fc.textContent.replace(/^\s*Image (caption|source),\s*/i, '').replace(/Image source,.*$/i, '').trim(); if (!fc.textContent) fc.remove(); });
    out.querySelectorAll('figure').forEach(f => { if (!f.querySelector('img')) { const t = f.textContent.trim(); if (t) { const p = document.createElement('p'); p.textContent = t; f.replaceWith(p); } else f.remove(); } });
    out.querySelectorAll('p, h2, h3, li, blockquote').forEach(p => {
        const t = p.textContent.replace(/\s+/g, ' ').trim();
        if (!t && !p.querySelector('img')) { p.remove(); return; }
        if (t.length < 120 && JUNK.test(t)) p.remove();
    });
    const first = out.querySelector('h2, h3, p');
    if (first && title && first.textContent.trim().toLowerCase() === title.trim().toLowerCase()) first.remove();
    // Stray inline text at the top level gets wrapped into paragraphs.
    [...out.childNodes].forEach(n => { if (n.nodeType === 3 && n.data.trim()) { const p = document.createElement('p'); p.textContent = n.data.trim(); n.replaceWith(p); } else if (n.nodeType === 3) n.remove(); });
    ['A', 'STRONG', 'B', 'EM', 'I'].forEach(t => out.querySelectorAll(':scope > ' + t).forEach(n => { const p = document.createElement('p'); n.replaceWith(p); p.appendChild(n); }));
    return out.innerHTML;
}
function sameImage(a, b) {
    const k = u => { try { const p = new URL(u).pathname.split('/').pop().replace(/\.(jpe?g|png|webp|avif)$/i, ''); return p.slice(-24); } catch (e) { return u; } };
    return k(a) === k(b);
}

const Reader = {
    mem: new Map(), inflight: new Map(), q: [], busy: false,
    store() {
        try {
            const arr = [...this.mem.entries()].slice(-18).map(([k, v]) => [k, v]);
            localStorage.setItem('core.arts', JSON.stringify(arr));
        } catch (e) { try { localStorage.removeItem('core.arts'); } catch (e2) {} }
    },
    restore() { try { (JSON.parse(localStorage.getItem('core.arts')) || []).forEach(([k, v]) => this.mem.set(k, v)); } catch (e) {} },
    get(it) {
        if (this.mem.has(it.id)) return Promise.resolve(this.mem.get(it.id));
        if (this.inflight.has(it.id)) return this.inflight.get(it.id);
        const p = this.fetch(it).then(a => { this.mem.set(it.id, a); this.store(); return a; }).finally(() => this.inflight.delete(it.id));
        this.inflight.set(it.id, p);
        return p;
    },
    async fetch(it) {
        let html = '', lastErr;
        for (let attempt = 0; attempt < 2 && !html; attempt++) {
            try {
                html = await Jina.get(it.link, 20000);
                if (html.length < 1500 || /<title>\s*(Access Denied|Just a moment|Attention Required)/i.test(html)) throw new Error('blocked');
            } catch (e) { lastErr = e; html = ''; if (attempt === 0) await sleep(1200); }
        }
        if (!html) throw lastErr || new Error('no page');
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const base = doc.createElement('base'); base.href = it.link; doc.head.prepend(base);
        const metaC = sel => { const m = doc.querySelector(sel); return m ? (m.getAttribute('content') || '').trim() : ''; };
        let hero = metaC('meta[property="og:image"]') || metaC('meta[name="twitter:image"]') || it.img;
        const stand = metaC('meta[property="og:description"]') || metaC('meta[name="description"]') || it.desc;
        const published = metaC('meta[property="article:published_time"]') || metaC('meta[name="article:published_time"]') || metaC('meta[itemprop="datePublished"]');
        const authorMeta = metaC('meta[name="author"]') || metaC('meta[property="article:author"]');
        // Lazy images keep their real address in data attributes.
        doc.querySelectorAll('img').forEach(img => {
            const ds = img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || img.getAttribute('data-srcset');
            if (ds && (!img.getAttribute('src') || /^data:|placeholder|grey/i.test(img.getAttribute('src')))) img.setAttribute('src', ds.split(/[\s,]/)[0]);
            try { if (img.getAttribute('src')) img.setAttribute('src', new URL(img.getAttribute('src'), it.link).href); } catch (e) {}
        });
        doc.querySelectorAll('picture source[srcset]').forEach(s => { const img = s.parentNode.querySelector('img'); if (img && (!img.getAttribute('src') || /^data:/.test(img.getAttribute('src')))) img.setAttribute('src', s.getAttribute('srcset').split(/[\s,]/)[0]); });
        const r = new Readability(doc, { charThreshold: 300 }).parse();
        if (!r || !r.content) throw new Error('no article');
        hero = upgradeImg(hero);
        const body = cleanBody(r.content, it.title, hero);
        const textLen = stripHtml(body).length;
        if (textLen < 200) throw new Error('too short');
        let by = (r.byline || authorMeta || it.author || '').replace(/^(par|by)\s+/i, '').replace(/\s+/g, ' ').trim();
        if (by.length > 60 || /https?:|@/.test(by)) by = it.author || '';
        return { body, hero, stand: stripHtml(stand).slice(0, 260), by, published: published || '' };
    },
    queue(it) { if (!it || this.mem.has(it.id) || this.q.includes(it)) return; this.q.push(it); this.pump(); },
    async pump() {
        if (this.busy || !this.q.length) return;
        this.busy = true;
        const it = this.q.shift();
        try { await this.get(it); } catch (e) {}
        await sleep(3200); // the free reader allows about 20 pages a minute
        this.busy = false; this.pump();
    },
};

let curArticle = null;
function fmtPublished(s, fallback) {
    const t = s ? Date.parse(s) : fallback;
    const d = new Date(isNaN(t) ? fallback : t);
    return 'Publié le ' + d.toLocaleDateString(LOCALE(), { day: 'numeric', month: 'long', year: 'numeric' }) + ' à ' + d.toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit' });
}
function renderArticle(it, a) {
    const host = $('art-host');
    // Branded share images carry a logo band, so the feed's own picture wins for those.
    let hero = (a && a.hero) || it.img, alt = it.img && it.img !== hero ? it.img : '';
    if (/branded_|\/social\/|og-image|fb-image/i.test(hero) && it.img) { alt = hero; hero = it.img; }
    const stand = (a && a.stand) || it.desc;
    const by = (a && a.by) || it.author;
    const body = a ? a.body : (it.desc ? `<p>${esc(it.desc)}</p>` : '');
    host.innerHTML = `<div class="art t-${it.src}">
        <div class="mast">${wm(it.src)}</div>
        ${hero ? `<div class="hero"><img src="${esc(hero)}" data-alt="${esc(alt)}" alt="" referrerpolicy="no-referrer" onerror="if(this.dataset.alt){this.src=this.dataset.alt;this.dataset.alt=''}else{this.parentNode.style.display='none'}"></div>` : ''}
        <div class="bar"></div>
        <div class="inner">
            <div class="kicker">${esc(kicker(it))}</div>
            <h1>${esc(it.title)}</h1>
            ${stand && stand.toLowerCase() !== it.title.toLowerCase() ? `<div class="stand">${esc(stand)}</div>` : ''}
            ${by ? `<div class="by">Par <b>${esc(by)}</b></div>` : ''}
            <div class="pub">${esc(fmtPublished(a && a.published, it.date))}</div>
            <div class="follow"><div><small>Restez informé avec</small>${wm(it.src)}</div><div class="fb">Suivre</div></div>
            <div class="body">${body}</div>
        </div>
    </div>`;
    const lastP = [...host.querySelectorAll('.body > p')].pop();
    if (lastP) lastP.insertAdjacentHTML('beforeend', '<span class="endmark"></span>');
}

async function openArticle(it) {
    if (!it) return;
    curArticle = it;
    Capture.reset(it);
    const scr = $('article-screen');
    $('art-host').innerHTML = '';
    $('a-top').classList.remove('hide');
    $('art-scroll').scrollTop = 0;
    scr.classList.add('active');
    void scr.offsetWidth; // commit the off-screen position so the slide-in animates
    scr.classList.add('in');
    const cached = Reader.mem.get(it.id);
    if (cached) { $('a-loading').style.display = 'none'; renderArticle(it, cached); Capture.arm(); return; }
    $('a-loading').style.display = 'flex'; spinner($('art-spin'));
    let a = null;
    try { a = await Reader.get(it); } catch (e) {}
    if (curArticle !== it) return;
    renderArticle(it, a);
    $('a-loading').style.display = 'none';
    Capture.arm();
}
function closeArticle(instant) {
    const scr = $('article-screen');
    if (!scr.classList.contains('active')) return;
    Capture.leave();
    curArticle = null;
    scr.classList.remove('in', 'drag');
    scr.style.transform = '';
    // Check for the top of the page once the story is fully gone. Checking straight away
    // missed it when the feed was never scrolled (the first story), as nothing else re-checks.
    const done = () => { scr.classList.remove('active'); $('art-host').innerHTML = ''; Reveal.watch(); };
    if (instant) done(); else setTimeout(done, 450);
}

/* ============================================================
   Capture: once the article has been still for the Stop Time,
   every word in view is remembered. The latest stop wins.
   ============================================================ */
// Only grammar words: nobody "likes" these. Real words (time, good, new, people) always stay in.
const keyOf = w => w.replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase();
// Uniquement des mots grammaticaux : personne n’en « choisit » un. Les vrais mots (temps, bon, nouveau) restent.
const STOP = new Set(("les des une aux ces ses mes tes nos vos leur leurs elle elles nous vous ils sont est ont été était étaient étant ayant avait avaient fut serait sera seront aurait auront pourrait pourraient devrait avec pour dans par sur sous sans chez vers entre contre depuis pendant avant après alors ainsi aussi donc mais car que qui quoi dont quand comme lorsque puisque parce afin cette cet ceux celle celles celui ceci cela tout tous toute toutes plus moins très bien peu encore déjà jamais toujours souvent même autre autres quel quelle quels quelles quelque quelques chaque plusieurs certains certaines notre votre être avoir fait faire peut peuvent doit doivent selon lors seulement notamment également désormais ensuite dès hors durant malgré parmi voici voilà rien aucun aucune non oui").split(/\s+/).map(keyOf));
function tokens(raw) {
    const out = [];
    const add = w => {
        // Élisions françaises : « l’économie » devient « économie », « qu’il » devient « il ».
        w = w.replace(/^['’‘]+|['’‘]+$/g, '').replace(/^(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)['’]/i, '');
        const key = keyOf(w);
        if (key.length < +P.minLen) return;
        if (P.skipCommon && STOP.has(key)) return;
        out.push({ w: w.replace(/['’]/g, '’'), k: key });
    };
    const parts = raw.split(/[-–—‐‑]/).filter(Boolean);
    parts.forEach(add);
    // "well-known": each half, and the whole thing, in case they think of it as one word.
    if (parts.length > 1) add(parts.join('-'));
    return out;
}
const STOP_DATE = /^(Publié|Publiée|Mis|Mise|Modifié|Modifiée|jour|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)$/i;
function visibleWords() {
    const root = $('art-host');
    const H = $('article-screen').getBoundingClientRect().height || innerHeight;
    const topEdge = 0, botEdge = H;
    const words = [], seen = new Set();
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const re = /[A-Za-zÀ-ÖØ-öø-ÿŒœ][A-Za-zÀ-ÖØ-öø-ÿŒœ'’\-–‐‑]*/g;
    let node;
    while ((node = tw.nextNode())) {
        const el = node.parentElement;
        if (!el || el.closest('.wmk, .fb')) continue;
        const br = el.getBoundingClientRect();
        if (br.bottom < topEdge || br.top > botEdge || br.height === 0) continue;
        re.lastIndex = 0; let m;
        while ((m = re.exec(node.data))) {
            range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
            const rects = range.getClientRects();
            let vis = false;
            for (const r of rects) { const on = Math.min(r.bottom, botEdge) - Math.max(r.top, topEdge); if (r.width > 0 && on >= Math.min(8, r.height * 0.4)) { vis = true; break; } }
            if (!vis) continue;
            // How likely someone settles on it: longer words, near the middle of the screen, in the story itself.
            const r0 = rects[0], yf = r0 ? ((r0.top + r0.bottom) / 2) / H : 0.5;
            const side = el.closest('.by, .pub, .kicker, figcaption, .follow') ? 4 : 0;
            tokens(m[0]).forEach(t => {
                t.s = Math.min(t.k.length, 10) - Math.abs(yf - 0.45) * 5 - side - (STOP_DATE.test(t.w) ? 4 : 0);
                if (!seen.has(t.k)) { seen.add(t.k); words.push(t); }
            });
        }
    }
    return words;
}
const Capture = {
    timer: 0, views: [], article: null, moved: 0,
    reset(it) { this.article = it; this.views = []; this.moved = Date.now(); clearTimeout(this.timer); },
    arm() { this.moved = Date.now(); clearTimeout(this.timer); this.timer = setTimeout(() => this.take(), +P.settle); },
    take() {
        if (!curArticle || $('a-loading').style.display !== 'none') return;
        const words = visibleWords();
        if (!words.length) return;
        this.views.push(words); if (this.views.length > 2) this.views.shift();
    },
    leave() {
        clearTimeout(this.timer);
        if (!this.article) return;
        // What is on screen as they leave is what they were looking at: the story never moves
        // after they stop, except when a late image pushes the text down, which this catches too.
        const now = curArticle && $('a-loading').style.display === 'none' ? visibleWords() : [];
        const still = Date.now() - this.moved >= +P.settle;
        const merge = (a, b) => { const seen = new Set(a.map(w => w.k)); return a.concat(b.filter(w => !seen.has(w.k))); };
        let words;
        if (!this.views.length) words = now;
        else if (still) words = now.length ? now : this.views[this.views.length - 1];
        else words = merge(this.views[this.views.length - 1], now); // they scrolled just before going back: keep both screens
        if (P.mergeTwo && this.views.length > 1) words = merge(words, this.views[this.views.length - 2]);
        if (!words.length) return;
        Reveal.load(words);
        P.lastCapture = { title: this.article.title, t: Date.now(), words: words.map(w => w.w) };
        save();
        this.article = null;
    },
};
$('art-scroll').addEventListener('scroll', () => {
    if (!curArticle) return;
    Capture.arm();
    // The top buttons slide away while reading down and come back when scrolling up.
    const y = $('art-scroll').scrollTop, last = +($('art-scroll').dataset.y || 0);
    if (y > last + 6 && y > 120) $('a-top').classList.add('hide'); else if (y < last - 6) $('a-top').classList.remove('hide');
    $('art-scroll').dataset.y = y;
}, { passive: true });

/* ============================================================
   Reveal: the progressive anagram in the Get News+ button.
   ============================================================ */
const FREQ = 'ESAINTRULODCMPVQGFBHJXYZKW';  // fréquence des lettres en français
// has: "A News+" = is there an A? dbl: "EE News+" = more than one E? starts: "S… News+" = begins with S? ends: "…T News+" = ends in T?
function qTest(q, k) { return q.t === 'dbl' ? k.split(q.L).length > 2 : q.t === 'starts' ? k[0] === q.L : q.t === 'ends' ? k[k.length - 1] === q.L : k.includes(q.L); }
const qLabel = q => q.t === 'dbl' ? q.L + q.L : q.t === 'starts' ? q.L + '…' : q.t === 'ends' ? '…' + q.L : q.L;
const Reveal = {
    words: [], answers: [], cur: null, active: false, done: false, pending: false, tTop: 0,
    load(words) { this.words = words; this.answers = []; this.cur = null; this.done = false; this.active = false; this.pending = words.length > 0; },
    clear() { this.words = []; this.answers = []; this.cur = null; this.done = false; this.active = false; this.pending = false; clearTimeout(this.tTop); $('feed').classList.remove('locked'); setGP('Obtenir ' + PLUS()); Chips.show(null); },
    // Words that fit every answer. If none do (a wrong answer), the words that fit all but the fewest.
    left() {
        const fit = w => this.answers.reduce((n, a) => n + (qTest(a, w.k) === a.yes ? 1 : 0), 0);
        let best = -1, out = [];
        this.words.forEach(w => { const s = fit(w); if (s > best) { best = s; out = [w]; } else if (s === best) out.push(w); });
        return out;
    },
    // The letter that splits what is left closest to half. When no letter does (the words share
    // exactly the same letters, like TEEN and TENT), ask about a double letter, then the first letter, then the last.
    pick(S) {
        const asked = new Set(this.answers.map(a => a.t + a.L));
        for (const t of ['has', 'dbl', 'starts', 'ends']) {
            let best = null, bestScore = Infinity;
            for (const L of FREQ) {
                if (asked.has(t + L)) continue;
                const q = { t, L };
                const c = S.reduce((n, w) => n + (qTest(q, w.k) ? 1 : 0), 0);
                if (c === 0 || c === S.length) continue;
                const score = Math.abs(c - S.length / 2) + FREQ.indexOf(L) * 0.001;
                if (score < bestScore) { bestScore = score; best = q; }
            }
            if (best) return best;
        }
        return null;
    },
    next() {
        const S = this.left();
        const q = S.length > 1 ? this.pick(S) : null;
        if (!q) { this.finish(S[0]); return; }
        this.cur = q; this.done = false;
        setGP(qLabel(q) + ' ' + PLUS(), P.showCount ? S.length : 0);
        Chips.show(S);
    },
    finish(w) {
        this.done = true; this.cur = null;
        if (!w) { setGP('Obtenir ' + PLUS()); return; }
        setGP(wordCase(w.w));
        Chips.show([w]);
        Live.send(wordCase(w.w));
    },
    answer(yes) { if (!this.active || this.done || !this.cur) return; this.answers.push(Object.assign({ yes }, this.cur)); this.next(); },
    undo() { if (!this.active || !this.answers.length) return; this.answers.pop(); this.next(); },
    begin() {
        if (!this.pending || this.active) return;
        this.active = true; this.pending = false;
        const f = $('feed'); f.scrollTop = 0; f.classList.add('locked');
        this.next();
    },
    // Back on the front page with a word waiting: start once they've sat at the very top.
    watch() {
        clearTimeout(this.tTop);
        if (!this.pending || this.active || current !== 'feed' || $('article-screen').classList.contains('active')) return;
        if ($('feed').scrollTop <= 4) this.tTop = setTimeout(() => { if ($('feed').scrollTop <= 4 && !$('article-screen').classList.contains('active')) this.begin(); }, +P.startDelay);
    },
};
// The topic pills: during the reveal the first four can show the most likely words left, shaded.
const Chips = {
    topics: [], words: [],
    render() {
        const fmt = w => wordCase(w.w);
        $('chiprow').innerHTML = this.topics.map((t, k) => this.words[k]
            ? `<div class="nchip guess">${esc(fmt(this.words[k]))}</div>`
            : `<div class="nchip" data-chip="${t}">${t}</div>`).join('');
        if (this.words.length) $('chiprow').scrollLeft = 0;
    },
    show(S) {
        const next = P.chipWords && Reveal.active && S && S.length ? S.slice().sort((a, b) => (b.s || 0) - (a.s || 0)).slice(0, 4) : [];
        if (next.map(w => w.k).join() === this.words.map(w => w.k).join()) return;
        this.words = next; this.render();
    },
};
function wordCase(w) { return P.wordCase === 'upper' ? w.toUpperCase() : P.wordCase === 'cap' ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w; }
function setGP(text, count) {
    if (window.chronoPaint) window.chronoPaint(text, count);
    $('gp-txt').innerHTML = esc(text) + (count ? `<small style="opacity:.55;font-size:12px;margin-left:5px">${count}</small>` : '');
}
$('feed').addEventListener('scroll', () => { if ($('feed').scrollTop > 12) NumTag.hide(); Reveal.watch(); }, { passive: true });
$('getplus').addEventListener('click', () => { if (Reveal.active && Reveal.done) Reveal.clear(); });

/* ---- Touch: answers, three-finger exit, edge-swipe back ---- */
(function gestures() {
    let t0 = null, multi = null;
    const avgY = ts => [...ts].reduce((s, t) => s + t.clientY, 0) / ts.length;
    document.addEventListener('touchstart', e => {
        if (e.touches.length >= 3) { multi = { y: avgY(e.touches), dy: 0 }; t0 = null; return; }
        if (e.touches.length === 1 && !multi) { const t = e.touches[0]; t0 = { x: t.clientX, y: t.clientY, time: Date.now() }; }
    }, { passive: true });
    document.addEventListener('touchmove', e => {
        if (multi && e.touches.length >= 3) { multi.dy = avgY(e.touches) - multi.y; e.preventDefault(); return; }
        if (Reveal.active && current === 'feed') e.preventDefault();
    }, { passive: false });
    document.addEventListener('touchend', e => {
        if (multi) {
            if (e.touches.length === 0) { const go = multi.dy > 60; multi = null; if (go && (current === 'feed')) show('menu'); }
            return;
        }
        if (!t0 || current !== 'feed' || !Reveal.active || Chrono.on) { t0 = null; return; }
        const t = e.changedTouches[0], dx = t.clientX - t0.x, dy = t.clientY - t0.y;
        t0 = null;
        if (Math.abs(dy) > 35 && Math.abs(dy) > Math.abs(dx) * 1.2) {
            const dir = dy < 0 ? 'up' : 'down';
            Reveal.answer(dir === P.yesDir);
        } else if (P.undo && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (!(dx > 0 && Chrono.canEnter())) Reveal.undo(); }
    }, { passive: true });

    // Swipe in from the left edge of a story to go back, like the real app.
    const scr = $('article-screen'); let edge = null;
    scr.addEventListener('touchstart', e => { const t = e.touches[0]; if (e.touches.length === 1 && t.clientX < 26) edge = { x: t.clientX, y: t.clientY, dx: 0 }; }, { passive: true });
    scr.addEventListener('touchmove', e => {
        if (!edge) return; const t = e.touches[0]; edge.dx = Math.max(0, t.clientX - edge.x);
        if (edge.dx > 8) { e.preventDefault(); scr.classList.add('drag'); scr.style.transform = `translateX(${edge.dx}px)`; }
    }, { passive: false });
    scr.addEventListener('touchend', () => {
        if (!edge) return; const far = edge.dx > innerWidth * 0.33; edge = null;
        scr.classList.remove('drag'); scr.style.transform = '';
        if (far) closeArticle();
    }, { passive: true });
})();
function holdable(el, ms, fn) {
    let t = 0;
    const start = () => { clearTimeout(t); t = setTimeout(fn, ms); };
    const stop = () => clearTimeout(t);
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('mousedown', start);
    ['touchend', 'touchcancel', 'touchmove', 'mouseup', 'mouseleave'].forEach(ev => el.addEventListener(ev, stop, { passive: true }));
}
holdable($('n-brand'), 2000, () => show('menu'));

/* ============================================================
   Télécommande Bluetooth : la plupart se comportent comme un clavier.
   Par défaut : flèche/page haut = glisser vers le haut, bas = vers le bas, gauche/droite = annuler.
   Dans les réglages, chaque action peut être associée à la touche de votre choix (mode apprentissage).
   ============================================================ */
const KEY_ACTIONS = [['yes', 'Oui'], ['no', 'Non'], ['undo', 'Annuler la dernière réponse'], ['reset', 'Nouveau mot (après la révélation)']];
const DEFAULT_KEYS = { up: ['ArrowUp', 'PageUp'], down: ['ArrowDown', 'PageDown'], undo: ['ArrowLeft', 'ArrowRight'] };
const Remote = { learning: null };
function keyLabel(k) { return ({ ArrowUp: 'Flèche haut', ArrowDown: 'Flèche bas', ArrowLeft: 'Flèche gauche', ArrowRight: 'Flèche droite', PageUp: 'Page précédente', PageDown: 'Page suivante', Enter: 'Entrée', Space: 'Espace', MediaTrackNext: 'Piste suivante', MediaTrackPrevious: 'Piste précédente', MediaPlayPause: 'Lecture/Pause' })[k] || k; }
function remoteAction(k) {
    const m = P.keys || {};
    for (const a of ['yes', 'no', 'undo', 'reset']) if (m[a] === k) return a;
    if (DEFAULT_KEYS.up.includes(k)) return P.yesDir === 'up' ? 'yes' : 'no';
    if (DEFAULT_KEYS.down.includes(k)) return P.yesDir === 'down' ? 'yes' : 'no';
    if (DEFAULT_KEYS.undo.includes(k)) return 'undo';
    return null;
}
document.addEventListener('keydown', e => {
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    const k = e.code || e.key;
    if (Remote.learning) {
        e.preventDefault();
        if (k !== 'Escape') { P.keys = Object.assign({}, P.keys, { [Remote.learning]: k }); save(); toast('Touche enregistrée : ' + keyLabel(k)); }
        Remote.learning = null; renderSettings(); return;
    }
    if (current !== 'feed' || !Reveal.active) return;
    const a = remoteAction(k);
    if (!a) return;
    e.preventDefault();
    if (e.repeat) return;
    if (a === 'yes') Reveal.answer(true);
    else if (a === 'no') Reveal.answer(false);
    else if (a === 'undo') { if (P.undo) Reveal.undo(); }
    else if (a === 'reset') { if (Chrono.on) Chrono.exit(); else if (Reveal.done) Reveal.clear(); }
});
function renderKeyRows() {
    const el = $('key-rows'); if (!el) return;
    el.innerHTML = KEY_ACTIONS.map(([a, t]) => {
        const learning = Remote.learning === a, k = (P.keys || {})[a];
        const sub = learning ? 'Appuyez maintenant sur la touche de la télécommande… (Échap pour annuler)' : k ? 'Touche : ' + keyLabel(k) : (a === 'reset' ? 'Non défini' : 'Par défaut (flèches / pages)');
        return `<div data-tap class="row" data-key="${a}"><div class="r-main"><div class="r-title">${t}</div><div class="r-sub">${esc(sub)}</div></div></div>`;
    }).join('');
}
$('key-rows').addEventListener('click', e => {
    const r = e.target.closest('[data-key]'); if (!r) return;
    Remote.learning = Remote.learning === r.dataset.key ? null : r.dataset.key; renderKeyRows();
});
$('key-reset').addEventListener('click', () => { P.keys = {}; Remote.learning = null; save(); renderSettings(); toast('Touches par défaut rétablies'); });

/* ============================================================
   Mode chronomètre : l'anagramme se déroule dans un écran façon Horloge iOS.
   - Balayage de gauche à droite pendant l'anagramme (une lettre affichée) : ouvre le chronomètre.
   - Les lettres s'affichent dans l'icône « Minuteurs », le mot à la place du libellé.
   - À l'arrêt par le spectateur : minutes et secondes réelles, centièmes ajustés pour que
     minutes + secondes + centièmes = le nombre forcé. L'icône et le libellé redeviennent normaux.
   - Balayage (dans un sens ou l'autre) depuis le chronomètre : retour à l'actualité, prêt pour un nouveau tour.
   ============================================================ */
const fixedN = () => Math.min(99, Math.max(65, parseInt(P.force, 10) || 73));
// Un nombre différent à chaque tour (entre 65 et 99), jamais l'un des derniers utilisés. Désactivable : nombre fixe.
const Round = {
    n: 0, hist: [],
    pick() {
        const pool = []; for (let i = 65; i <= 99; i++) if (!this.hist.includes(i)) pool.push(i);
        this.n = pool[Math.floor(Math.random() * pool.length)];
        this.hist.push(this.n); if (this.hist.length > 8) this.hist.shift();
    },
};
const forceN = () => { if (!P.randN) return fixedN(); if (!Round.n) Round.pick(); return Round.n; };
// Le nombre forcé s'affiche dans la loupe de la barre du bas ; il disparaît dès qu'on fait défiler.
const NumTag = {
    shown: false,
    els() { return [document.querySelector('.searchbtn'), document.querySelector('.dnav > div:last-child i')].filter(Boolean); },
    show() { if (!P.chrono) return; this.shown = true; this.els().forEach(e => { e.dataset.n = forceN(); e.classList.add('num'); }); },
    hide() { if (!this.shown) return; this.shown = false; this.els().forEach(e => e.classList.remove('num')); },
};
const Chrono = {
    on: false, running: false, frozen: false, mute: 0, t0: 0, base: 0, lapBase: 0, laps: [], raf: 0,
    fmt(ms) {
        const cs = Math.floor(ms / 10), c = cs % 100, sec = Math.floor(cs / 100);
        const p2 = n => String(n).padStart(2, '0');
        return `${p2(Math.floor(sec / 60))}:${p2(sec % 60)},${p2(c)}`;
    },
    elapsed() { return this.running ? this.base + (performance.now() - this.t0) : this.base; },
    // Centièmes ajustés : minutes + secondes (réelles) + centièmes = nombre forcé.
    forced(ms) {
        const N = forceN(), sec = Math.floor(Math.floor(ms / 10) / 100);
        const h = N - Math.floor(sec / 60) - (sec % 60);
        return h < 0 || h > 99 ? ms : (sec * 100 + h) * 10;   // trop tard (> ~6 min) : temps réel
    },
    tick() {
        const t = this.elapsed();
        $('ch-display').textContent = this.fmt(t);
        const first = $('ch-laps').querySelector('.ch-lapitem .ch-laptime');
        if (first && this.running) first.textContent = this.fmt(t - this.lapBase);
        if (this.running) this.raf = requestAnimationFrame(() => this.tick());
    },
    renderLaps() {
        const box = $('ch-laps'); box.innerHTML = '';
        if (!this.running && this.base === 0 && !this.laps.length) return;
        let mn = Infinity, mx = -Infinity;
        if (this.laps.length >= 2) this.laps.forEach(l => { mn = Math.min(mn, l.d); mx = Math.max(mx, l.d); });
        const cur = document.createElement('div'); cur.className = 'ch-lapitem';
        cur.innerHTML = `<span>Tour ${this.laps.length + 1}</span><span class="ch-laptime">${this.fmt(this.elapsed() - this.lapBase)}</span>`;
        box.appendChild(cur);
        for (let i = this.laps.length - 1; i >= 0; i--) {
            const l = this.laps[i], row = document.createElement('div'); row.className = 'ch-lapitem';
            if (this.laps.length >= 2) { if (l.d === mn) row.classList.add('best'); else if (l.d === mx) row.classList.add('worst'); }
            row.innerHTML = `<span>Tour ${l.n}</span><span>${this.fmt(l.d)}</span>`;
            box.appendChild(row);
        }
    },
    setBtns() {
        const st = $('ch-start'), lp = $('ch-lap');
        st.textContent = this.running ? 'Arrêter' : 'Démarrer';
        st.classList.toggle('ch-stop', this.running); st.classList.toggle('ch-start', !this.running);
        lp.disabled = !this.running && this.base === 0;
        lp.textContent = !this.running && this.base > 0 ? 'Effacer' : 'Tour';
    },
    reset() {
        cancelAnimationFrame(this.raf);
        this.running = false; this.frozen = false; this.t0 = 0; this.base = 0; this.lapBase = 0; this.laps = [];
        $('ch-display').textContent = '00:00,00'; $('ch-laps').innerHTML = ''; this.setBtns(); this.restoreTab();
    },
    startStop() {
        if (Date.now() < this.mute) return;
        if (!this.running) {
            this.running = true; this.t0 = performance.now(); this.setBtns(); this.renderLaps(); this.raf = requestAnimationFrame(() => this.tick());
        } else {
            const real = this.base + (performance.now() - this.t0);
            this.running = false; cancelAnimationFrame(this.raf);
            this.base = this.forced(real);
            $('ch-display').textContent = this.fmt(this.base);
            this.frozen = true; this.restoreTab();      // le spectateur a arrêté : l'icône et le libellé redeviennent normaux
            this.setBtns(); this.renderLaps();
        }
    },
    lapOrClear() {
        if (Date.now() < this.mute) return;
        if (this.running) { const t = this.elapsed(); this.laps.push({ n: this.laps.length + 1, d: t - this.lapBase }); this.lapBase = t; this.renderLaps(); }
        else { cancelAnimationFrame(this.raf); this.base = 0; this.lapBase = 0; this.laps = []; $('ch-display').textContent = '00:00,00'; $('ch-laps').innerHTML = ''; this.setBtns(); }
    },
    // ----- onglet « Minuteurs » : lettres dans l'icône, mot à la place du libellé -----
    iconHTML: null,
    restoreTab() {
        const ic = $('ch-timer-ic'), lb = $('ch-timer-lb');
        if (this.iconHTML === null) this.iconHTML = ic.innerHTML; else ic.innerHTML = this.iconHTML;
        lb.textContent = 'Minuteurs'; lb.style.fontSize = '';
    },
    paint(text, count) {
        if (!this.on || this.frozen) return;
        const ic = $('ch-timer-ic'), lb = $('ch-timer-lb');
        if (this.iconHTML === null) this.iconHTML = ic.innerHTML;
        if (text.endsWith(' ' + PLUS())) {                       // une question : la lettre dans l'icône
            const lab = text.slice(0, -(PLUS().length + 1));
            ic.innerHTML = `<span class="ch-let${lab.length > 1 && !/^[^…]…$|^…[^…]$/.test(lab) ? ' two' : ''}">${esc(lab)}${count ? `<sup>${count}</sup>` : ''}</span>`;
            lb.textContent = 'Minuteurs'; lb.style.fontSize = '';
        } else if (/^Obtenir /.test(text)) {                      // remise à zéro
            this.restoreTab();
        } else {                                                 // le mot final : à la place du libellé
            ic.innerHTML = this.iconHTML; lb.textContent = text; lb.style.fontSize = '';
            let fs = 10; while (lb.scrollWidth > lb.clientWidth && fs > 6) { fs -= 0.5; lb.style.fontSize = fs + 'px'; }
        }
    },
    canEnter() { return !!(P.chrono && current === 'feed' && Reveal.active && Reveal.cur && !Reveal.done && !this.on); },
    enter() {
        if (this.on) return;
        this.reset(); this.on = true; this.mute = Date.now() + 1300;
        $('chrono').classList.add('on'); $('chrono').setAttribute('aria-hidden', 'false');
        if (Reveal.cur) this.paint(qLabel(Reveal.cur) + ' ' + PLUS(), P.showCount ? Reveal.left().length : 0);
    },
    hide() {
        if (!this.on) return;
        cancelAnimationFrame(this.raf); this.running = false; this.on = false; this.mute = Date.now() + 1300;
        $('chrono').classList.remove('on'); $('chrono').setAttribute('aria-hidden', 'true'); this.restoreTab();
    },
    exit() {   // retour à l'actualité, prêt pour un nouveau tour (même nombre, nouveau mot)
        if (!this.on) return;
        this.hide(); Reveal.clear(); Round.pick(); NumTag.show();
    },
};
window.chronoPaint = (text, count) => Chrono.paint(text, count);
$('ch-start').addEventListener('click', () => Chrono.startStop());
$('ch-lap').addEventListener('click', () => Chrono.lapOrClear());
// Juste après une bascule, aucun clic parasite ne doit déclencher un article ou un bouton.
document.addEventListener('click', e => { if (Date.now() < Chrono.mute) { e.stopPropagation(); e.preventDefault(); } }, true);
(function chronoSwipe() {
    // Balayage de gauche à droite (comme le geste iOS « retour ») : bascule entre l'actualité et le chronomètre.
    let p = null;
    document.addEventListener('touchstart', e => {
        p = null;
        if (e.touches.length !== 1) return;
        if (Chrono.on && e.target.closest && e.target.closest('.ch-btn')) return;
        const t = e.touches[0]; p = { x: t.clientX, y: t.clientY, t: Date.now() };
    }, { passive: true });
    document.addEventListener('touchmove', e => { if (e.touches.length !== 1) p = null; }, { passive: true });
    document.addEventListener('touchend', e => {
        if (!p) return;
        const t = e.changedTouches[0], dx = t.clientX - p.x, dy = t.clientY - p.y, dt = Date.now() - p.t; p = null;
        if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || dt > 1200) return;
        if (Chrono.on) Chrono.exit();                          // depuis le chronomètre : dans un sens ou dans l'autre
        else if (dx > 0 && Chrono.canEnter()) Chrono.enter();  // depuis l'actualité : de gauche à droite
    }, { passive: true });
    // Le geste « retour » natif depuis le bord gauche déclenche aussi la bascule (sans quitter la page).
    try {
        history.pushState({ core: 1 }, '');
        window.addEventListener('popstate', () => {
            history.pushState({ core: 1 }, '');
            if (Chrono.on) Chrono.exit(); else if (Chrono.canEnter()) Chrono.enter();
        });
    } catch (_) {}
})();
$('set-saveforce').addEventListener('click', () => {
    const v = parseInt($('set-force').value, 10);
    if (!(v >= 65 && v <= 99)) { toast('Choisissez un nombre entre 65 et 99'); $('set-force').value = P.force; return; }
    P.force = v; save(); $('set-force').blur(); toast('Nombre forcé enregistré : ' + v);
});


$('feed-body').addEventListener('click', e => {
    if (Reveal.active) return;
    const c = e.target.closest('.card'); if (!c) return;
    openArticle(byId.get(c.dataset.id));
});
$('feed-body').addEventListener('touchstart', e => {
    if (Reveal.active) return;
    const c = e.target.closest('.card'); if (c) { const it = byId.get(c.dataset.id); if (it && !Reader.mem.has(it.id)) Reader.get(it).catch(() => {}); }
}, { passive: true });
$('chiprow').addEventListener('click', e => {
    if (Reveal.active) return;
    const c = e.target.closest('[data-chip]'); if (!c) return;
    const s = $('feed-body').querySelector(`[data-sec="${c.dataset.chip}"]`);
    if (s) $('feed').scrollTo({ top: s.offsetTop - 60, behavior: 'smooth' });
});
$('a-back').addEventListener('click', () => closeArticle());

/* ============================================================
   Main menu: drifting type, a floor of headlines, a live ticker
   ============================================================ */
const TAGLINES = ['Stop, on imprime', 'La une, tout de suite', 'Chaque mot compte', 'Lire entre les lignes', 'L’histoire jusqu’ici', 'Toute l’actualité qui vous passe par la tête', 'Dernière édition', 'Flash info', 'Édition spéciale', 'Confidentiel', 'Affaire en cours', 'Exclusif', 'À la une', 'Mot pour mot', 'En direct, sans filtre'];
const Menu = {
    heads: null,
    setHeadlines(list) { this.heads = list.slice(0, 40); this.build(); },
    build() {
        const pool = (this.heads && this.heads.length ? this.heads : []).concat(TAGLINES);
        const pickRow = (n, from) => { const a = []; for (let i = 0; i < n; i++) a.push(from[Math.floor(Math.random() * from.length)]); return a; };
        let rows = '';
        for (let r = 0; r < 16; r++) {
            const cls = r % 5 === 1 ? 'r' : r % 3 === 2 ? 's' : '';
            const src = cls === 's' ? TAGLINES : pool;
            const items = pickRow(6, src).map(t => `<span>${esc(t)}</span>`).join('');
            const dur = 70 + Math.random() * 80;
            rows += `<div class="press-row ${cls}" style="animation: ${r % 2 ? 'rowR' : 'rowL'} ${dur.toFixed(0)}s linear infinite">${items}${items}</div>`;
        }
        $('press').innerHTML = rows;
        const crawlList = (this.heads && this.heads.length ? this.heads.slice(0, 14) : TAGLINES);
        const crawl = crawlList.map(t => esc(t)).join('<b>●</b>');
        $('crawl').innerHTML = crawl + '<b>●</b>' + crawl + '<b>●</b>';
        $('crawl').style.animationDuration = Math.max(40, crawlList.join(' ').length * 0.28) + 's';
    },
};
const fx = {
    cv: $('menu-fx'), parts: [], running: false, raf: 0, w: 0, h: 0, dpr: 1,
    size() {
        this.dpr = Math.min(2, devicePixelRatio || 1);
        this.w = this.cv.clientWidth; this.h = this.cv.clientHeight;
        this.cv.width = this.w * this.dpr; this.cv.height = this.h * this.dpr;
    },
    spawn(initial) {
        const z = Math.random();
        const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        return {
            ch: L[Math.floor(Math.random() * 26)], x: Math.random() * this.w, y: initial ? Math.random() * this.h : this.h + 40,
            z, size: 10 + z * 30, vy: -(0.12 + z * 0.55), vx: (Math.random() - 0.5) * 0.15, rot: (Math.random() - 0.5) * 0.8, vr: (Math.random() - 0.5) * 0.004,
            red: Math.random() < 0.28, ph: Math.random() * 6.28, kind: Math.random() < 0.3 ? 'dust' : 'glyph',
        };
    },
    frame(t) {
        if (!this.running) return;
        const x = this.cv.getContext('2d');
        x.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        x.clearRect(0, 0, this.w, this.h);
        while (this.parts.length < 70) this.parts.push(this.spawn(this.parts.length < 60 && !this.seeded));
        this.seeded = true;
        for (const p of this.parts) {
            p.y += p.vy; p.x += p.vx + Math.sin(t / 1800 + p.ph) * 0.12 * p.z; p.rot += p.vr;
            const fade = Math.min(1, (this.h - p.y) / 120, p.y / 160);
            if (p.kind === 'dust') {
                const a = Math.max(0, fade) * (0.25 + 0.5 * p.z) * (0.6 + 0.4 * Math.sin(t / 300 + p.ph * 5));
                x.fillStyle = p.red ? `rgba(255,70,105,${a})` : `rgba(255,235,240,${a * 0.7})`;
                x.beginPath(); x.arc(p.x, p.y, 0.6 + p.z * 1.6, 0, 7); x.fill();
                continue;
            }
            const a = Math.max(0, fade) * (0.06 + p.z * 0.32);
            x.save(); x.translate(p.x, p.y); x.rotate(p.rot);
            x.font = `900 ${p.size}px "Playfair Display", Georgia, serif`;
            if (p.red) { x.shadowColor = 'rgba(255,40,80,0.9)'; x.shadowBlur = 14 * p.z; x.fillStyle = `rgba(255,80,115,${a * 1.6})`; }
            else { x.shadowBlur = 0; x.fillStyle = `rgba(255,240,244,${a})`; }
            x.fillText(p.ch, -p.size * 0.3, p.size * 0.35);
            x.restore();
        }
        this.parts = this.parts.filter(p => p.y > -60);
        this.raf = requestAnimationFrame(tt => this.frame(tt));
    },
    start() { if (this.running) return; this.running = true; this.size(); this.raf = requestAnimationFrame(t => this.frame(t)); },
    stop() { this.running = false; cancelAnimationFrame(this.raf); },
};
addEventListener('resize', () => { if (fx.running) fx.size(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) fx.stop(); else if (current === 'menu') fx.start(); });

/* ============================================================
   Screens + settings
   ============================================================ */
let current = 'menu', aboutFrom = 'settings';
function setThemeColor() {
    const tc = document.querySelector('meta[name=theme-color]');
    if (tc) tc.content = current === 'feed' ? (droid() ? (isDark() ? '#111318' : '#f7f8fc') : (isDark() ? '#000000' : '#ffffff')) : '#060304';
}
function show(name) {
    if (name !== 'feed') Chrono.hide();
    if (current === 'feed' && name !== 'feed') { closeArticle(true); Reveal.clear(); }
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    $(name + '-screen').classList.add('active');
    if (name !== 'feed') $(name + '-screen').scrollTop = 0;
    current = name;
    if (name === 'settings') renderSettings();
    if (name === 'feed') { openFeed(); NumTag.show(); } else NumTag.hide();
    if (name === 'menu') { fx.start(); News.refresh().catch(() => {}); } else fx.stop();
    setThemeColor();
}
document.querySelectorAll('[data-go]').forEach(el => el.addEventListener('click', () => {
    if (el.dataset.go === 'about') aboutFrom = current;
    show(el.dataset.go === 'back-about' ? aboutFrom : el.dataset.go);
}));

/* ============================================================
   Live link / API. The final word is published to an ntfy.sh
   topic named after the link code. Anything can read it: the
   receiver page, the ntfy app, or a plain HTTP request.
   ============================================================ */
const NTFY = 'https://ntfy.sh';
const PS_SAVE = 'https://bsmagic.app/api/textbuffer.php?action=save';
const topic = () => 'core-' + P.code;
const receiverURL = () => new URL('receiver.html?c=' + encodeURIComponent(P.code), location.href).href;
const Live = {
    last: '', lastAt: 0,
    send(word, force) {
        if ((!P.live && !force) || !word) return;
        // One send per reveal: undoing and landing on the same word again doesn't repeat it.
        if (!force && word === this.last && Date.now() - this.lastAt < 60000) return;
        this.last = word; this.lastAt = Date.now();
        const ntfy = fetch(NTFY + '/', { method: 'POST', keepalive: true, body: JSON.stringify({ topic: topic(), title: 'CORE', message: word, tags: ['newspaper'] }) })
            .then(r => r.ok).catch(() => false);
        // PeekSmith's own text buffer (needs the API add-on). The PeekSmith app polls it.
        const peek = P.psToken ? fetch(PS_SAVE + '&token=' + encodeURIComponent(P.psToken) + '&text=' + encodeURIComponent(word), { keepalive: true, cache: 'no-store' })
            .then(r => r.ok).catch(() => false) : Promise.resolve(null);
        return Promise.all([ntfy, peek]);
    },
};
const linkBoxes = () => [
    ['Texte brut', NTFY + '/' + topic() + '/raw?poll=1&since=latest', 'Uniquement le dernier mot, rien d’autre. À utiliser pour PeekSmith et la plupart des apps et appareils.'],
    ['JSON', NTFY + '/' + topic() + '/json?poll=1&since=latest', 'Le dernier mot et l’heure d’envoi.'],
    ['Flux en direct', NTFY + '/' + topic() + '/sse', 'Reste ouvert et reçoit chaque mot à l’instant où il est envoyé.'],
    ['Page de réception', receiverURL(), 'Une page plein écran qui affiche chaque mot dès son arrivée.'],
    ['Sujet ntfy', topic(), 'Abonnez-vous à ce sujet dans l’app ntfy pour recevoir le mot en notification.'],
];
async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) {}
    try { const a = document.createElement('textarea'); a.value = t; a.setAttribute('readonly', ''); a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); return ok; } catch (e) { return false; }
}
function renderLive() {
    if (document.activeElement !== $('set-code')) $('set-code').value = P.code;
    if (document.activeElement !== $('set-pstoken')) $('set-pstoken').value = P.psToken || '';
    $('set-api').innerHTML = linkBoxes().map(([k, v, n], i) => `<div class="copy-box" data-copy="${i}"><div class="cb-top">${k}<em>Copier</em></div><div class="cb-val">${esc(v)}</div><div class="cb-note">${esc(n)}</div></div>`).join('');
}
$('set-api').addEventListener('click', async e => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    const [k, v] = linkBoxes()[+b.dataset.copy];
    if (await copyText(v)) { b.classList.add('done'); b.querySelector('em').textContent = 'Copié'; setTimeout(() => { b.classList.remove('done'); b.querySelector('em').textContent = 'Copier'; }, 1500); toast('Lien « ' + k + ' » copié'); }
    else toast('Maintenez le texte appuyé pour le copier');
});
const cleanCode = v => v.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '').slice(0, 40);
function saveCode() {
    const v = cleanCode($('set-code').value);
    if (v.length < 4) { toast('Utilisez au moins 4 lettres ou chiffres'); $('set-code').value = P.code; return; }
    $('set-code').blur(); $('set-code').value = v;
    if (v === P.code) { toast('Code du lien enregistré'); return; }
    P.code = v; save(); Live.last = ''; renderLive();
    toast('Code du lien enregistré : ' + v);
}
$('set-savecode').addEventListener('click', saveCode);
$('set-code').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveCode(); } });
$('set-share').addEventListener('click', async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Récepteur CORE', url: receiverURL() }); } catch (e) {} }
    else if (await copyText(receiverURL())) toast('Lien du récepteur copié'); else toast(receiverURL());
});
// The test word changes each time, because PeekSmith ignores a repeat of the same text.
let testN = 0;
$('set-testsend').addEventListener('click', async () => {
    const w = wordCase('test') + ' ' + (++testN);
    const [ok] = await Live.send(w, true);
    // Read PeekSmith's buffer back: a wrong token stores nothing.
    let ps = null;
    if (P.psToken) { await sleep(600); try { ps = (await (await fetch(PS_SAVE.replace('save', 'get') + '&token=' + encodeURIComponent(P.psToken), { cache: 'no-store' })).text()).includes(w); } catch (e) { ps = false; } }
    if (!ok && !ps) toast('Envoi impossible. Vérifiez votre connexion.');
    else if (ps === false) toast('Envoyé « ' + w + ' », mais PeekSmith ne l’a pas reçu. Vérifiez le jeton.');
    else toast('Envoyé « ' + w + ' »' + (ps ? ' et reçu par PeekSmith' : ''));
});
function saveToken() {
    const v = $('set-pstoken').value.trim();
    $('set-pstoken').blur();
    if (v && !/^[\w.-]{6,80}$/.test(v)) { toast('Cela ne ressemble pas à un jeton'); return; }
    P.psToken = v; save();
    toast(v ? 'Jeton PeekSmith enregistré' : 'PeekSmith retiré');
}
$('set-savetoken').addEventListener('click', saveToken);
$('set-pstoken').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveToken(); } });

// Settings sections fold away. They all start closed each time the app opens.
document.querySelectorAll('.sec-h').forEach(h => h.addEventListener('click', () => h.parentNode.classList.toggle('open')));

// Paste the YouTube link between the quotes.
const TUTORIAL_URL = 'https://youtu.be/6qUbbef-HmQ';
$('tutorial-btn').addEventListener('click', e => { if (!TUTORIAL_URL) { e.preventDefault(); toast('Tutoriel bientôt disponible'); } });
if (TUTORIAL_URL) $('tutorial-btn').href = TUTORIAL_URL;
function renderNewsStatus() {
    const el = $('news-status'); if (!el) return;
    if (News.loading) { el.textContent = 'Chargement…'; return; }
    el.textContent = News.items.length ? `${News.items.length} articles, mis à jour ${ago(News.loadedAt)}` : 'Pas encore chargé';
}
function renderSettings() {
    document.querySelectorAll('[data-seg]').forEach(g => g.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', String(P[g.dataset.seg]) === b.dataset.v)));
    document.querySelectorAll('[data-set]').forEach(i => i.checked = !!P[i.dataset.set]);
    $('src-chips').innerHTML = REG().pubs.map(k => `<label data-hap role="button" class="chip${srcOn(k) ? ' active' : ''}" data-src="${k}">${esc(PUBS[k].name)}</label>`).join('');
    const n = +P.minLen;
    $('minlen-note').textContent = n >= 5 ? `Les mots de moins de ${n} lettres sont ignorés : orientez le spectateur vers un mot plus long.` : '';
    renderNewsStatus();
    renderLive();
    renderKeyRows();
    if (document.activeElement !== $('set-force')) $('set-force').value = P.force;
    const c = P.lastCapture;
    $('cap-box').innerHTML = c && c.words && c.words.length
        ? `<b>${c.words.length} mots</b> tirés de « ${esc(c.title)} », ${esc(ago(c.t))}<br>${c.words.map(w => `<span>${esc(w)}</span>`).join('')}`
        : 'Rien pour l’instant. Ouvrez un article en mode spectacle, arrêtez-vous sur un passage, puis revenez en arrière.';
}
document.querySelectorAll('[data-seg]').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('.seg-btn'); if (!b) return;
    const v = b.dataset.v; P[g.dataset.seg] = /^\d+$/.test(v) ? +v : v; save(); renderSettings();
    if (g.dataset.seg === 'appearance') applyLook();
    if (g.dataset.seg === 'phone') { applyLook(); $('feed').dataset.built = ''; }
}));
document.querySelectorAll('[data-set]').forEach(i => i.addEventListener('change', () => { P[i.dataset.set] = i.checked; save(); if (i.dataset.set === 'live' && i.checked) { Live.last = ''; toast('Lien en direct activé'); } }));
$('src-chips').addEventListener('click', e => {
    const c = e.target.closest('[data-src]'); if (!c) return;
    const k = c.dataset.src;
    if (srcOn(k) && REG().pubs.filter(srcOn).length === 1) { toast('Gardez au moins une source'); return; }
    P.sources[k] = !srcOn(k); save(); renderSettings();
    $('feed').dataset.built = ''; News.loadedAt = 0;
});
$('set-refresh').addEventListener('click', () => {
    $('feed').dataset.built = '';
    const p = News.refresh(true); renderNewsStatus();
    p.then(() => toast('Actualités mises à jour')).catch(() => toast('Impossible de joindre les sources. Affichage de la dernière version.'));
});

/* ============================================================
   Start up
   ============================================================ */
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isApple = () => isIOS() || /Mac/.test(navigator.platform);

$('menu-logo').innerHTML = CoreLogo.svg('ml', { sweep: true });
document.querySelectorAll('[data-logo]').forEach((el, k) => el.innerHTML = CoreLogo.svg('gl' + k));
$('ap-glyph').textContent = isApple() ? '' : '';
$('mast-date').textContent = new Date().toLocaleDateString(LOCALE(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
News.restore(); Reader.restore();
Menu.build();
if (News.items.length) Menu.setHeadlines(News.items.map(i => i.title));
applyLook();
spinner($('feed-spin'));
News.refresh().catch(() => {});

$('go-perform').addEventListener('click', () => { show('feed'); welcome(); });
$('menu-foot').addEventListener('click', () => { aboutFrom = 'menu'; show('about'); });

if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
    // When an update's new service worker takes over, reload once so the page and its code match.
    if (navigator.serviceWorker.controller) {
        let reloaded = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded || Reveal.active || current === 'feed') return; reloaded = true; location.reload(); });
    }
}
function welcome() {
    if (P.welcomed) return;
    $('welcome').classList.add('show');
    $('welcome-ok').onclick = () => { P.welcomed = true; save(); $('welcome').classList.remove('show'); };
}
/* Update notice. Shown once, the first time the app opens after an update,
   with a close button after 2 seconds. Change APP_VERSION and UPDATE_NOTE with each release. */
const APP_VERSION = '1.1';
const UPDATE_NOTE = 'Petite mise à jour : correction d’un bug qui empêchait la révélation de démarrer si le spectateur lisait le tout premier article de la une. Rappel : cette app est gratuite et quelques défauts peuvent encore subsister pendant son développement.';
function updateNote() {
    if (P.seenNote === APP_VERSION) return;
    // Someone installing fresh gets the welcome card instead.
    if (lsWasEmpty) { P.seenNote = APP_VERSION; save(); return; }
    $('update-text').textContent = UPDATE_NOTE;
    $('update-note').classList.add('show');
    const x = $('update-x'); x.classList.remove('ready');
    setTimeout(() => x.classList.add('ready'), 2000);
    x.onclick = () => { if (!x.classList.contains('ready')) return; P.seenNote = APP_VERSION; save(); $('update-note').classList.remove('show'); };
}
/* Démarrage direct en mode spectacle (plus de porte « Ajouter à l’écran d’accueil » : l’app s’utilise dans Aura Browser).
   Les réglages s’ouvrent en gardant le doigt 2 s sur le nom de l’app, ou par un glissement à trois doigts vers le bas. */
$('go-perform').click();
setTimeout(updateNote, 400);
