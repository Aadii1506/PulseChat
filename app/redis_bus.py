from __future__ import annotations

import asyncio
import json
from contextlib import suppress
from typing import Awaitable, Callable

from redis.asyncio import Redis

from .db import settings


class RedisBus:
    def __init__(self):
        self.redis: Redis | None = None
        self.pubsub = None
        self.listener_task: asyncio.Task | None = None
        self.channel = settings.REDIS_CHANNEL

    async def connect(self):
        self.redis = Redis.from_url(settings.REDIS_URL, decode_responses=True)
        await self.redis.ping()

    async def close(self):
        if self.listener_task:
            self.listener_task.cancel()
            with suppress(asyncio.CancelledError):
                await self.listener_task

        if self.pubsub:
            with suppress(Exception):
                await self.pubsub.unsubscribe(self.channel)
            with suppress(Exception):
                await self.pubsub.aclose()

        if self.redis:
            with suppress(Exception):
                await self.redis.aclose()

    async def publish(self, payload: dict):
        if not self.redis:
            raise RuntimeError("Redis not connected")
        await self.redis.publish(self.channel, json.dumps(payload))

    async def start_listener(self, handler: Callable[[dict], Awaitable[None]]):
        if not self.redis:
            raise RuntimeError("Redis not connected")

        self.pubsub = self.redis.pubsub()
        await self.pubsub.subscribe(self.channel)

        async def _listen():
            async for message in self.pubsub.listen():
                if message["type"] != "message":
                    continue

                try:
                    payload = json.loads(message["data"])
                    await handler(payload)
                except Exception as e:
                    print("Redis listener error:", e)

        self.listener_task = asyncio.create_task(_listen())

    async def user_connected(self, user_id: str) -> bool:
        if not self.redis:
            raise RuntimeError("Redis not connected")

        key = f"presence:{user_id}"
        count = await self.redis.incr(key)
        await self.redis.expire(key, settings.PRESENCE_TTL_SECONDS)
        return count == 1

    async def user_disconnected(self, user_id: str) -> bool:
        if not self.redis:
            raise RuntimeError("Redis not connected")

        key = f"presence:{user_id}"
        count = await self.redis.decr(key)

        if count <= 0:
            await self.redis.delete(key)
            return True

        await self.redis.expire(key, settings.PRESENCE_TTL_SECONDS)
        return False