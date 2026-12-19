import type { Field, FieldValue, Resource, Values } from '@fitness/shared';
import { ApiError } from './errors.ts';

const MAX_TEXT = 20_000;
/** Notion's limit for one piece of text; longer text is sent as several pieces. */
const TEXT_PIECE = 2000;
const MAX_LINKS = 100;

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
export const sameId = (a: string, b: string) =>
  a.replaceAll('-', '').toLowerCase() === b.replaceAll('-', '').toLowerCase();

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

/** Returns what is wrong with a value, or null if it is fine. */
function problem(field: Field, value: unknown): string | null {
  switch (field.kind) {
    case 'formula':
    case 'files':
      return 'This cannot be set directly.';
    case 'checkbox':
      return typeof value === 'boolean' ? null : 'Must be true or false.';
    case 'relation':
      if (!Array.isArray(value) || value.length > MAX_LINKS || !value.every(isId)) {
        return 'Must be a list of record ids.';
      }
      return field.required && value.length === 0 ? 'Required.' : null;
    case 'multiSelect':
      return Array.isArray(value) && value.every((v) => field.options?.includes(v))
        ? null
        : 'Contains an unknown option.';
  }
  if (value === null) return field.required ? 'Required.' : null;
  switch (field.kind) {
    case 'number': {
      const { min = -Infinity, max = Infinity } = field;
      return typeof value === 'number' && value >= min && value <= max
        ? null
        : `Must be a number from ${min} to ${max}.`;
    }
    case 'select':
      return field.options?.includes(value as string) ? null : 'Unknown option.';
    case 'date':
      return isDate(value) ? null : 'Must be a date, YYYY-MM-DD.';
    case 'datetime': {
      const match = typeof value === 'string' ? DATE_TIME.exec(value) : null;
      return match && isDate(match[1]) ? null : 'Must be a date and time with a time zone.';
    }
    case 'url':
      return typeof value === 'string' && value.length <= 2000 && /^https:\/\/\S+$/.test(value)
        ? null
        : 'Must be an https link.';
    default:
      if (typeof value !== 'string' || value.length > MAX_TEXT) return 'Must be text, not too long.';
      return field.required && value.trim() === '' ? 'Required.' : null;
  }
}

/** Checks a request body against the schema. `existing` is true when changing a row. */
export function parseValues(resource: Resource, body: unknown, existing: boolean): Values {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ApiError(400, 'bad_request', 'Send a JSON object.');
  }
  const errors: Record<string, string> = {};
  const values: Values = {};
  for (const [key, value] of Object.entries(body)) {
    const field = Object.hasOwn(resource.fields, key) ? resource.fields[key] : undefined;
    const issue = !field
      ? 'Unknown field.'
      : existing && key === resource.unique
        ? 'Cannot be changed.'
        : problem(field, value);
    if (issue) errors[key] = issue;
    else values[key] = value as FieldValue;
  }
  if (!existing) {
    for (const [key, field] of Object.entries(resource.fields)) {
      if (field.required && !(key in values) && !(key in errors)) errors[key] = 'Required.';
    }
  }
  if (Object.keys(errors).length > 0) {
    throw new ApiError(422, 'invalid_input', 'Some values are not valid.', { fields: errors });
  }
  if (Object.keys(values).length === 0) throw new ApiError(400, 'bad_request', 'Nothing to save.');
  return values;
}

function richText(value: string) {
  const pieces: string[] = [];
  let piece = '';
  // Iterating by character keeps emoji whole.
  for (const char of value) {
    if (piece.length + char.length > TEXT_PIECE) {
      pieces.push(piece);
      piece = '';
    }
    piece += char;
  }
  if (piece) pieces.push(piece);
  return pieces.map((content) => ({ text: { content } }));
}

function toProperty(field: Field, value: FieldValue): unknown {
  switch (field.kind) {
    case 'title':
      return { title: richText((value as string | null) ?? '') };
    case 'text':
      return { rich_text: richText((value as string | null) ?? '') };
    case 'number':
      return { number: value };
    case 'select':
      return { select: value === null ? null : { name: value } };
    case 'multiSelect':
      return { multi_select: (value as string[]).map((name) => ({ name })) };
    case 'checkbox':
      return { checkbox: value };
    case 'date':
    case 'datetime':
      return { date: value === null ? null : { start: value } };
    case 'relation':
      return { relation: (value as string[]).map((id) => ({ id })) };
    case 'url':
      return { url: value };
    case 'formula':
    case 'files':
      throw new Error(`${field.name} is read-only`);
  }
}

export function toProperties(resource: Resource, values: Values): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = resource.fields[key];
    if (field) properties[field.name] = toProperty(field, value);
  }
  return properties;
}

export interface NotionPage {
  id: string;
  in_trash?: boolean;
  parent: { data_source_id?: string };
  // Property shapes depend on their type, which `fromPage` checks through the schema.
  properties: Record<string, any>;
}

const plain = (parts: { plain_text: string }[] | undefined) =>
  parts?.length ? parts.map((p) => p.plain_text).join('') : null;

function fromProperty(field: Field, property: any): FieldValue {
  switch (field.kind) {
    case 'title':
      return plain(property?.title);
    case 'text':
      return plain(property?.rich_text);
    case 'number':
      return property?.number ?? null;
    case 'formula':
      return property?.formula?.number ?? null;
    case 'select':
      return property?.select?.name ?? null;
    case 'multiSelect':
      return (property?.multi_select ?? []).map((o: { name: string }) => o.name);
    case 'checkbox':
      return property?.checkbox ?? false;
    case 'date':
      return property?.date?.start?.slice(0, 10) ?? null;
    case 'datetime':
      return property?.date?.start ?? null;
    case 'relation':
      return (property?.relation ?? []).map((r: { id: string }) => r.id);
    case 'url':
      return property?.url ?? null;
    case 'files':
      return (property?.files ?? []).map((f: { name: string }) => f.name);
  }
}

export function fromPage(resource: Resource, page: NotionPage): Values & { id: string } {
  const row: Values & { id: string } = { id: page.id };
  for (const [key, field] of Object.entries(resource.fields)) {
    row[key] = fromProperty(field, page.properties[field.name]);
  }
  return row;
}

/** Property type names as Notion's API reports them. */
export const notionType = (field: Field): string =>
  ({ text: 'rich_text', multiSelect: 'multi_select', datetime: 'date' })[field.kind as string] ?? field.kind;

/** A filter that matches one exact value. Returns null for kinds that cannot be filtered. */
export function equalsFilter(field: Field, raw: string): object | null {
  const property = field.name;
  const invalid = () => new ApiError(400, 'bad_request', 'A filter value is not valid.');
  switch (field.kind) {
    case 'title':
      return { property, title: { equals: raw } };
    case 'text':
      return { property, rich_text: { equals: raw } };
    case 'select':
      if (!field.options?.includes(raw)) throw invalid();
      return { property, select: { equals: raw } };
    case 'checkbox':
      if (raw !== 'true' && raw !== 'false') throw invalid();
      return { property, checkbox: { equals: raw === 'true' } };
    case 'relation':
      if (!isId(raw)) throw invalid();
      return { property, relation: { contains: raw } };
    case 'date':
      if (!isDate(raw)) throw invalid();
      return { property, date: { equals: raw } };
    default:
      return null;
  }
}
