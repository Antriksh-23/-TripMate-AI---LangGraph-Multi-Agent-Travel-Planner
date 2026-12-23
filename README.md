# TripMate AI — LangGraph Multi-Agent Travel Planner

TripMate AI is a full-stack travel planning application powered by a **LangGraph** multi-agent pipeline, **Groq** LLMs, **PostgreSQL** checkpointing, **AviationStack** live flight status, and **Tavily** web search—paired with a **FastAPI** backend and an editorial web workspace.

Enter a route, duration, budget pace, and natural-language preferences to get live flight schedules, a shortlist of five hotel options with web links, a structured day-by-day itinerary, estimated ground costs, and practical recommendations—all with session-aware follow-up refinements.

---

## Features

### Multi-Agent Backend (LangGraph + FastAPI)
- **Sequential 4-node agent workflow** (`START → flight_agent → hotel_agent → itinerary_agent → final_agent → END`) built with `langgraph`.
- **LLM synthesis** using `ChatGroq` (`openai/gpt-oss-120b`).
- **Live flight lookup** via AviationStack with automatic city/country/IATA code resolution (`airportsdata` + `pycountry`), reporting airlines, terminals, gates, scheduled times, status, and delays.
- **Web-verified hotel search** via Tavily (`max_results=5`), returning titles, direct URLs, and concise snippets.
- **Persistent conversation memory** using `langgraph-checkpoint-postgres` (`PostgresSaver`) so follow-up refinements reuse the same `thread_id`.
- **Clean FastAPI endpoints** serving the web UI, JSON travel API, and health check.

### Editorial Web Frontend
- **Interactive Trip Composer**: Origin/destination inputs with automatic IATA badges and route swap, duration stepper (`1–21` days), segmented budget pace (`Budget` / `Balanced` / `Comfort`), and freeform preferences textarea.
- **Destination Explorer**: Quick-select pills, a 7-city `4:5` hero photo switcher (Kyoto, Tokyo, Paris, Istanbul, Bangkok, Singapore, Dubai), and a `Start with a place` card grid that pre-fills your route.
- **Pipeline Progress View**: 4-step loading state with elapsed timer and cancel control while agents run.
- **Trip Results Workspace**:
  - Sticky section tabs: **Overview**, **Flights**, **Hotels**, **Day-by-Day**, **Budget**, and **Full Brief**.
  - Boarding-pass style flight cards with status badges (`On Time`, `Delayed`, `Scheduled`).
  - Stay shortlist with external links (`target="_blank" rel="noopener noreferrer"`).
  - Collapsible day-by-day itinerary accordions with expand/collapse all.
  - Parsed ground budget table and final recommendations.
  - **Refinement Bar** pinned to the bottom that sends follow-up changes using the active `thread_id`.
  - **Saved Trips Drawer** persisted in browser `localStorage` (up to 15 trips), plus **Copy brief** and **Print** export.

> **Note on flight pricing:** AviationStack provides live/scheduled flight status data (terminal, gate, times, delay), not ticket prices.

---

## Architecture

```mermaid
flowchart LR
    UI["Editorial Web UI<br/>(HTML / CSS / JS)"] -->|"POST /api/travel"| API["FastAPI Server<br/>(app.py)"]
    API --> G["LangGraph StateGraph<br/>(backend.py)"]

    subgraph Agents["Multi-Agent Pipeline"]
        F["flight_agent<br/>AviationStack"] --> H["hotel_agent<br/>Tavily Search"]
        H --> I["itinerary_agent<br/>Groq LLM"]
        I --> R["final_agent<br/>Groq LLM"]
    end

    G --> Agents
    G <--> DB[("PostgreSQL<br/>PostgresSaver")]
```

---

## Project Structure

```text
-TripMate-AI---LangGraph-Multi-Agent-Travel-Planner/
├── app.py                 # FastAPI app, routes, static/template mounting
├── backend.py             # LangGraph StateGraph, Groq LLM, PostgresSaver checkpointer
├── test.py                # Interactive CLI runner for backend testing
├── tools/
│   ├── __init__.py
│   ├── flight_tool.py     # AviationStack flight lookup & city/country → IATA resolver
│   └── tavily_tool.py     # Tavily hotel search helper
├── templates/
│   └── index.html         # Single-page Jinja2 template (Home, Loading, Results, Saved Drawer)
├── static/
│   ├── style.css          # Editorial design system styles & responsive/print rules
│   ├── script.js          # UI state, API client, response parsers, markdown renderer, localStorage
│   └── images/            # Local destination photography (image_1.png – image_7.png)
├── Dockerfile             # Production container build (python:3.11-slim, port 8000)
├── .dockerignore
├── requirements.txt       # Pinned Python dependencies
├── demo.excalidraw        # Architecture / workflow diagram source
└── README.md
```

---

## Tech Stack

- **Backend**: Python 3.11+, FastAPI, Uvicorn, Jinja2
- **Agent Orchestration**: LangGraph, LangChain Core, `langchain-groq`
- **Memory / Database**: PostgreSQL (`psycopg`, `langgraph-checkpoint-postgres`)
- **External APIs & Data**: AviationStack, Tavily, `airportsdata`, `pycountry`
- **Frontend**: Vanilla HTML5, CSS3 (custom design tokens), JavaScript (zero runtime build step)
- **Containerization**: Docker

---

## Prerequisites

- **Python 3.11+** (or Docker)
- **PostgreSQL database** (for example, Render PostgreSQL or a local/hosted Postgres instance supporting SSL)
- API keys for:
  - **Groq** (`GROQ_API_KEY`)
  - **AviationStack** (`AVIATIONSTACK_API_KEY`)
  - **Tavily** (`TAVILY_API_KEY`)

---

## Environment Variables

Create a `.env` file in the project root:

```env
GROQ_API_KEY=your_groq_api_key
DATABASE_URL=postgresql://user:password@host:5432/dbname
AVIATIONSTACK_API_KEY=your_aviationstack_api_key
TAVILY_API_KEY=your_tavily_api_key

# Optional: fallback departure airport IATA code when only a destination is given
DEFAULT_ORIGIN_IATA=DEL
```

| Variable | Required | Description |
| --- | --- | --- |
| `GROQ_API_KEY` | Yes | API key for Groq (`ChatGroq` using `openai/gpt-oss-120b`). Validated on startup. |
| `DATABASE_URL` | Yes | PostgreSQL connection string for LangGraph `PostgresSaver`. Validated on startup; `sslmode=require` is appended automatically if omitted. |
| `AVIATIONSTACK_API_KEY` | Yes (for flights) | API key for live flight lookups in `tools/flight_tool.py`. |
| `TAVILY_API_KEY` | Yes (for hotels) | API key for web-verified hotel search in `tools/tavily_tool.py`. |
| `DEFAULT_ORIGIN_IATA` | No | Default origin airport code (e.g., `DEL`, `DAC`) when a prompt mentions only a destination. Defaults to empty (`""`). |

---

## Local Setup

1. **Clone the repository and enter the directory:**

   ```bash
   git clone <your-repo-url>
   cd -TripMate-AI---LangGraph-Multi-Agent-Travel-Planner
   ```

2. **Create and activate a virtual environment:**

   ```bash
   python -m venv .venv
   ```

   - **Windows (PowerShell):**
     ```powershell
     .\.venv\Scripts\Activate.ps1
     ```
   - **macOS / Linux:**
     ```bash
     source .venv/bin/activate
     ```

3. **Install dependencies:**

   ```bash
   pip install -r requirements.txt
   ```

4. **Configure environment variables:**

   Add your keys to `.env` as shown in [Environment Variables](#environment-variables).

5. **Run the web server:**

   ```bash
   python app.py
   ```

   Or with Uvicorn directly:

   ```bash
   uvicorn app:app --host 127.0.0.1 --port 8000 --reload
   ```

6. **Open the app:**

   Visit [http://127.0.0.1:8000](http://127.0.0.1:8000).

### CLI Test Script

To test the LangGraph workflow directly in the terminal (uses `thread_id="test_user"`):

```bash
python test.py
```

To test only the flight tool:

```bash
python tools/flight_tool.py
```

---

## Docker

Build the image:

```bash
docker build -t tripmate-ai .
```

Run the container with your `.env` file:

```bash
docker run --rm -p 8000:8000 --env-file .env tripmate-ai
```

Then open [http://localhost:8000](http://localhost:8000).

> **Security tip:** Consider adding `.env`, `__pycache__/`, and `*.pyc` to `.dockerignore` before building or pushing images so local secrets are never copied into the image layer.

---

## API Reference

### `GET /`
Serves the TripMate web application (`templates/index.html`).

### `POST /api/travel`
Runs the multi-agent travel planner for a new trip or follow-up refinement.

**Request Body:**

```json
{
  "message": "Plan a 7-day trip from Delhi to Kyoto with a balanced budget.",
  "thread_id": null
}
```

Pass the returned `thread_id` in subsequent calls to continue and refine the same conversation.

**Success Response (`200 OK`):**

```json
{
  "success": true,
  "thread_id": "user_...",
  "answer": "1. Trip Summary\n...",
  "flight_results": "Live flights from DEL to KIX\n...",
  "hotel_results": "1. **Hotel Name**\n   https://...\n   ...",
  "itinerary": "Day 1: ...\n...",
  "llm_calls": 4
}
```

**Error Responses:**
- `400 Bad Request` — Empty `message` (`{ "success": false, "error": "Message cannot be empty." }`).
- `500 Internal Server Error` — Runtime/API error (`{ "success": false, "error": "<details>" }`).

### `GET /health`
Health check endpoint returning:

```json
{
  "status": "ok",
  "message": "AI Travel Planner API is running"
}
```

---

## Troubleshooting

- **`GROQ_API_KEY is missing` / `DATABASE_URL is missing` on startup:** Ensure `.env` exists in the project root and contains both variables before importing `backend.py` or starting `app.py`.
- **PostgreSQL SSL errors:** `backend.py` appends `sslmode=require` automatically when `sslmode=` is not in `DATABASE_URL`. For a local Postgres server without SSL, append `?sslmode=disable` to `DATABASE_URL`.
- **No live flight data found:** AviationStack returns live/active/scheduled flights for the moment of the request and may return empty results for quiet routes or certain airport pairs. The UI gracefully displays the notice message while continuing to build hotels and the itinerary.
- **Image mapping note:** The pre-bundled images in `static/images/` map as `image_1.png` (Kyoto), `image_2.png` (Tokyo), `image_3.png` (Bangkok), `image_4.png` (Istanbul), `image_5.png` (Dubai), `image_6.png` (Singapore), and `image_7.png` (Paris).
