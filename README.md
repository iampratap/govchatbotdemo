# FAQ Chatbot

TypeScript chatbot that answers from a markdown FAQ using LangChain and local Ollama. REST API for chat and FAQ management.

## Setup

```bash
npm install
```

Use **local Ollama** for the chat model. Install [Ollama](https://ollama.ai/) and pull a model:

```bash
ollama pull llama3.2
```

Optional env (or `.env`): `OLLAMA_BASE_URL` (default `http://localhost:11434`), `OLLAMA_MODEL` (default `llama3.2`).

## Run

```bash
npm run dev
```

- API: http://localhost:3000
- Demo UI: http://localhost:3000/demo.html

## API

### FAQ

- `GET /api/faq` – list all FAQ entries
- `POST /api/faq` – add entry `{ "question", "answer" }`
- `PUT /api/faq/:id` – update entry `{ "question?", "answer?" }`
- `DELETE /api/faq/:id` – delete entry

### Chat

- `POST /api/chat/init` – create session `{ "ip?", "userId?" }` → returns `{ sessionId, ... }`
- `POST /api/chat/end` – end session `{ "sessionId" }`
- `POST /api/chat/message` – send message `{ "sessionId", "message" }` → `{ "reply" }`
- `GET /api/chat/history/:sessionId` – get messages
- `GET /api/chat/suggest?limit=5` – suggested questions from FAQ

## FAQ format

`FAQ.md` in project root:

```markdown
# FAQ

## Q: Your question?
A: Your answer. [Link](url) optional.
```

## Build

```bash
npm run build
npm start
```
