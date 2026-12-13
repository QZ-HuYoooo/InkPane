# InkPane

A local-first, open-source academic paper reader designed for reading STEM PDFs without breaking the math.

## Core Capabilities

- **Flexible Dual-Pane Workspace**: Independently switch left and right panes between **PDF Original**, **Clean Translation**, and **Excalidraw Whiteboard**, or collapse into single-pane mode.
- **Formula-Safe Translation**: On-demand lazy paragraph translation (`IntersectionObserver`) that masks LaTeX (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`) before calling any OpenAI-compatible LLM and caches results in SQLite.
- **Instant Word & Phrase Lookup**: Select any word or phrase in the PDF or Clean Translation pane for instant local ECDICT SQLite lookup with contextual LLM fallback.
- **Automatic Glossary Extraction**: Extracts acronyms (`Full Name (ACRONYM)`) with inline dotted-underline hover tooltips and a searchable, collapsible right drawer.
- **Anchored Excalidraw Whiteboard**: Freeform whiteboard synced with the global Day/Night theme, auto-saved per paper, supporting **Send to Whiteboard** (`[P.x #block_id]`) and **Jump to Source**.
- **Day / Night Swiss Minimalist UI**: Calm dual-theme interface (`#FFFFFF` Day / `#121316` Night) synced across reader, PDF low-glare filter, and Excalidraw.

## Architecture & Tech Stack

- **Backend (`backend/`)**: Python 3.10+, FastAPI, Uvicorn, SQLite (`data/app.db`), OpenAI Python SDK, pluggable PDF parser adapters (`MinerU` / `Marker` / built-in `pypdf`).
- **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS (`darkMode: 'class'`), Zustand, `react-resizable-panels`, `react-pdf`, KaTeX (`remark-math` + `rehype-katex`), `@excalidraw/excalidraw`.
- **Single Source of Truth**: Each paper stores `data/papers/{paper_id}/blocks.json` shared across PDF Original, Clean Translation, and Whiteboard views.
- **Docs (`docs/`)**: See [SPEC.md](docs/SPEC.md), [UI_GUIDE.md](docs/UI_GUIDE.md), and [PLAN.md](docs/PLAN.md).

## Quick Start

### 1. Environment Configuration (`.env`)

```bash
cp .env.example .env
```

Edit `.env` to configure your OpenAI-compatible LLM endpoint (optional — InkPane works offline with local ECDICT and mock/parsed paper viewing even without an API key):

```env
LLM_API_KEY=sk-your-key
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
INKPANE_DATA_DIR=./data
# Optional PDF parser preference: auto | mineru | marker | pypdf (default: auto)
# INKPANE_PDF_PARSER=auto
```

### 2. Local Dictionary Setup (ECDICT — Optional, Recommended)

For instant offline single-word lookup in the floating `LookupPopover`, download the SQLite database from [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT) (release asset `ecdict-sqlite-28.zip`), extract `stardict.db`, and place it at:

```text
data/ecdict.db
```

> If `data/ecdict.db` is not present, InkPane falls back cleanly to your configured LLM or displays a helpful setup hint without crashing.

### 3. Optional Advanced PDF Parsers (MinerU / Marker)

InkPane ships with a built-in `pypdf` parser so uploading any PDF works out of the box. For complex multi-column LaTeX layouts and figure extraction, install either CLI in your environment and InkPane (`INKPANE_PDF_PARSER=auto`) will detect it automatically:

- **MinerU**: `pip install magic-pdf` (or `mineru`)
- **Marker**: `pip install marker-pdf` (`marker_single`)

### 4. Backend Setup

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload --port 8000
```

Inspect API documentation at http://127.0.0.1:8000/docs.

### 5. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Open http://127.0.0.1:5173 in your browser.

### 6. One-Click Startup Scripts

```bash
# Terminal 1 — Backend (http://127.0.0.1:8000/docs)
./scripts/start-backend.sh

# Terminal 2 — Frontend (http://127.0.0.1:5173)
./scripts/start-frontend.sh
```

## Running Tests & Checks

```bash
# Backend unit & API tests (math_masker, dictionary, papers, translate, board, upload)
.venv/bin/pytest -v backend/tests

# Frontend TypeScript check & production build
npm --prefix frontend run typecheck && npm --prefix frontend run build
```

## License

MIT — see [LICENSE](LICENSE).
