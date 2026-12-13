# InkPane

A local-first, open-source academic paper reader designed for reading STEM PDFs without breaking the math.

## Core Capabilities

- **Flexible Dual-Pane Workspace**: Independently switch left and right panes between **PDF Original**, **Clean Translation**, and **Excalidraw Whiteboard**.
- **Formula-Safe Translation**: On-demand paragraph translation that strictly separates prose, LaTeX formulas (`$...$` / `$$...$$`), and figures.
- **Instant Word & Phrase Lookup**: Local ECDICT SQLite dictionary with OpenAI-compatible LLM fallback.
- **Glossary Extraction**: Automatic acronym & terminology extraction with inline hover tooltips and a searchable drawer.
- **Anchored Whiteboard**: Freeform Excalidraw canvas with bidirectional `block_id` anchors back to the source paper.
- **Day / Night Swiss Minimalist UI**: Calm dual-theme interface (`#FFFFFF` Day / `#121316` Night) synced across reader, PDF, and whiteboard.

## Architecture & Tech Stack

- **Backend (`backend/`)**: Python 3.10+, FastAPI, Uvicorn, SQLite (`data/app.db`), OpenAI Python SDK.
- **Frontend (`frontend/`)**: React 18+, TypeScript, Vite, Tailwind CSS (`darkMode: 'class'`), Zustand.
- **Docs (`docs/`)**: See [SPEC.md](docs/SPEC.md), [UI_GUIDE.md](docs/UI_GUIDE.md), and [PLAN.md](docs/PLAN.md).

## Quick Start (Development)

### 1. Environment

```bash
cp .env.example .env
# Edit .env with your OpenAI-compatible API key when ready for Phase 3 translation
```

### 2. Backend

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload --port 8000
```

Open http://127.0.0.1:8000/docs to inspect the FastAPI Swagger UI.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 in your browser.

### 4. One-Click Startup Scripts

```bash
# Terminal 1 — Backend (http://127.0.0.1:8000/docs)
./scripts/start-backend.sh

# Terminal 2 — Frontend (http://127.0.0.1:5173)
./scripts/start-frontend.sh
```

## License

MIT — see [LICENSE](LICENSE).
