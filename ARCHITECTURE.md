# Krikbuzz Live – System Architecture

## 1. Overview

Krikbuzz Live uses a React frontend and an Express backend. SQLite stores application data, while WebSocket provides real-time match updates.

## 2. Architecture

```text
        USER
          |
          v
    REACT FRONTEND
          |
          | HTTP REST API
          v
    EXPRESS BACKEND
       /       \
      v         v
   SQLITE    WEBSOCKET
   DATABASE      |
                 v
            LIVE CLIENTS
```

## 3. Frontend

- React components render the welcome page and dashboard.
- REST API requests retrieve match information.
- CSS provides responsive layouts.
- Authentication tokens are used for protected requests.

## 4. Backend

- Express handles REST API requests.
- JWT handles user authentication.
- bcrypt handles password hashing.
- WebSocket distributes live ball updates.
- Match simulation provides demo match data.

## 5. Database

SQLite stores application data such as:

- Users
- Match balls
- Predictions
- Chat messages

## 6. Real-Time Communication

The backend broadcasts match updates through WebSocket. Connected clients can receive live updates without repeatedly refreshing the page.

## 7. Security

- Password hashing
- JWT-based authentication
- Protected API routes
- Server-side role checks
- Environment variables for secrets

## 8. Future Improvements

- Complete AI-generated commentary
- Grounded AI match assistant
- Improved prediction scoring
- PWA offline support
- Push notifications
- Production deployment
