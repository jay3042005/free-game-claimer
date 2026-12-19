// SPDX-License-Identifier: GPL-3.0-or-later
// The store parsers of the Flutter app (lib/stores/epic.dart, lib/stores/steam.dart),
// which port spin311/epic-free-games-claim (utils/epicGames.ts, utils/steamGames.ts),
// GPL-3.0. Read-only: public listings, no sign-in, no claiming.

'use strict';

const EPIC_API = 'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions';
const EPIC_PRODUCT_BASE = 'https://store.epicgames.com/en-US';
const EPIC_FREE_GAMES = 'https://store.epicgames.com/en-US/free-games';
const STEAM_SEARCH =
  'https://store.steampowered.com/search/?sort_by=Price_ASC&maxprice=free&category1=998&specials=1&ndl=1';
const STEAM_STORE = 'https://store.steampowered.com/';

function epicApiUrl(country) {
  const u = new URL(EPIC_API);
  u.searchParams.set('locale', 'en-US');
  if (country) u.searchParams.set('country', country);
  return u.toString();
}

function steamSearchUrl(cc) {
  const u = new URL(STEAM_SEARCH);
  if (cc) u.searchParams.set('cc', cc);
  return u.toString();
}

function normalizeSlug(raw) {
  const trimmed = (typeof raw === 'string' ? raw : '').trim().replace(/^\/+|\/+$/g, '');
  return trimmed ? trimmed.split('/')[0] : '';
}

function resolveEpicSlug(game) {
  const candidates = [
    ...((game.catalogNs && game.catalogNs.mappings) || []).map((m) => m && m.pageSlug),
    ...(game.offerMappings || []).map((m) => m && m.pageSlug),
    game.productSlug,
  ];
  for (const c of candidates) {
    const slug = normalizeSlug(c);
    if (slug) return slug;
  }
  return '';
}

function firstOffer(groups) {
  if (!Array.isArray(groups) || !groups.length || !groups[0]) return null;
  const offers = groups[0].promotionalOffers;
  return Array.isArray(offers) && offers.length && offers[0] && typeof offers[0] === 'object' ? offers[0] : null;
}

function isoOrNull(s) {
  if (typeof s !== 'string' || !s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function formatEpic(game, future) {
  const slug = resolveEpicSlug(game);
  const isBundle = Array.isArray(game.categories) && game.categories.some((c) => c && c.path === 'bundles');
  const groups = game.promotions ? game.promotions[future ? 'upcomingPromotionalOffers' : 'promotionalOffers'] : null;
  const promo = firstOffer(groups) || {};
  const images = Array.isArray(game.keyImages) ? game.keyImages.filter((i) => i && typeof i === 'object') : [];
  const image = (type) => (images.find((i) => i.type === type) || {}).url || '';
  const img = [image('OfferImageWide'), image('Thumbnail'), (images[0] && images[0].url) || ''].find((u) => u) || '';
  const title = typeof game.title === 'string' ? game.title : '';
  const path = slug ? `${isBundle ? 'bundle' : 'p'}/${slug}` : '';
  return {
    key: `epic:${path || title}`,
    store: 'epic',
    title,
    link: path ? `${EPIC_PRODUCT_BASE}/${path}` : EPIC_FREE_GAMES,
    img,
    description: typeof game.description === 'string' ? game.description : '',
    startDate: isoOrNull(promo.startDate),
    endDate: isoOrNull(promo.endDate),
    future,
  };
}

/** Free now (price 0 with a running promotion) and free next (an upcoming 100% promotion). */
function parseEpicPromotions(body) {
  const data = typeof body === 'string' ? JSON.parse(body) : body;
  const elements = data && data.data && data.data.Catalog && data.data.Catalog.searchStore
    ? data.data.Catalog.searchStore.elements
    : undefined;
  if (!Array.isArray(elements)) throw new Error('Epic answered without its game list');
  const games = elements.filter((e) => e && typeof e === 'object');
  const current = games.filter((g) => {
    const price = g.price && g.price.totalPrice ? g.price.totalPrice.discountPrice : undefined;
    const promos = g.promotions ? g.promotions.promotionalOffers : undefined;
    return price === 0 && Array.isArray(promos) && promos.length > 0;
  });
  const currentTitles = new Set(current.map((g) => g.title));
  const future = games.filter((g) => {
    if (currentTitles.has(g.title)) return false;
    const offer = firstOffer(g.promotions ? g.promotions.upcomingPromotionalOffers : null);
    return !!offer && !!offer.discountSetting && offer.discountSetting.discountPercentage === 0;
  });
  return [...current.map((g) => formatEpic(g, false)), ...future.map((g) => formatEpic(g, true))];
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', trade: '™', reg: '®', copy: '©' };

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    const v = ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? decodeEntities(m[2] !== undefined ? m[2] : m[3]) : undefined;
}

function stripTags(s) {
  return decodeEntities(s.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

/**
 * The 100%-off games on Steam's search page: an empty list when nothing is free.
 * Throws when the page has no result list at all (Steam changed it or refused us).
 */
function parseSteamFreeGames(body) {
  if (!/id\s*=\s*["']search_result_container["']/i.test(body)) {
    throw new Error("Steam's search page has no result list");
  }
  const games = [];
  const rowRe = /<a\b([^>]*\bclass\s*=\s*["'][^"']*\bsearch_result_row\b[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rowRe.exec(body))) {
    const open = `<a ${m[1]}>`;
    const inner = m[2];
    const href = (attr(open, 'href') || '').trim();
    const titleMatch = inner.match(/<span\b[^>]*class\s*=\s*["'][^"']*\btitle\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const title = titleMatch ? stripTags(titleMatch[1]) : '';
    if (!href || !title) continue;
    // A free package sold on another app's page with its own price (#350): skip it.
    const priceTag = inner.match(/<[^>]*\sdata-price-final\s*=\s*["'][^"']*["'][^>]*>/i);
    const price = priceTag ? attr(priceTag[0], 'data-price-final') || '' : '';
    if (/^\d+$/.test(price) && parseInt(price, 10) > 0) continue;
    const imgTag = inner.match(/<img\b[^>]*>/i);
    const img = imgTag
      ? ['src', 'data-src', 'data-lazy'].map((a) => (attr(imgTag[0], a) || '').trim()).find((s) => s) || ''
      : '';
    let link;
    try {
      const u = new URL(href, STEAM_STORE);
      u.search = '';
      u.hash = '';
      link = u.toString();
    } catch {
      continue;
    }
    const app = link.match(/\/(app|sub|bundle)\/(\d+)/);
    games.push({
      key: `steam:${app ? `${app[1]}/${app[2]}` : link}`,
      store: 'steam',
      title,
      link,
      img: img ? new URL(img, STEAM_STORE).toString() : '',
      description: '',
      startDate: null,
      endDate: null,
      future: false,
    });
  }
  return games;
}

const UA = 'free-game-checker/1.0 (+headless; read-only)';

async function getText(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(25000) });
  if (res.status !== 200) throw new Error(`answered HTTP ${res.status}`);
  return res.text();
}

async function fetchEpic(opts = {}) {
  return parseEpicPromotions(await getText(epicApiUrl(opts.epicCountry), { Accept: 'application/json' }));
}

async function fetchSteam(opts = {}) {
  return parseSteamFreeGames(await getText(steamSearchUrl(opts.steamCc), { 'Accept-Language': 'en-US,en;q=0.9' }));
}

module.exports = {
  EPIC_FREE_GAMES,
  epicApiUrl,
  steamSearchUrl,
  resolveEpicSlug,
  parseEpicPromotions,
  parseSteamFreeGames,
  decodeEntities,
  fetchEpic,
  fetchSteam,
};
