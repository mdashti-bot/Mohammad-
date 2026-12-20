import { DurableObject } from 'cloudflare:workers';
import type { ResourceKey, Values } from '@fitness/shared';
import { handleRequest, type Coordinator as CoordinatorCalls } from './app.ts';
import { notionConfig, type Settings } from './config.ts';
import { CoordinatorLogic } from './coordinator.ts';
import { ApiError } from './errors.ts';
import { Notion } from './notion.ts';
import { WhoopLogic } from './whoop.ts';

interface Env extends Settings {
  COORDINATOR: DurableObjectNamespace<Coordinator>;
}

type Outcome<T> =
  | { value: T }
  | { failure: Pick<ApiError, 'status' | 'code' | 'message' | 'extra'> };

/** Errors lose their class when they cross from the Durable Object, so they travel as data. */
async function pack(work: () => Promise<unknown>): Promise<string> {
  let outcome: Outcome<unknown>;
  try {
    outcome = { value: (await work()) ?? null };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const { status, code, message, extra } = error;
    outcome = { failure: { status, code, message, extra } };
  }
  return JSON.stringify(outcome);
}

async function unpack<T>(packed: Promise<string>): Promise<T> {
  const outcome = JSON.parse(await packed) as Outcome<T>;
  if ('value' in outcome) return outcome.value;
  const { status, code, message, extra } = outcome.failure;
  throw new ApiError(status, code, message, extra);
}

export class Coordinator extends DurableObject<Env> {
  private readonly logic = new CoordinatorLogic(this.ctx.storage);
  private readonly whoop = new WhoopLogic(this.ctx.storage, this.env, (key, values) =>
    this.logic.createOnce(this.notion(), key, values),
  );

  private notion() {
    return new Notion(notionConfig(this.env));
  }

  takeLoginAttempt(address: string) {
    return this.logic.takeLoginAttempt(address);
  }

  clearLoginAttempts(address: string) {
    return this.logic.clearLoginAttempts(address);
  }

  createOnce(key: ResourceKey, values: Values, by?: string) {
    return pack(() => this.logic.createOnce(this.notion(), key, values, by));
  }

  wasReportSent(key: string) {
    return this.logic.wasReportSent(key);
  }

  markReportSent(key: string) {
    return this.logic.markReportSent(key);
  }

  whoopStatus() {
    return pack(() => this.whoop.status());
  }

  whoopConnectUrl(redirectUri: string) {
    return pack(() => this.whoop.connectUrl(redirectUri));
  }

  whoopFinishConnecting(code: string, state: string) {
    return pack(() => this.whoop.finishConnecting(code, state));
  }

  whoopSync(last?: string) {
    return pack(() => this.whoop.sync(this.notion(), last));
  }

  whoopDisconnect() {
    return pack(() => this.whoop.disconnect());
  }
}

function coordinator(env: Env): CoordinatorCalls {
  const stub = env.COORDINATOR.get(env.COORDINATOR.idFromName('main'));
  return {
    takeLoginAttempt: (address) => stub.takeLoginAttempt(address),
    clearLoginAttempts: (address) => stub.clearLoginAttempts(address),
    createOnce: (key, values, by) => unpack(stub.createOnce(key, values, by)),
    reports: {
      wasSent: (key) => stub.wasReportSent(key),
      markSent: (key) => stub.markReportSent(key),
    },
    whoop: {
      status: () => unpack(stub.whoopStatus()),
      connectUrl: (redirectUri) => unpack(stub.whoopConnectUrl(redirectUri)),
      finishConnecting: (code, state) => unpack(stub.whoopFinishConnecting(code, state)),
      sync: (last) => unpack(stub.whoopSync(last)),
      disconnect: () => unpack(stub.whoopDisconnect()),
    },
  };
}

export default {
  fetch: (request, env) => handleRequest(request, { settings: env, coordinator: coordinator(env) }),
} satisfies ExportedHandler<Env>;
