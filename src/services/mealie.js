// Mealie: what's on the meal plan this week, the newest recipes, and how many you have.
// Uses an API token (Mealie → your profile → API Tokens). Photos come through SignalBox.

import { links, need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());
export const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

function call(path, { conn, raw = false, timeout = 8000 } = {}) {
  const s = conn || need('mealie');
  return request(`${String(s.url).replace(/\/api\/?$/, '')}/api${path}`, { raw, timeout, service: 'Mealie', headers: { Authorization: `Bearer ${s.key || ''}`, ...(raw ? { Accept: 'image/*' } : {}) } });
}

export async function test(conn) {
  let me;
  try {
    me = await call('/users/self', { conn, timeout: 6000 });
  } catch (err) {
    if (/answered 40[13]/.test(err.message)) throw new UpstreamError('Mealie refused that API token', 400);
    if (/answered 404|isn't JSON/.test(err.message)) throw new UpstreamError('That doesn\'t look like Mealie (it\'s usually port 9000)', 400);
    throw err;
  }
  const about = await call('/app/about', { conn, timeout: 6000 }).catch(() => null);
  return { version: String((about && about.version) || '').replace(/^v/, ''), as: (me && (me.fullName || me.username)) || '' };
}

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ORDER = { breakfast: 0, lunch: 1, dinner: 2, side: 3, snack: 4, dessert: 5, drink: 6 };

export const overview = remember(5 * 60000, async () => {
  const today = new Date();
  const end = new Date(today.getTime() + 6 * 86400000);
  const [me, stats, plan, recent] = await Promise.all([
    call('/users/self'),
    call('/households/statistics').catch(() => null),
    call(`/households/mealplans?start_date=${ymd(today)}&end_date=${ymd(end)}&perPage=100&orderBy=date&orderDirection=asc`).catch(() => null),
    call('/recipes?page=1&perPage=10&orderBy=created_at&orderDirection=desc').catch(() => null),
  ]);
  const group = (me && me.groupSlug) || 'home';
  const recipe = (r) => (r && UUID.test(String(r.id || '')) ? { id: String(r.id), name: String(r.name || 'Recipe'), path: r.slug ? `/g/${encodeURIComponent(group)}/r/${encodeURIComponent(r.slug)}` : '', image: r.image ? `/api/img/mealie?id=${r.id}` : null, time: r.totalTime ? String(r.totalTime) : '' } : null);
  const meals = ((plan && plan.items) || []).map((m) => ({
    date: String(m.date || ''), type: String(m.entryType || 'dinner'), title: String((m.recipe && m.recipe.name) || m.title || ''), recipe: recipe(m.recipe),
  })).filter((m) => m.title).sort((a, b) => a.date.localeCompare(b.date) || (ORDER[a.type] ?? 9) - (ORDER[b.type] ?? 9));
  return {
    recipes: stats ? num(stats.totalRecipes) : null,
    today: ymd(today),
    meals,
    recent: ((recent && recent.items) || []).map(recipe).filter(Boolean).slice(0, 8),
    links: links('mealie'),
  };
});

export function image(query) {
  const id = String(query.get('id') || '');
  if (!svc('mealie') || !UUID.test(id)) throw new UpstreamError('Unknown image', 404);
  return call(`/media/recipes/${id}/images/min-original.webp`, { raw: true });
}
