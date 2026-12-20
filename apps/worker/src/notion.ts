import {
  resourceOf,
  resources,
  type Page,
  type ResourceKey,
  type SetupCheck,
  type Values,
} from '@fitness/shared';
import { equalsFilter, fromPage, notionType, sameId, toProperties, type NotionPage } from './convert.ts';
import { ApiError } from './errors.ts';

const NOTION_VERSION = '2025-09-03';
const ATTEMPTS = 3;
const TIMEOUT_MS = 15_000;
const MAX_WAIT_S = 10;
const PAGE = 100;
const MAX_PAGES = 5;

export type Record_ = Values & { id: string };

export interface ListOptions {
  from?: string;
  to?: string;
  search?: string;
  where?: Record<string, string>;
  cursor?: string;
  limit?: number;
  /** Oldest first, for records with a date. */
  oldest?: boolean;
  /** Only rows whose date was cleared by hand. */
  undated?: boolean;
}

interface NotionFile {
  name: string;
  /** A temporary link to a file that Notion stores. */
  file?: { url: string };
}

interface Config {
  token: string;
  baseUrl: string;
  dataSources: Record<ResourceKey, string>;
}

const unavailable = (retryAfter?: number) =>
  new ApiError(503, 'notion_unavailable', 'Notion is not available right now. Try again shortly.', {
    retryAfter,
  });
const notFound = () => new ApiError(404, 'not_found', 'That record does not exist.');

export class Notion {
  constructor(
    private readonly config: Config,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
    private readonly sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  ) {}

  private async call<T>(method: string, path: string, body?: object, repeatable = true): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetcher(`${this.config.baseUrl}/v1/${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${this.config.token}`,
            'Notion-Version': NOTION_VERSION,
            'Content-Type': 'application/json',
          },
          body: body && JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        console.warn(
          JSON.stringify({ event: 'notion_unreachable', method, reason: (error as Error).name, attempt }),
        );
        // A create that timed out may still have worked, so only harmless calls are repeated.
        if (!repeatable || attempt >= ATTEMPTS) throw unavailable();
        await this.sleep(500 * attempt);
        continue;
      }
      if (res.ok) return (await res.json()) as T;

      const { code } = (await res.json().catch(() => ({}))) as { code?: string };
      // Only the code is logged: Notion's messages can repeat the values that were sent.
      console.warn(JSON.stringify({ event: 'notion_error', method, status: res.status, code, attempt }));

      const refused = res.status === 429 || res.status === 529;
      if (refused || (res.status >= 500 && repeatable)) {
        const wait = Number(res.headers.get('Retry-After')) || attempt;
        if (attempt >= ATTEMPTS || wait > MAX_WAIT_S) throw unavailable(wait);
        await this.sleep(wait * 1000);
        continue;
      }
      if (res.status === 404) throw notFound();
      throw unavailable();
    }
  }

  private async page(key: ResourceKey, id: string): Promise<NotionPage> {
    const page = await this.call<NotionPage>('GET', `pages/${id}`);
    // Without this check, a food's id could be used to change a workout.
    if (page.in_trash || !sameId(page.parent.data_source_id ?? '', this.config.dataSources[key])) {
      throw notFound();
    }
    return page;
  }

  async get(key: ResourceKey, id: string): Promise<Record_> {
    return fromPage(resourceOf(key), await this.page(key, id));
  }

  async list(key: ResourceKey, options: ListOptions = {}): Promise<Page<Record_>> {
    const resource = resourceOf(key);
    const { from, to, search, where = {}, cursor, limit = 50, oldest, undated } = options;
    const dateName = resource.dateField && resource.fields[resource.dateField]?.name;
    const filters: object[] = [];
    if ((from || to || undated) && !dateName) {
      throw new ApiError(400, 'bad_request', 'These records cannot be filtered by date.');
    }
    if (from) filters.push({ property: dateName, date: { on_or_after: from } });
    if (to) filters.push({ property: dateName, date: { on_or_before: to } });
    if (undated) filters.push({ property: dateName, date: { is_empty: true } });
    if (search) {
      const byName = { property: 'Name', title: { contains: search } };
      const arabic = resource.fields.arabicName;
      filters.push(
        arabic ? { or: [byName, { property: arabic.name, rich_text: { contains: search } }] } : byName,
      );
    }
    for (const [name, value] of Object.entries(where)) {
      const field = Object.hasOwn(resource.fields, name) ? resource.fields[name] : undefined;
      const filter = field && equalsFilter(field, value);
      if (!filter) throw new ApiError(400, 'bad_request', 'These records cannot be filtered that way.');
      filters.push(filter);
    }
    const result = await this.call<{ results: NotionPage[]; has_more: boolean; next_cursor: string | null }>(
      'POST',
      `data_sources/${this.config.dataSources[key]}/query`,
      {
        page_size: limit,
        ...(cursor && { start_cursor: cursor }),
        ...(filters.length > 0 && { filter: { and: filters } }),
        sorts: [
          dateName
            ? { property: dateName, direction: oldest ? 'ascending' : 'descending' }
            : { property: 'Name', direction: 'ascending' },
        ],
      },
    );
    return {
      items: result.results.map((page) => fromPage(resource, page)),
      nextCursor: result.has_more ? result.next_cursor : null,
    };
  }

  /** Every matching row, up to 100 a page. */
  async listAll(key: ResourceKey, options: ListOptions = {}, maxPages = MAX_PAGES): Promise<Record_[]> {
    const items: Record_[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < maxPages; page++) {
      const result = await this.list(key, { ...options, cursor, limit: PAGE });
      items.push(...result.items);
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    return items;
  }

  async create(key: ResourceKey, values: Values): Promise<Record_> {
    const resource = resourceOf(key);
    const page = await this.call<NotionPage>(
      'POST',
      'pages',
      {
        parent: { type: 'data_source_id', data_source_id: this.config.dataSources[key] },
        properties: toProperties(resource, values),
      },
      false,
    );
    return fromPage(resource, page);
  }

  async update(key: ResourceKey, id: string, values: Values): Promise<Record_> {
    await this.page(key, id);
    const resource = resourceOf(key);
    const properties = toProperties(resource, values);
    return fromPage(resource, await this.call<NotionPage>('PATCH', `pages/${id}`, { properties }));
  }

  /** Moves a row to Notion's Trash, where it can be restored. */
  async trash(key: ResourceKey, id: string): Promise<void> {
    await this.page(key, id);
    await this.call('PATCH', `pages/${id}`, { in_trash: true });
  }

  private async files(key: ResourceKey, id: string, field: string) {
    const property = resourceOf(key).fields[field]!.name;
    const page = await this.page(key, id);
    return { property, files: (page.properties[property]?.files ?? []) as NotionFile[] };
  }

  private async setFiles(key: ResourceKey, id: string, property: string, files: object[]): Promise<Record_> {
    const page = await this.call<NotionPage>('PATCH', `pages/${id}`, {
      properties: { [property]: { files } },
    });
    return fromPage(resourceOf(key), page);
  }

  /** Uploads a file to Notion and adds it to a row, keeping the files already there. */
  async addFile(
    key: ResourceKey,
    id: string,
    field: string,
    name: string,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<Record_> {
    const upload = await this.call<{ id: string }>('POST', 'file_uploads', {
      filename: name,
      content_type: 'image/jpeg',
    });
    const form = new FormData();
    form.append('file', new File([bytes], name, { type: 'image/jpeg' }));
    let sent: Response;
    try {
      sent = await this.fetcher(`${this.config.baseUrl}/v1/file_uploads/${upload.id}/send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.config.token}`, 'Notion-Version': NOTION_VERSION },
        body: form,
        signal: AbortSignal.timeout(2 * TIMEOUT_MS),
      });
    } catch {
      throw unavailable();
    }
    if (!sent.ok) {
      console.warn(JSON.stringify({ event: 'notion_upload_error', status: sent.status }));
      throw unavailable();
    }
    const { property, files } = await this.files(key, id, field);
    const added = { name, type: 'file_upload', file_upload: { id: upload.id } };
    return this.setFiles(key, id, property, [...files, added]);
  }

  async readFile(key: ResourceKey, id: string, field: string, name: string): Promise<Response> {
    const { files } = await this.files(key, id, field);
    const url = files.find((file) => file.name === name)?.file?.url;
    if (!url) throw notFound();
    const res = await this.fetcher(url, { signal: AbortSignal.timeout(2 * TIMEOUT_MS) }).catch(() => null);
    if (!res?.ok) throw unavailable();
    return res;
  }

  async removeFile(key: ResourceKey, id: string, field: string, name: string): Promise<Record_> {
    const { property, files } = await this.files(key, id, field);
    if (!files.some((file) => file.name === name)) throw notFound();
    return this.setFiles(key, id, property, files.filter((file) => file.name !== name));
  }

  /** Compares the real databases with the schema, to catch renamed or missing properties. */
  async checkSetup(): Promise<SetupCheck> {
    const problems: string[] = [];
    for (const key of Object.keys(resources) as ResourceKey[]) {
      const resource = resourceOf(key);
      let properties: Record<string, { type: string }>;
      try {
        ({ properties } = await this.call<{ properties: typeof properties }>(
          'GET',
          `data_sources/${this.config.dataSources[key]}`,
        ));
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'not_found') throw error;
        problems.push(`${resource.title}: database not found or not shared with the connection.`);
        continue;
      }
      for (const field of Object.values(resource.fields)) {
        const type = properties[field.name]?.type;
        if (!type) problems.push(`${resource.title}: "${field.name}" is missing.`);
        else if (type !== notionType(field)) {
          problems.push(`${resource.title}: "${field.name}" has the wrong type.`);
        }
      }
    }
    return { ready: problems.length === 0, problems };
  }
}
