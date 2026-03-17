from __future__ import annotations

from collections import defaultdict

from fastapi import WebSocket


class ConnectionManager:
    def __init__(self):
        self.user_sockets: dict[str, set[WebSocket]] = defaultdict(set)
        self.conversation_sockets: dict[str, set[WebSocket]] = defaultdict(set)
        self.socket_conversations: dict[WebSocket, set[str]] = defaultdict(set)
        self.socket_users: dict[WebSocket, str] = {}

    async def connect(self, user_id: str, websocket: WebSocket):
        await websocket.accept()
        self.user_sockets[user_id].add(websocket)
        self.socket_users[websocket] = user_id

    async def disconnect(self, user_id: str, websocket: WebSocket):
        if user_id in self.user_sockets:
            self.user_sockets[user_id].discard(websocket)
            if not self.user_sockets[user_id]:
                del self.user_sockets[user_id]

        for conversation_id in self.socket_conversations.pop(websocket, set()):
            if conversation_id in self.conversation_sockets:
                self.conversation_sockets[conversation_id].discard(websocket)
                if not self.conversation_sockets[conversation_id]:
                    del self.conversation_sockets[conversation_id]

        self.socket_users.pop(websocket, None)

    async def _drop_socket(self, websocket: WebSocket):
        user_id = self.socket_users.get(websocket)
        if user_id:
            await self.disconnect(user_id, websocket)

    async def join_conversation(self, conversation_id: str, websocket: WebSocket):
        self.conversation_sockets[conversation_id].add(websocket)
        self.socket_conversations[websocket].add(conversation_id)

    async def leave_user_sockets_from_conversation(self, user_id: str, conversation_id: str):
        for ws in list(self.user_sockets.get(user_id, set())):
            if conversation_id in self.conversation_sockets:
                self.conversation_sockets[conversation_id].discard(ws)
                if not self.conversation_sockets[conversation_id]:
                    del self.conversation_sockets[conversation_id]
            if ws in self.socket_conversations:
                self.socket_conversations[ws].discard(conversation_id)

    async def join_user_sockets_to_conversation(self, user_id: str, conversation_id: str):
        for ws in list(self.user_sockets.get(user_id, set())):
            await self.join_conversation(conversation_id, ws)

    async def send_to_user(self, user_id: str, packet: dict):
        dead = []

        for ws in list(self.user_sockets.get(user_id, set())):
            try:
                await ws.send_json(packet)
            except Exception:
                dead.append(ws)

        for ws in dead:
            await self._drop_socket(ws)

    async def broadcast_conversation(
        self,
        conversation_id: str,
        packet: dict,
        exclude_user_id: str | None = None,
    ):
        dead = []

        for ws in list(self.conversation_sockets.get(conversation_id, set())):
            if exclude_user_id and self.socket_users.get(ws) == exclude_user_id:
                continue

            try:
                await ws.send_json(packet)
            except Exception:
                dead.append(ws)

        for ws in dead:
            await self._drop_socket(ws)