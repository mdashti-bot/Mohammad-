import { DurableObject } from 'cloudflare:workers';
import type { ResourceKey, Values } from '@fitness/shared';
import { handleRequest, type Coordinator as CoordinatorCalls } from './app.ts';
import { notionConfig, type Settings } from './config.ts';
import { CoordinatorLogic } from './coordinator.ts';
import { ApiError } from './errors.ts';
import { Notion } from './notion.ts';

interface Env extends Settings {
  COORDINATOR: DurableObjectNamespace<Coordinator>;
}

type Outcome<T> =
  | { value: T }
  | { failure: Pick<ApiError, 'status' | 'code' | 'message' | 'extra'> };

/** Errors lose their class when they cross from the Durable Object, so they travel as data. */
export class Coordinator extends DurableObject<Env> {
  private readonly logic = new CoordinatorLogic(this.ctx.storage);

  takeLoginAttempt(address: string) {
    return this.logic.takeLoginAttempt(address);
  }

  clearLoginAttempts(address: string) {
    return this.logic.clearLoginAttempts(address);
  }

  async createOnce(key: ResourceKey, values: Values, by?: string): Promise<string> {
    let outcome: Outcome<unknown>;
    try {
      const notion = new Notion(notionConfig(this.env));
      outcome = { value: await this.logic.createOnce(notion, key, values, by) };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const { status, code, message, extra } = error;
      outcome = { failure: { status, code, message, extra } };
    }
    return JSON.stringify(outcome);
  }
}

function coordinator(env: Env): CoordinatorCalls {
  const stub = env.COORDINATOR.get(env.COORDINATOR.idFromName('main'));
  return {
    takeLoginAttempt: (address) => stub.takeLoginAttempt(address),
    clearLoginAttempts: (address) => stub.clearLoginAttempts(address),
    async createOnce(key, values, by) {
      const outcome = JSON.parse(await stub.createOnce(key, values, by)) as Outcome<
        Awaited<ReturnType<CoordinatorCalls['createOnce']>>
      >;
      if ('value' in outcome) return outcome.value;
      const { status, code, message, extra } = outcome.failure;
      throw new ApiError(status, code, message, extra);
    },
  };
}

export default {
  fetch: (request, env) => handleRequest(request, { settings: env, coordinator: coordinator(env) }),
} satisfies ExportedHandler<Env>;
