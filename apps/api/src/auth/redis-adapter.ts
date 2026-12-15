import type { Adapter, AdapterPayload } from 'oidc-provider';
import type { Redis } from 'ioredis';

/**
 * Stores sign-in artefacts (sessions, codes, tokens, grants) in Redis, so all
 * API copies share them. Based on the adapter example from oidc-provider.
 */

// Artefacts that belong to a grant. Revoking the grant removes them all.
const GRANTABLE = new Set([
  'AccessToken',
  'AuthorizationCode',
  'RefreshToken',
  'DeviceCode',
  'BackchannelAuthenticationRequest',
]);

/**
 * `findClient` answers for the "Client" model: registered API clients are
 * read from the database instead of Redis (step 6).
 */
export function redisAdapterFactory(
  redis: Redis,
  findClient: (id: string) => Promise<AdapterPayload | undefined>,
): new (name: string) => Adapter {
  return class RedisAdapter implements Adapter {
    constructor(private readonly name: string) {}

    private key(id: string): string {
      return `oidc:${this.name}:${id}`;
    }

    async upsert(id: string, payload: AdapterPayload, expiresIn: number): Promise<void> {
      const key = this.key(id);
      const multi = redis.multi();
      multi.set(key, JSON.stringify(payload));
      if (expiresIn) multi.expire(key, expiresIn);

      if (GRANTABLE.has(this.name) && payload.grantId) {
        const grantKey = `oidc:grant:${payload.grantId}`;
        multi.rpush(grantKey, key);
        // The grant list lives as long as its longest-living member.
        const ttl = await redis.ttl(grantKey);
        if (expiresIn > ttl) multi.expire(grantKey, expiresIn);
      }
      if (payload.userCode) multi.set(`oidc:userCode:${payload.userCode}`, id, 'EX', expiresIn);
      if (payload.uid) multi.set(`oidc:uid:${payload.uid}`, id, 'EX', expiresIn);
      await multi.exec();
    }

    async find(id: string): Promise<AdapterPayload | undefined> {
      if (this.name === 'Client') return findClient(id);
      const data = await redis.get(this.key(id));
      return data ? (JSON.parse(data) as AdapterPayload) : undefined;
    }

    async findByUid(uid: string): Promise<AdapterPayload | undefined> {
      const id = await redis.get(`oidc:uid:${uid}`);
      return id ? this.find(id) : undefined;
    }

    async findByUserCode(userCode: string): Promise<AdapterPayload | undefined> {
      const id = await redis.get(`oidc:userCode:${userCode}`);
      return id ? this.find(id) : undefined;
    }

    async destroy(id: string): Promise<void> {
      await redis.del(this.key(id));
    }

    async revokeByGrantId(grantId: string): Promise<void> {
      const grantKey = `oidc:grant:${grantId}`;
      const keys = await redis.lrange(grantKey, 0, -1);
      await redis.del(...keys, grantKey);
    }

    async consume(id: string): Promise<void> {
      const key = this.key(id);
      const data = await redis.get(key);
      if (!data) return;
      const payload = JSON.parse(data) as AdapterPayload;
      payload.consumed = Math.floor(Date.now() / 1000);
      const ttl = await redis.ttl(key);
      await redis.set(key, JSON.stringify(payload), 'EX', Math.max(ttl, 1));
    }
  };
}
