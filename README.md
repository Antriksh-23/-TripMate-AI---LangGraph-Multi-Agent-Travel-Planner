# TripMate AI — LangGraph Multi-Agent Travel Planner

TripMate AI is a full-stack travel planning application built on a **LangGraph** multi-agent **Supervisor** architecture with **Input Guardrails**, **MCP (Model Context Protocol)** tool servers, **Human-in-the-Loop (HITL)** approval and revision, **Groq** LLMs, and **PostgreSQL** checkpointing—paired with a **FastAPI** backend and an editorial web workspace.

Enter a route, duration, budget pace, and natural-language preferences to receive live flight schedules, a shortlist of five web-verified hotel options, live weather and 3-hour forecasts, a budget feasibility breakdown, and a structured day-by-day draft itinerary you can approve or revise before the final brief is generated.

---

## Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [MCP Tool Servers](#mcp-tool-servers)
- [Project Structure](#project-structure)
- [Tech Stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Environment Variables](#environment-variables)
- [Local Setup](#local-setup)
- [Docker](#docker)
- [API Reference](#api-reference)
- [Troubleshooting](#troubleshooting)

---

## Features

### Multi-Agent Backend (LangGraph + Supervisor + Guardrails + MCP + HITL)
- **Supervisor & Input Guardrail (`supervisor` → `guardrail_blocked`)**:
  - Validates whether the request is a legitimate travel-planning query; blocks unrelated or harmful requests early and returns immediately without invoking specialist agents.
  - Extracts structured `trip_constraints` (`destination`, `origin`, `duration`, `budget`, `travel_style`, `special_preferences`) and dynamically selects only the specialist agents required for the request.
- **Dynamic Specialist Pipeline**:
  - `flight_agent`: Queries live route flights via AviationStack (`tools/flight_tool.py`) with `airportsdata` + `pycountry` city/country-to-IATA resolution, falling back to **AviationStack MCP** (`uvx aviationstack-mcp`, tool `flight_arrival_departure_schedule`) and Groq route guidance when needed.
  - `hotel_agent`: Fetches web-verified stay options (`max_results=5`) via **Tavily MCP** (`https://mcp.tavily.com/mcp/`).
  - `weather_agent`: Fetches current conditions and a 5-slot 3-hour forecast via the local **OpenWeather FastMCP server** (`custom_weather_mcp_server.py`).
  - `budget_agent`: Evaluates budget feasibility and outputs a Markdown cost table, risk areas, money-saving suggestions, and an overall feasibility summary.
  - `itinerary_agent`: Synthesizes a budget-aware, day-by-day draft itinerary (`### Day N: Title`) ready for human review.
- **Human-in-the-Loop (`human_approval` → `final_agent`)**:
  - Pauses execution using `langgraph.types.interrupt` so the user can inspect the draft itinerary, selected agents, and supervisor reasoning.
  - Resumes via `Command(resume=...)` (`POST /api/travel/resume`) either approving the draft or supplying revision feedback, which `final_agent` incorporates into a 7-section Markdown travel brief (`Trip Summary`, `Flight Information`, `Hotel Suggestions`, `Weather Information`, `Day-by-Day Itinerary`, `Estimated Budget`, `Final Recommendations`).
- **LLM Synthesis & Resilience**: Uses `ChatGroq` (`openai/gpt-oss-120b`) with automatic retry/backoff on transient `429` / rate-limit responses.
- **Persistent Session Memory**: Uses `langgraph-checkpoint-postgres` (`PostgresSaver`) so HITL resume and follow-up refinements share the same `thread_id`.
- **FastAPI Server**: Serves the Jinja2 web UI, JSON travel endpoints (`/api/travel`, `/api/travel/resume`), and `/health`.

### Editorial Web Frontend
- **Interactive Trip Composer**: Origin/destination inputs with live IATA chips and route swap, duration stepper (`1–21` days), segmented budget pace (`Budget` / `Balanced` / `Comfort`), and a natural-language preferences textarea.
- **Destination Explorer**: Quick-select pills, a 7-city `4:5` hero photo switcher (Kyoto, Tokyo, Paris, Istanbul, Bangkok, Singapore, Dubai), and a `Start with a place` card grid that pre-fills your route.
- **Pipeline Progress View**: 5-step loading view (*Checking live flight schedules*, *Searching web-verified stays*, *Checking live weather & forecast*, *Mapping day-by-day itinerary*, *Synthesizing complete brief*) with elapsed timer and cancel control.
- **Trip Results Workspace**:
  - Sticky section tabs: **Overview**, **Flights**, **Hotels**, **Weather**, **Day-by-Day**, **Budget**, and **Full Brief**.
  - **Human-in-the-Loop Review Card**: Displays the supervisor's selected agents and reasoning alongside **Approve & Finalize** and **Revise with Feedback** actions.
  - **Inline Guardrail Banner**: Surfaces blocked non-travel or unsafe prompts directly in the UI without losing composer inputs.
  - Boarding-pass style flight cards with status badges (`On Time`, `Delayed`, `Scheduled`).
  - Stay shortlist with external links (`target="_blank" rel="noopener noreferrer"`).
  - Live current weather and 3-hour forecast cards parsed from OpenWeather MCP JSON payloads.
  - Collapsible day-by-day itinerary accordions with expand/collapse all.
  - Parsed ground budget table and final recommendations.
  - **Refinement Bar** pinned to the bottom for follow-up changes on the active `thread_id`.
  - **Saved Trips Drawer** persisted in browser `localStorage` (`tripmate_saved_trips_v1`, up to 15 trips), plus **Copy brief** and **Print** export.

> **Note on flight pricing:** AviationStack provides live/scheduled flight status data (terminal, gate, times, delay), not ticket prices.

---

## Architecture

```mermaid
flowchart LR
    UI["Editorial Web UI<br/>(HTML / CSS / JS)"] -->|"POST /api/travel<br/>POST /api/travel/resume"| API["FastAPI Server<br/>(app.py)"]
    API --> G["LangGraph StateGraph<br/>(backend.py)"]

    subgraph Graph["Supervisor, Guardrails & HITL Pipeline"]
        START((START)) --> S["supervisor<br/>(Guardrail + Constraints + Routing)"]
        S -->|blocked| GB["guardrail_blocked"] --> END((END))
        S -->|"allowed: dynamic subset"| F["flight_agent"]
        F -.->|"conditional skip"| H["hotel_agent"]
        H -.->|"conditional skip"| W["weather_agent"]
        W -.->|"conditional skip"| B["budget_agent"]
        B -.->|"conditional skip"| I["itinerary_agent"]
        I --> HITL["human_approval<br/>(LangGraph interrupt)"]
        HITL -->|"Command(resume)"| R["final_agent"] --> END
    end

    subgraph MCP["MCP Servers & External Tools"]
        F -.->|"REST + uvx aviationstack-mcp"| AV["AviationStack"]
        H -.->|"streamable_http"| TV["Tavily MCP"]
        W -.->|"stdio FastMCP"| OW["OpenWeather MCP"]
    end

    G --> Graph
    G <--> DB[("PostgreSQL<br/>PostgresSaver")]
```

*`supervisor` validates scope and dynamically routes only through the specialist nodes needed for the request while preserving the relative order `flight_agent → hotel_agent → weather_agent → budget_agent → itinerary_agent` (always ending specialist routing at `itinerary_agent` before pausing at `human_approval`).*

---

## MCP Tool Servers

`mcp_client.py` configures a `MultiServerMCPClient` where each server initializes independently so an issue in one provider does not block the others:

| Server Key | Transport | Command / Endpoint | Tools Used | Purpose |
| --- | --- | --- | --- | --- |
| `tavily` | `streamable_http` | `https://mcp.tavily.com/mcp/?tavilyApiKey=...` | `tavily_search` | Web-verified hotel & stay search (`max_results=5`) |
| `aviationstack` | `stdio` | `uvx aviationstack-mcp` | `flight_arrival_departure_schedule` | Airport departure/arrival board fallback for `flight_agent` |
| `weather` | `stdio` | `<python> custom_weather_mcp_server.py` | `get_current_weather`, `get_forecast` | Live OpenWeather conditions & next 5 three-hour forecast slots |

> `custom_weather_mcp_server.py` is automatically launched over `stdio` by `mcp_client.py` using the active Python interpreter (`sys.executable`)—no separate background process needs to be started manually.

---

## Project Structure

```text
-TripMate-AI---LangGraph-Multi-Agent-Travel-Planner/
├── app.py                        # FastAPI app (/, /api/travel, /api/travel/resume, /health, /favicon.ico)
├── backend.py                    # LangGraph StateGraph, Supervisor, Guardrail, HITL interrupt, PostgresSaver
├── mcp_client.py                 # MultiServerMCPClient (Tavily HTTP, AviationStack uvx, Weather stdio) + get_all_tools()
├── custom_weather_mcp_server.py  # Local FastMCP server wrapping OpenWeather current & 3-hour forecast APIs
├── test.py                       # Interactive CLI runner with guardrail check and HITL approval/revision prompt
├── tools/
│   ├── __init__.py
│   ├── flight_tool.py            # AviationStack REST lookup & city/country → IATA resolver
│   └── tavily_tool.py            # Legacy standalone Tavily helper (superseded by Tavily MCP in mcp_client.py)
├── templates/
│   └── index.html                # Single-page Jinja2 template (Home, Loading, Results, HITL Gate, Saved Drawer)
├── static/
│   ├── style.css                 # Editorial design system styles & responsive/print rules
│   ├── script.js                 # UI state, API client, response parsers, markdown renderer, localStorage
│   └── images/                   # Local destination photography (image_1.png – image_7.png)
├── excalidraw/
│   ├── demo.excalidraw
│   ├── diagram.excalidraw
│   └── mcp_demo.excalidraw
├── Dockerfile                    # Production container build (python:3.11-slim, uv + pip, port 8000)
├── .dockerignore                 # Excludes .env, .git, .venv, __pycache__, *.pyc, excalidraw/
├── requirements.txt              # Pinned Python dependencies
└── README.md
```

---

## Tech Stack

- **Backend**: Python 3.11+, FastAPI, Uvicorn, Jinja2
- **Agent Orchestration**: LangGraph (`StateGraph`, `interrupt`, `Command`), LangChain Core, `langchain-groq`
- **MCP Integration**: `mcp` (`FastMCP`), `langchain-mcp-adapters` (`MultiServerMCPClient`), `uv` / `uvx`
- **Memory / Database**: PostgreSQL (`psycopg`, `psycopg_pool`, `langgraph-checkpoint-postgres`)
- **External APIs & Data**: Groq (`openai/gpt-oss-120b`), AviationStack, Tavily, OpenWeather, `airportsdata`, `pycountry`, `certifi`
- **Frontend**: Vanilla HTML5, CSS3 (custom design tokens), JavaScript (zero runtime build step)
- **Containerization**: Docker

---

## Prerequisites

- **Python 3.11+** (or Docker)
- **`uv` / `uvx`** (required at runtime for the `aviationstack-mcp` stdio fallback; pre-installed in the Docker image)
- **PostgreSQL database** (for example, Render PostgreSQL or a local/hosted Postgres instance)
- **API keys for:**
  - **Groq** (`GROQ_API_KEY`)
  - **AviationStack** (`AVIATIONSTACK_API_KEY`)
  - **Tavily** (`TAVILY_API_KEY`)
  - **OpenWeather** (`OPENWEATHER_API_KEY`)

---

## Environment Variables

Create a `.env` file in the project root:

```env
GROQ_API_KEY=your_groq_api_key
DATABASE_URL=postgresql://user:password@host:5432/dbname
AVIATIONSTACK_API_KEY=your_aviationstack_api_key
TAVILY_API_KEY=your_tavily_api_key
OPENWEATHER_API_KEY=your_openweather_api_key

# Optional: fallback departure airport IATA code when only a destination is given
DEFAULT_ORIGIN_IATA=DEL
```

| Variable | Required | Description |
| --- | --- | --- |
| `GROQ_API_KEY` | Yes | API key for Groq (`ChatGroq` using `openai/gpt-oss-120b`). Validated on startup. |
| `DATABASE_URL` | Yes | PostgreSQL connection string for LangGraph `PostgresSaver`. Validated on startup; `sslmode=require` is appended automatically if omitted. |
| `AVIATIONSTACK_API_KEY` | Yes (for flights) | API key for live flight lookups in `tools/flight_tool.py` and mapped internally to `AVIATION_STACK_API_KEY` for `aviationstack-mcp`. |
| `TAVILY_API_KEY` | Yes (for hotels) | API key for web-verified hotel search via Tavily MCP. |
| `OPENWEATHER_API_KEY` | Yes (for weather) | API key for `custom_weather_mcp_server.py`. |
| `DEFAULT_ORIGIN_IATA` | No | Default origin airport code (e.g., `DEL`, `DAC`) when a prompt mentions only a destination. Defaults to empty (`""`). |
| `GROQ_MODEL` | No | Optional model override used by `mcp_client.py` helper `extract_destination` (defaults to `openai/gpt-oss-120b`). |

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

3. **Install dependencies (and `uv` if not already installed):**

   ```bash
   pip install -r requirements.txt
   pip install uv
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

### CLI & Diagnostic Scripts

Run the full multi-agent workflow interactively in the terminal (including guardrail check, selected agents, draft itinerary preview, and HITL approve/revise prompts):

```bash
python test.py
```

Test only the AviationStack flight tool and IATA route parser:

```bash
python tools/flight_tool.py
```

Inspect connected MCP tools across `tavily`, `aviationstack`, and `weather`:

```bash
python -c "import asyncio, mcp_client; asyncio.run(mcp_client.get_all_tools())"
```

---

## Docker

`.dockerignore` already excludes `.env`, `.git`, `.venv`, `__pycache__/`, `*.pyc`, and `excalidraw/` from the build context.

Build the image:

```bash
docker build -t tripmate-ai .
```

Run the container with your `.env` file:

```bash
docker run --rm -p 8000:8000 --env-file .env tripmate-ai
```

Then open [http://localhost:8000](http://localhost:8000).

---

## API Reference

### `GET /`
Serves the TripMate web application (`templates/index.html`).

### `POST /api/travel`
Runs the multi-agent travel planner (`supervisor` → selected specialist agents → `itinerary_agent`) and pauses at the Human-in-the-Loop approval gate (`requires_approval: true`), or returns immediately if blocked by the input guardrail (`guardrail_allowed: false`).

**Request Body:**

```json
{
  "message": "Plan a 7-day trip from Delhi to Kyoto with a balanced budget.",
  "thread_id": null
}
```

Pass an existing `thread_id` in follow-up calls to refine a conversation backed by PostgreSQL checkpoints.

**Success Response — HITL Draft Ready (`200 OK`):**

```json
{
  "success": true,
  "thread_id": "user_...",
  "answer": "### Day 1: ...",
  "requires_approval": true,
  "approval_request": "Please review the generated draft itinerary. Approve it to create the final polished plan, or provide feedback for revision.",
  "guardrail_allowed": true,
  "guardrail_reason": "",
  "selected_agents": ["flight_agent", "hotel_agent", "weather_agent", "budget_agent", "itinerary_agent"],
  "trip_constraints": {
    "destination": "Kyoto",
    "origin": "Delhi",
    "duration": "7 days",
    "budget": "Balanced",
    "travel_style": "",
    "special_preferences": []
  },
  "supervisor_reasoning": "...",
  "flight_results": "...",
  "hotel_results": "...",
  "weather_results": "...",
  "budget_results": "...",
  "itinerary": "...",
  "approved": false,
  "human_feedback": "",
  "llm_calls": 4
}
```

**Success Response — Guardrail Blocked (`200 OK`):**

```json
{
  "success": true,
  "thread_id": "user_...",
  "answer": "TripMate AI can only help with travel-planning requests...",
  "requires_approval": false,
  "guardrail_allowed": false,
  "guardrail_reason": "TripMate AI can only help with travel-planning requests...",
  "selected_agents": []
}
```

### `POST /api/travel/resume`
Resumes a paused LangGraph thread after user approval or revision feedback to generate the 7-section final travel brief. Returns the same response schema as `/api/travel` with `requires_approval: false` and the finalized Markdown brief in `answer`.

**Request Body:**

```json
{
  "thread_id": "user_...",
  "approved": true,
  "feedback": ""
}
```

Set `"approved": false` and provide `"feedback"` to have `final_agent` revise the plan according to your notes.

**Error Responses (both `/api/travel` and `/api/travel/resume`):**
- `400 Bad Request` — Empty `message` on `/api/travel` or missing `thread_id` on `/api/travel/resume` (`{ "success": false, "error": "..." }`).
- `500 Internal Server Error` — Runtime or upstream API error (`{ "success": false, "error": "<details>" }`).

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
- **AviationStack MCP fallback fails locally (`uvx` not found):** Ensure `uv` is installed (`pip install uv` or standalone installer) so `uvx aviationstack-mcp` can be launched by `mcp_client.py`.
- **No live flight data found:** AviationStack returns live/active/scheduled flights for the moment of the request and may return empty results for quiet routes or certain airport pairs. The UI displays the notice while continuing to assemble hotels, weather, budget, and the itinerary.
- **Groq `429` / rate-limit errors:** `_llm_invoke` in `backend.py` automatically retries up to 3 times with backoff. If limits persist, wait briefly before retrying or reduce request frequency.
- **Image mapping note:** The pre-bundled images in `static/images/` map as `image_1.png` (Kyoto), `image_2.png` (Tokyo), `image_3.png` (Bangkok), `image_4.png` (Istanbul), `image_5.png` (Dubai), `image_6.png` (Singapore), and `image_7.png` (Paris).
