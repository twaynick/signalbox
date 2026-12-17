// Paperless-ngx: how many documents, what's waiting in the inbox, and the latest ones added.
// Uses an API token (your Paperless profile → API Auth Token).

import { need, svc } from './catalog.js';
import { cached, num, request, UpstreamError } from '../util.js';

const caches = [];
const remember = (ttl, fn) => { const c = cached(ttl, fn); caches.push(c); return c; };
export const clearCaches = () => caches.forEach((c) => c.clear());

function call(path, { conn, timeout = 8000, raw = false } = {}) {
  const s = conn || need('paperless');
  return request(`${s.url}/api${path}`, { timeout, raw, service: 'Paperless-ngx', headers: { Authorization: `Token ${s.key || ''}`, Accept: raw ? 'image/*' : 'application/json' } });
}

export async function test(conn) {
  const res = await call('/statistics/', { conn, raw: true, timeout: 6000 });
  if (res.status === 401 || res.status === 403) throw new UpstreamError('Paperless-ngx refused that token', 400);
  if (!res.ok) throw new UpstreamError(`Paperless-ngx answered ${res.status}`, 400);
  const d = await res.json().catch(() => null);
  if (!d || d.documents_total == null) throw new UpstreamError('That doesn\'t look like Paperless-ngx', 400);
  return { version: String(res.headers.get('x-version') || '') };
}

const doc = (d, names) => ({ id: num(d.id), title: d.title || '', added: d.added || d.created || null, correspondent: names.get(d.correspondent) || null, thumb: `/api/img/paperless?id=${num(d.id)}` });

export const overview = remember(60000, async () => {
  const st = await call('/statistics/');
  const inboxTags = st.inbox_tags || (st.inbox_tag ? [st.inbox_tag] : []);
  const [latest, inbox, corr] = await Promise.all([
    call('/documents/?ordering=-added&page_size=6&fields=id,title,added,created,correspondent'),
    inboxTags.length ? call(`/documents/?ordering=-added&page_size=5&tags__id__in=${inboxTags.map(num).join(',')}&fields=id,title,added,created,correspondent`).catch(() => null) : null,
    call('/correspondents/?page_size=1000&fields=id,name').catch(() => null),
  ]);
  const names = new Map(((corr && corr.results) || []).map((c) => [c.id, c.name]));
  return {
    total: num(st.documents_total), inbox: num(st.documents_inbox), tags: num(st.tag_count), correspondents: num(st.correspondent_count),
    types: (st.document_file_type_counts || []).map((t) => ({ mime: t.mime_type, count: num(t.mime_type_count) })),
    latest: ((latest && latest.results) || []).map((d) => doc(d, names)),
    inboxList: ((inbox && inbox.results) || []).map((d) => doc(d, names)),
  };
});

export function image(query) {
  const id = query.get('id') || '';
  if (!svc('paperless') || !/^\d{1,10}$/.test(id)) throw new UpstreamError('Unknown image', 404);
  return call(`/documents/${id}/thumb/`, { raw: true });
}
