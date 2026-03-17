# PulseChat – Scalable Real-Time Messaging Platform

PulseChat is a **full-stack real-time messaging platform** inspired by modern chat applications like Telegram.  
It supports **1:1 chat, group chat, role-based member management, invite links, real-time messaging, typing indicators, presence, read receipts, password reset, avatars, pinned chats, and a responsive UI**.

---

## Features

- **Real-time messaging** using **WebSockets**
- **Direct chat** and **group chat**
- **Group roles**: `OWNER`, `ADMIN`, `MEMBER`
- **Invite links** to join groups
- **Add / remove group members**
- **Reply to messages**
- **Edit and delete messages**
- **Typing indicators**
- **Online / offline presence**
- **Read receipts**
- **JWT authentication**
- **Forgot password / reset password flow**
- **Profile update and avatar upload**
- **Pinned chats**
- **Conversation search**
- **In-chat message search**
- **Responsive Telegram-inspired UI**

---

## Tech Stack

### Backend
- **FastAPI**
- **WebSockets**
- **PostgreSQL**
- **Redis**
- **SQLAlchemy**
- **PyJWT**
- **Python**

### Frontend
- **React**
- **Vite**
- **React Router**
- **CSS**

---

## Project Structure

```

PulseChat/
├── app/
│   ├── auth.py
│   ├── db.py
│   ├── main.py
│   ├── models.py
│   ├── password_reset.py
│   ├── redis_bus.py
│   └── ws_manager.py

├── requirements.txt
└── .env
│
├── chat-frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── api.js
│   │   ├── App.jsx
│   │   ├── chat-utils.js
│   │   ├── main.jsx
│   │   ├── storage.js
│   │   └── styles.css
├── package.json
└── README.md
```
## Core Features Implemented
```
Authentication
User registration
User login
JWT-based session handling
Forgot password flow
Reset password using reset token
Messaging
Real-time text chat
Reply to message
Edit message
Delete message for everyone
Read receipts
Typing indicators
Groups
Group creation
Role-based access control
Add/remove members
Promote/demote roles
Invite link creation
Invite link revocation
User Experience
Telegram-inspired layout
Mobile sidebar drawer
Right info panel
Settings modal
Avatar upload
Theme support
Search in chat list
Search inside messages
Pinned chats
```

## Setup Instructions
```
Prerequisites
Make sure you have installed:

Python 3.12+
This project was adjusted to work well with newer Python versions.

Node.js 18+
PostgreSQL
Redis
Backend Setup
1. Navigate to backend
Bash

cd backend
2. Create virtual environment
Windows
Bash

py -3.14 -m venv .venv
.venv\Scripts\activate
macOS / Linux
Bash

python3.14 -m venv .venv
source .venv/bin/activate
3. Install dependencies
Bash

python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m pip install websockets
4. Configure environment
Create a .env file inside backend/:

env

DATABASE_URL=postgresql+psycopg://chat:chat@localhost:5432/chat_app
REDIS_URL=redis://localhost:6379/0
REDIS_CHANNEL=chat:events
JWT_SECRET=super-secret-key
ACCESS_TOKEN_EXPIRE_MINUTES=10080
CORS_ORIGIN=http://localhost:5173,http://127.0.0.1:5173
PRESENCE_TTL_SECONDS=86400
FRONTEND_URL=http://localhost:5173
UPLOAD_DIR=uploads
5. Run PostgreSQL migration SQL
Run the SQL migration script in PostgreSQL to create/update the schema.

If you already added all migration SQL manually, you can skip this.

6. Start backend server
Bash

python -m uvicorn app.main:app --reload --port 8000
Backend runs at:

txt

http://127.0.0.1:8000
Swagger docs:

txt

http://127.0.0.1:8000/docs
Frontend Setup
1. Navigate to frontend
Bash

cd frontend
2. Install dependencies
Bash

npm install
3. Configure environment
Create .env inside frontend/:

env

VITE_API_URL=http://127.0.0.1:8000
VITE_WS_URL=ws://127.0.0.1:8000/ws
4. Start frontend
Bash

npm run dev
Frontend runs at:

txt

http://localhost:5173
Database Migration Notes
This project includes features that require schema updates such as:

users.avatar_url
conversation_participants.role
messages.reply_to_message_id
messages.deleted_for_everyone
messages.deleted_at
group_invites
password_reset_tokens
If your database was created before these features were added, run the PostgreSQL migration SQL before starting the app.

Password Reset Flow
For development purposes, the forgot-password endpoint returns a devResetUrl in the response.

Flow
Click Forgot password
Enter your email
Backend returns a reset link in development
Open the link
Set new password
Login with the new password
In production, this reset link should be sent via email instead of returning it in the API response.

Real-Time Features
PulseChat supports:

live message broadcasting
typing indicators
read receipts
online/offline presence
Redis-based cross-instance event fanout
This makes it suitable for scalable real-time communication systems.

Key API Endpoints
Authentication
POST /auth/register
POST /auth/login
POST /auth/forgot-password
POST /auth/reset-password
GET /auth/reset-password/{token}/validate
Profile
GET /me
PATCH /me
POST /me/avatar
Conversations
GET /conversations
POST /conversations
GET /conversations/{conversation_id}/messages
POST /conversations/{conversation_id}/read
Group Management
POST /conversations/{conversation_id}/members
DELETE /conversations/{conversation_id}/members/{user_id}
PATCH /conversations/{conversation_id}/members/{user_id}/role
Invite Links
GET /conversations/{conversation_id}/invites
POST /conversations/{conversation_id}/invites
POST /invites/{invite_id}/revoke
GET /invites/{token}
POST /invites/{token}/join
Messages
PATCH /messages/{message_id}
DELETE /messages/{message_id}
WebSocket
GET /ws?token=YOUR_JWT_TOKEN
WebSocket Events
Client → Server
conversation:join
message:send
typing:start
typing:stop
conversation:read
Server → Client
connected
message:new
message:updated
conversation:new
conversation:updated
conversation:removed
conversation:read
user:online
user:offline
