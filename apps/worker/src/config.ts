import { resources, type ResourceKey } from '@fitness/shared';
import { ApiError } from './errors.ts';

export interface Settings {
  ALLOWED_ORIGINS: string;
  NOTION_TOKEN?: string;
  /** JSON object: resource key to Notion data source id. */
  NOTION_DATA_SOURCES?: string;
  /** Only for local tests against a stand-in. Leave unset in production. */
  NOTION_API_BASE?: string;
  USDA_API_KEY?: string;
  /** Only for local tests against a stand-in. Leave unset in production. */
  USDA_API_BASE?: string;
  /** Only for local tests against a stand-in. Leave unset in production. */
  OFF_API_BASE?: string;
  WHOOP_CLIENT_ID?: string;
  WHOOP_CLIENT_SECRET?: string;
  /** Only for local tests against a stand-in. Leave unset in production. */
  WHOOP_API_BASE?: string;
  /** Where to return after connecting WHOOP. */
  WEBSITE_URL?: string;
  /** Lets Make.com start a sync, fetch reports and make backups. It can read, but not change, records. */
  MAKE_SHARED_SECRET?: string;
  LOGIN_PASSPHRASE?: string;
  SESSION_SIGNING_KEY?: string;
}

export const MIN_PASSPHRASE = 12;
export const MIN_SIGNING_KEY = 32;
export const MIN_AUTOMATION_KEY = 32;

const missing = (what: string) => {
  // The log names the setting; the visitor only learns that setup is unfinished.
  console.error(JSON.stringify({ event: 'not_configured', setting: what }));
  return new ApiError(503, 'not_configured', 'The backend is not set up yet.');
};

export function authSecrets(settings: Settings) {
  const { LOGIN_PASSPHRASE: passphrase = '', SESSION_SIGNING_KEY: signingKey = '' } = settings;
  if (passphrase.length < MIN_PASSPHRASE) throw missing('LOGIN_PASSPHRASE');
  if (signingKey.length < MIN_SIGNING_KEY) throw missing('SESSION_SIGNING_KEY');
  return { passphrase, signingKey };
}

export function notionConfig(settings: Settings) {
  if (!settings.NOTION_TOKEN) throw missing('NOTION_TOKEN');
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(settings.NOTION_DATA_SOURCES ?? '');
  } catch {
    throw missing('NOTION_DATA_SOURCES');
  }
  for (const key of Object.keys(resources)) {
    if (typeof parsed?.[key] !== 'string') throw missing(`NOTION_DATA_SOURCES.${key}`);
  }
  return {
    token: settings.NOTION_TOKEN,
    baseUrl: settings.NOTION_API_BASE || 'https://api.notion.com',
    dataSources: parsed as Record<ResourceKey, string>,
  };
}
