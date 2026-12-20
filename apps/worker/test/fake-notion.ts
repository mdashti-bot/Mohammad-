/**
 * A small stand-in for the parts of Notion's API the Worker uses. It rejects unknown properties and
 * wrong types, as Notion does. Run directly to serve it on port 8790 for local development:
 *   node apps/worker/test/fake-notion.ts
 */
import { randomUUID } from 'node:crypto';
import { resourceOf, resources, type ResourceKey } from '@fitness/shared';
import { notionType, sameId, type NotionPage } from '../src/convert.ts';

export const TOKEN = 'fake-notion-token';

const keys = Object.keys(resources) as ResourceKey[];
export const dataSources = Object.fromEntries(
  keys.map((key, i) => [key, `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`]),
) as Record<ResourceKey, string>;

const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const fail = (status: number, code: string) => reply(status, { object: 'error', status, code });

export class FakeNotion {
  readonly pages: NotionPage[] = [];
  /** Responses to give before behaving normally again. */
  readonly nextFailures: Response[] = [];
  private readonly uploads = new Map<string, { name: string; bytes: ArrayBuffer }>();
  readonly schemas = Object.fromEntries(
    keys.map((key) => [
      dataSources[key],
      Object.fromEntries(
        Object.values(resourceOf(key).fields).map((f) => [f.name, { type: notionType(f) }]),
      ),
    ]),
  ) as Record<string, Record<string, { type: string }>>;
  calls = 0;
  /** When true, new rows are missing from queries, as can happen briefly in Notion. */
  indexLag = false;

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    this.calls++;
    const request = new Request(input, init);
    const failure = this.nextFailures.shift();
    if (failure) return failure;
    const [, root, fileId = ''] = new URL(request.url).pathname.split('/');
    // Like Notion's temporary links, file addresses need no key.
    if (root === 'files') return new Response(this.uploads.get(fileId)?.bytes ?? null);
    if (request.headers.get('Authorization') !== `Bearer ${TOKEN}`) return fail(401, 'unauthorized');
    if (!request.headers.get('Notion-Version')) return fail(400, 'missing_version');

    const [, , area, id = '', action] = new URL(request.url).pathname.split('/');
    if (area === 'file_uploads' && action === 'send') {
      const file = (await request.formData()).get('file') as unknown as File;
      this.uploads.set(id, { name: file.name, bytes: await file.arrayBuffer() });
      return reply(200, { id, status: 'uploaded' });
    }
    const body: any = request.body ? await request.json() : undefined;
    if (area === 'file_uploads') return reply(200, { id: randomUUID(), status: 'pending' });

    if (area === 'data_sources') {
      const schema = this.schemas[id];
      if (!schema) return fail(404, 'object_not_found');
      return action === 'query' ? this.query(id, schema, body) : reply(200, { id, properties: schema });
    }
    if (area === 'pages' && request.method === 'POST') {
      const source = body.parent.data_source_id;
      const invalid = this.store(source, body.properties, {});
      if (typeof invalid === 'string') return fail(400, invalid);
      const page = { id: randomUUID(), in_trash: false, parent: body.parent, properties: invalid };
      this.pages.push(page);
      return reply(200, page);
    }
    const page = this.pages.find((p) => sameId(p.id, id));
    if (area !== 'pages' || !page) return fail(404, 'object_not_found');
    if (request.method === 'PATCH') {
      if (body.in_trash) page.in_trash = true;
      const stored = this.store(page.parent.data_source_id!, body.properties ?? {}, page.properties);
      if (typeof stored === 'string') return fail(400, stored);
      page.properties = stored;
    }
    return reply(200, page);
  };

  /** Returns the merged properties, or an error code. */
  private store(source: string, incoming: Record<string, any>, current: Record<string, any>) {
    const schema = this.schemas[source];
    if (!schema) return 'object_not_found';
    const merged = { ...current };
    for (const [name, value] of Object.entries(incoming)) {
      const type = schema[name]?.type;
      if (!type || type === 'formula' || !(type in value)) return 'validation_error';
      const parts = value[type];
      if (type === 'title' || type === 'rich_text') {
        if (parts.some((p: any) => p.text.content.length > 2000)) return 'validation_error';
        merged[name] = { type, [type]: parts.map((p: any) => ({ plain_text: p.text.content })) };
      } else if (type === 'files') {
        const files = parts.map((f: any) => {
          if (f.type !== 'file_upload') return f;
          if (!this.uploads.has(f.file_upload.id)) throw new Error('File was not uploaded');
          const url = `http://127.0.0.1:8790/files/${f.file_upload.id}`;
          return { name: f.name, type: 'file', file: { url, expiry_time: '' } };
        });
        merged[name] = { type, files };
      } else merged[name] = { type, ...value };
    }
    return merged;
  }

  private query(source: string, schema: Record<string, { type: string }>, body: any): Response {
    const filters: any[] = body.filter?.and ?? [];
    const sort = body.sorts[0];
    const leaves = filters.flatMap((f) => f.or ?? [f]);
    if ([...leaves, sort].some((f) => !schema[f.property])) return fail(400, 'validation_error');
    const read = (page: NotionPage, name: string): any => {
      const p = page.properties[name];
      const value = p?.[p.type];
      if (p?.type === 'title' || p?.type === 'rich_text') {
        return value.map((t: any) => t.plain_text).join('');
      }
      return p?.type === 'date' ? value?.start : p?.type === 'select' ? value?.name : value;
    };
    const matches = (page: NotionPage, filter: any): boolean => {
      if (filter.or) return filter.or.some((f: any) => matches(page, f));
      const { type } = schema[filter.property]!;
      const condition = filter[type];
      const value = read(page, filter.property);
      const [[operator, wanted]] = Object.entries(condition) as [[string, any]];
      switch (operator) {
        case 'equals':
          return type === 'checkbox' ? (value ?? false) === wanted : value === wanted;
        case 'contains':
          return type === 'relation'
            ? (value ?? []).some((r: any) => sameId(r.id, wanted))
            : (value ?? '').toLowerCase().includes(wanted.toLowerCase());
        case 'on_or_after':
          return value >= wanted;
        case 'on_or_before':
          return value <= wanted;
        case 'is_empty':
          return !value;
        default:
          throw new Error(`Unsupported filter ${operator}`);
      }
    };
    const direction = sort.direction === 'descending' ? -1 : 1;
    const found = this.indexLag
      ? []
      : this.pages
          .filter((p) => !p.in_trash && p.parent.data_source_id === source)
          .filter((p) => filters.every((f) => matches(p, f)))
          .sort((a, b) =>
            String(read(a, sort.property)) < String(read(b, sort.property)) ? -direction : direction,
          );
    const start = Number(body.start_cursor ?? 0);
    const end = start + body.page_size;
    const more = end < found.length;
    return reply(200, {
      results: found.slice(start, end),
      has_more: more,
      next_cursor: more ? String(end) : null,
    });
  }
}

/** Answers Open Food Facts lookups with two products shaped like the real ones. */
export function fakeOpenFoodFacts(request: Request): Response {
  const code = new URL(request.url).pathname.split('/').at(-1) ?? '';
  const products: Record<string, object> = {
    '3017620422003': {
      product_name: 'Nutella',
      product_name_en: 'Nutella',
      product_name_ar: 'نوتيلا',
      brands: 'Ferrero, Nutella',
      serving_quantity_unit: 'g',
      nutriments: { 'energy-kcal_100g': 539, proteins_100g: 6.3, carbohydrates_100g: 57.5, fat_100g: 30.9 },
    },
    '5449000000996': {
      product_name: 'Coca-Cola Original',
      brands: 'Coca-Cola',
      serving_quantity: 330,
      serving_quantity_unit: 'ml',
      nutriments: { 'energy-kcal_100g': 44, proteins_100g: 0, carbohydrates_100g: 10.9, fat_100g: 0 },
    },
  };
  const product = products[code];
  return product ? reply(200, { status: 1, product }) : reply(404, { status: 0 });
}

/** Answers USDA searches with a few records shaped like the real ones. */
export function fakeUsda(request: Request): Response {
  if (request.headers.get('X-Api-Key') !== 'fake-usda-key') return fail(403, 'API_KEY_INVALID');
  const food = (fdcId: number, description: string, values: Record<number, number>, extra = {}) => ({
    fdcId,
    description,
    foodNutrients: Object.entries(values).map(([id, value]) => ({ nutrientId: Number(id), value })),
    ...extra,
  });
  return reply(200, {
    foods: [
      food(171287, 'Egg, whole, raw, fresh', { 1062: 599, 1008: 143, 1003: 12.6, 1004: 9.51, 1005: 0.72 }),
      food(748608, 'Oil, olive, extra virgin', {}),
      food(
        2626585,
        'MILK DRINK',
        { 1008: 53, 1003: 0, 1004: 0, 1005: 13.3 },
        { brandName: 'PALDO', gtinUpc: '648436330652', servingSize: 180, servingSizeUnit: 'MLT' },
      ),
      food(999, 'Lab record', { 2047: 61, 1003: 3 }),
    ],
  });
}

if (import.meta.main) {
  const { createServer } = await import('node:http');
  const { sampleWhoop } = await import('./fake-whoop.ts');
  const fake = new FakeNotion();
  const whoop = sampleWhoop();
  createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const request = new Request(`http://localhost${req.url}`, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
    });
    const response = req.url?.startsWith('/fdc/')
      ? fakeUsda(request)
      : req.url?.startsWith('/api/v2/product/')
      ? fakeOpenFoodFacts(request)
      : /^\/(oauth|developer)\//.test(req.url ?? '')
        ? await whoop.fetch(request)
        : await fake.fetch(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }).listen(8790, '127.0.0.1', () => console.log('Stand-in Notion on http://127.0.0.1:8790'));
}
