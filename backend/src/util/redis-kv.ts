import Redis from "ioredis"
import type { QueueBackend } from "./whatsapp-queue"

let sharedRedis: Redis | null = null

export function getRedisClient(): Redis {
  if (!sharedRedis) {
    const url =
      process.env.REDIS_URL ||
      process.env.EVENTS_REDIS_URL ||
      process.env.CACHE_REDIS_URL ||
      "redis://127.0.0.1:6379"
    sharedRedis = new Redis(url, { maxRetriesPerRequest: 2 })
  }
  return sharedRedis
}

export function createRedisQueueBackend(client: Redis = getRedisClient()): QueueBackend {
  return {
    async get(key) {
      return client.get(key)
    },
    async set(key, value, ttlSeconds) {
      await client.set(key, value, "EX", ttlSeconds)
    },
    async setNx(key, value, ttlSeconds) {
      const res = await client.set(key, value, "EX", ttlSeconds, "NX")
      return res === "OK"
    },
    async del(key) {
      await client.del(key)
    },
    async incrWithTtl(key, ttlSeconds) {
      const val = await client.incr(key)
      if (val === 1) await client.expire(key, ttlSeconds)
      return val
    },
    async rpush(key, value) {
      await client.rpush(key, value)
    },
    async lrange(key, start, stop) {
      return client.lrange(key, start, stop)
    },
    async lset(key, index, value) {
      await client.lset(key, index, value)
    },
    async lrem(key, count, value) {
      await client.lrem(key, count, value)
    },
  }
}
