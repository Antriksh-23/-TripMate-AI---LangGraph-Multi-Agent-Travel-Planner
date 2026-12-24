import os
import certifi
from dotenv import load_dotenv

load_dotenv()
os.environ["SSL_CERT_FILE"] = certifi.where()
os.environ["REQUESTS_CA_BUNDLE"] = certifi.where()

from typing import Any, TypedDict, Annotated
import operator
import re
import time
import uuid
import asyncio
import json
import psycopg
from psycopg.rows import dict_row
from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.postgres import PostgresSaver
from langgraph.types import Command, interrupt
from langchain_core.messages import (
    AnyMessage,
    HumanMessage,
    AIMessage,
    SystemMessage,
)
from langchain_groq import ChatGroq


from mcp_client import (
    tavily_mcp_search,
    aviation_mcp_call,
    extract_destination,
    forecast_mcp_search,
    weather_mcp_search,
)
from tools.flight_tool import parse_route, search_flights


def get_database_url():
    database_url = os.getenv("DATABASE_URL")

    if not database_url:
        raise ValueError(
            "DATABASE_URL is missing. "
            "Please add your Render PostgreSQL External Database URL to .env"
        )

    if "sslmode=" not in database_url:
        separator = "&" if "?" in database_url else "?"
        database_url = f"{database_url}{separator}sslmode=require"

    return database_url


GROQ_API_KEY = os.getenv("GROQ_API_KEY")

if not GROQ_API_KEY:
    raise ValueError("GROQ_API_KEY is missing. Please add it to your .env file.")

# =========================
# LLM - original model kept
# =========================
llm = ChatGroq(
    model="openai/gpt-oss-120b",
    api_key=GROQ_API_KEY,
)

# =========================
# State - original fields kept, new control fields added
# =========================
class TravelState(TypedDict, total=False):
    messages: Annotated[list[AnyMessage], operator.add]
    user_query: str

    # Supervisor + guardrail state
    guardrail_allowed: bool
    guardrail_reason: str
    selected_agents: list[str]
    trip_constraints: dict[str, Any]
    supervisor_reasoning: str

    # Original specialist results
    flight_results: str
    hotel_results: str
    weather_results: str
    itinerary: str

    # New budget + HITL state
    budget_results: str
    approval_request: str
    approved: bool
    human_feedback: str
    final_response: str

    llm_calls: int


# =========================
# Shared helpers
# =========================
KNOWN_AGENTS = {
    "flight_agent",
    "hotel_agent",
    "weather_agent",
    "budget_agent",
    "itinerary_agent",
}

AGENT_ORDER = [
    "flight_agent",
    "hotel_agent",
    "weather_agent",
    "budget_agent",
    "itinerary_agent",
]


def _truncate(text: Any, max_chars: int = 1600) -> str:
    value = str(text or "").strip()
    if len(value) <= max_chars:
        return value
    return value[:max_chars].rsplit(" ", 1)[0] + "\n...[truncated]"


def _llm_invoke(messages: list[AnyMessage], max_tokens: int | None = None):
    """Invoke Groq LLM with automatic retry on transient TPM rate limits."""
    bound_llm = llm.bind(max_tokens=max_tokens) if max_tokens else llm
    last_exc = None

    for attempt in range(3):
        try:
            return bound_llm.invoke(messages)
        except Exception as exc:
            last_exc = exc
            msg = str(exc).lower()
            is_rate_limit = "rate_limit_exceeded" in msg or "429" in msg
            if not is_rate_limit or attempt == 2:
                raise
            wait_match = re.search(r"try again in\s+([0-9.]+)s", msg)
            delay = min(float(wait_match.group(1)) + 1.0, 25.0) if wait_match else 12.0 * (attempt + 1)
            print(f"Groq rate limit hit, retrying in {delay:.1f}s...", flush=True)
            time.sleep(delay)

    raise last_exc


def _llm_text(system_prompt: str, user_prompt: str, max_tokens: int | None = None) -> str:
    response = _llm_invoke(
        [
            SystemMessage(content=system_prompt),
            HumanMessage(content=user_prompt),
        ],
        max_tokens=max_tokens,
    )
    return str(response.content)


def _json_from_llm(text: str) -> dict[str, Any]:
    """Extract the first complete JSON object returned by the model."""
    start = text.find("{")
    end = text.rfind("}")

    if start == -1 or end == -1 or end < start:
        raise ValueError("The model did not return a JSON object.")

    return json.loads(text[start : end + 1])


def _empty_constraints() -> dict[str, Any]:
    return {
        "destination": "",
        "origin": "",
        "duration": "",
        "budget": "",
        "travel_style": "",
        "special_preferences": [],
    }


# =========================
# Supervisor Agent + Input Guardrail
# =========================
def supervisor_agent(state: TravelState):
    query = state["user_query"]
    llm_calls = state.get("llm_calls", 0)

    combined_prompt = f"""
Validate whether the request belongs to travel planning/information and select only the specialist agents needed.
Valid travel requests include destinations, flights, hotels, weather, budgets, visas, transport, sightseeing, food, packing, or itineraries.
Block clearly unrelated requests or harmful/illegal instructions. Do not block valid travel requests merely because details are missing.

Available agents:
- flight_agent: flights, airports, airlines, routes, airfare, or booking advice
- hotel_agent: hotels, accommodation, neighborhoods, or places to stay
- weather_agent: weather, climate, season, forecast, or packing advice
- budget_agent: cost, affordability, price limits, or budget feasibility
- itinerary_agent: creates the integrated travel plan (always include when allowed=true)

Routing rule:
- For full trip-planning requests (e.g. "Plan a trip from X to Y"), include all 5 agents (`flight_agent`, `hotel_agent`, `weather_agent`, `budget_agent`, `itinerary_agent`).
- For narrow or single-topic requests (e.g. only asking about hotels, weather, or flights), select only the relevant agents plus `itinerary_agent`.

Return strict JSON only:
{{
  "allowed": true,
  "reason": "",
  "selected_agents": ["flight_agent", "hotel_agent", "weather_agent", "budget_agent", "itinerary_agent"],
  "trip_constraints": {{
    "destination": "",
    "origin": "",
    "duration": "",
    "budget": "",
    "travel_style": "",
    "special_preferences": []
  }},
  "reasoning": ""
}}

User request:
{query}
"""

    try:
        raw = _llm_text(
            "You are the guardrail and supervisor for a travel-planning app. Return strict JSON only.",
            combined_prompt,
            max_tokens=600,
        )
        parsed = _json_from_llm(raw)
        llm_calls += 1
        allowed = bool(parsed.get("allowed", True))
        guardrail_reason = str(parsed.get("reason", "")).strip()

        if not allowed:
            reason = guardrail_reason or (
                "TripMate AI can only help with travel-planning requests. "
                "Please ask about a destination, flight, hotel, weather, budget, or itinerary."
            )
            return {
                "guardrail_allowed": False,
                "guardrail_reason": reason,
                "selected_agents": [],
                "trip_constraints": _empty_constraints(),
                "supervisor_reasoning": reason,
                "final_response": reason,
                "messages": [AIMessage(content=f"Guardrail blocked request: {reason}")],
                "llm_calls": llm_calls,
            }

        requested_agents = parsed.get("selected_agents", [])
        selected_agents = [
            name for name in AGENT_ORDER
            if name in requested_agents and name in KNOWN_AGENTS
        ]
        if "itinerary_agent" not in selected_agents:
            selected_agents.append("itinerary_agent")

        constraints = _empty_constraints()
        parsed_constraints = parsed.get("trip_constraints", {})
        if isinstance(parsed_constraints, dict):
            constraints.update(parsed_constraints)

        reasoning = str(parsed.get("reasoning", "")).strip()
    except Exception as exc:
        print(f"Supervisor fallback used: {exc}")
        allowed = True
        guardrail_reason = "Supervisor fallback allowed the request."
        selected_agents = AGENT_ORDER.copy()
        constraints = _empty_constraints()
        reasoning = "Supervisor parsing failed, so the full travel workflow was selected as a safe fallback."

    return {
        "guardrail_allowed": allowed,
        "guardrail_reason": guardrail_reason,
        "selected_agents": selected_agents,
        "trip_constraints": constraints,
        "supervisor_reasoning": reasoning,
        "messages": [AIMessage(content="Supervisor created the agent plan.")],
        "llm_calls": llm_calls,
    }


# =========================
# Guardrail blocked response
# =========================
def guardrail_blocked_agent(state: TravelState):
    reason = state.get("final_response") or state.get("guardrail_reason") or (
        "This request was blocked by the travel input guardrail."
    )
    return {
        "final_response": reason,
        "messages": [AIMessage(content=reason)],
    }


# =========================
# Flight Agent - live route lookup + MCP schedule fallback
# =========================
FLIGHT_AGENT_PROMPT = """
You are a travel flight expert.

User Query:
{query}

Route Codes:
Origin: {dep_iata}, Destination: {arr_iata}

Live Airport Schedule Context:
{schedule_data}

Provide concise practical guidance covering:
1. Likely departure & arrival airports
2. Airlines typically serving this route (or connecting hubs)
3. Typical flight duration & approximate fare range (clearly marked as estimated)
4. Booking advice
"""


def flight_agent(state: TravelState):
    query = state["user_query"]
    constraints = state.get("trip_constraints") or {}
    llm_calls = state.get("llm_calls", 0)

    route_hint = query
    if constraints.get("origin") and constraints.get("destination"):
        route_hint = f"from {constraints['origin']} to {constraints['destination']}"

    dep_iata, arr_iata = parse_route(route_hint)
    if not dep_iata and not arr_iata:
        dep_iata, arr_iata = parse_route(query)

    # First try live route flight lookup (supported on AviationStack free tier)
    live_flights = search_flights(route_hint, limit=5)
    if live_flights.startswith("Live flights"):
        return {
            "flight_results": live_flights,
            "messages": [AIMessage(content="Live flight options retrieved.")],
            "llm_calls": llm_calls,
        }

    # Otherwise check AviationStack MCP departure/arrival board and synthesize concise guidance
    schedule_data = ""
    target_iata = dep_iata or arr_iata
    schedule_type = "departure" if dep_iata else "arrival"
    if target_iata:
        try:
            schedule_data = asyncio.run(
                aviation_mcp_call(
                    "flight_arrival_departure_schedule",
                    {
                        "airport_iata_code": target_iata,
                        "schedule_type": schedule_type,
                        "number_of_flights": 4,
                    },
                )
            )
        except Exception as exc:
            print(f"FLIGHT MCP SCHEDULE FALLBACK: {type(exc).__name__}: {exc}", flush=True)

    try:
        prompt = FLIGHT_AGENT_PROMPT.format(
            query=query,
            dep_iata=dep_iata or "Unknown",
            arr_iata=arr_iata or "Unknown",
            schedule_data=_truncate(schedule_data or live_flights, 1200),
        )
        flight_data = _llm_text(
            "You are an expert travel flight planner.",
            prompt,
            max_tokens=500,
        )
        llm_calls += 1
    except Exception as exc:
        flight_data = live_flights or f"Flight information unavailable: {exc}"

    return {
        "flight_results": flight_data,
        "messages": [AIMessage(content="Flight recommendations generated.")],
        "llm_calls": llm_calls,
    }


# =========================
# Hotel Agent - Tavily MCP search
# =========================
def hotel_agent(state: TravelState):
    constraints = state.get("trip_constraints") or {}
    dest = str(constraints.get("destination") or "").strip()
    budget = str(constraints.get("budget") or "").strip()

    if dest:
        query = f"best {budget} hotels in {dest}".strip()
    else:
        query = f"best hotels for {state['user_query']}"

    try:
        hotel_results = asyncio.run(tavily_mcp_search(query, max_results=5))
    except Exception as exc:
        print(
            f"HOTEL AGENT MCP ERROR: {type(exc).__name__}: {exc}",
            flush=True,
        )
        hotel_results = (
            "Live hotel search is temporarily unavailable. "
            "Provide general accommodation and neighborhood guidance based on "
            "the destination and clearly label it as non-live advice."
        )

    return {
        "hotel_results": hotel_results,
        "messages": [AIMessage(content="Hotel information processed.")],
    }


# =========================
# Weather Agent - OpenWeather MCP
# =========================
async def _fetch_weather_and_forecast(city: str):
    weather_data = await weather_mcp_search(city)
    forecast_data = await forecast_mcp_search(city)
    return weather_data, forecast_data


def weather_agent(state: TravelState):
    constraints = state.get("trip_constraints") or {}
    city = str(constraints.get("destination") or "").strip()
    llm_calls = state.get("llm_calls", 0)

    if not city:
        city = extract_destination(state["user_query"])
        llm_calls += 1

    try:
        weather_data, forecast_data = asyncio.run(
            _fetch_weather_and_forecast(city)
        )
        weather_results = (
            f"Current Weather:\n{weather_data}\n\nForecast:\n{forecast_data}"
        )
    except Exception as exc:
        print(
            f"WEATHER AGENT MCP ERROR: {type(exc).__name__}: {exc}",
            flush=True,
        )
        weather_results = (
            f"Live weather information for {city} is temporarily unavailable. "
            "Give general seasonal guidance and advise the traveler to verify "
            "the forecast before departure."
        )

    return {
        "weather_results": weather_results,
        "messages": [AIMessage(content="Weather information processed.")],
        "llm_calls": llm_calls,
    }


# =========================
# Budget Agent
# =========================
def budget_agent(state: TravelState):
    prompt = f"""
Analyze whether this trip is realistic for the user's budget.

User Query:
{state['user_query']}

Trip Constraints:
{state.get('trip_constraints', {})}

Flight Results:
{_truncate(state.get('flight_results', ''), 1200)}

Hotel Results:
{_truncate(state.get('hotel_results', ''), 1400)}

Weather Results:
{_truncate(state.get('weather_results', ''), 800)}

Return a concise Markdown table of estimated cost categories (with a Total row), budget risk areas, money-saving suggestions, and overall feasibility. Clearly label estimates as approximate when live prices are unavailable.
"""

    response = _llm_invoke(
        [
            SystemMessage(content="You are a practical travel budget analyst."),
            HumanMessage(content=prompt),
        ],
        max_tokens=700,
    )

    return {
        "budget_results": str(response.content),
        "messages": [AIMessage(content="Budget assessment generated.")],
        "llm_calls": state.get("llm_calls", 0) + 1,
    }


# =========================
# Itinerary Agent
# =========================
def itinerary_agent(state: TravelState):
    prompt = f"""
Create a practical, budget-aware day-by-day draft travel itinerary ready for human review.

User Query:
{state['user_query']}

Trip Constraints:
{state.get('trip_constraints', {})}

Flight Results:
{_truncate(state.get('flight_results', ''), 1100)}

Hotel Results:
{_truncate(state.get('hotel_results', ''), 1200)}

Weather Results:
{_truncate(state.get('weather_results', ''), 800)}

Budget Results:
{_truncate(state.get('budget_results', ''), 1000)}

Format each day clearly as `### Day 1: Title`, `### Day 2: Title`, etc., with Morning / Afternoon / Evening bullets.
"""

    response = _llm_invoke(
        [
            SystemMessage(content="You are an expert travel planner."),
            HumanMessage(content=prompt),
        ],
        max_tokens=1200,
    )

    approval_request = (
        "Please review the generated draft itinerary. Approve it to create the "
        "final polished plan, or provide feedback for revision."
    )

    return {
        "itinerary": str(response.content),
        "approval_request": approval_request,
        "messages": [AIMessage(content="Draft itinerary created for human review.")],
        "llm_calls": state.get("llm_calls", 0) + 1,
    }


# =========================
# Human-in-the-Loop approval
# =========================
def human_approval_agent(state: TravelState):
    # Do not wrap interrupt() in try/except. LangGraph uses it to pause execution.
    review = interrupt(
        {
            "question": "Do you approve this itinerary?",
            "draft_itinerary": state.get("itinerary", ""),
            "approval_request": state.get("approval_request", ""),
            "selected_agents": state.get("selected_agents", []),
            "supervisor_reasoning": state.get("supervisor_reasoning", ""),
            "expected_response": {
                "approved": True,
                "feedback": "Optional revision feedback",
            },
        }
    )

    approved = bool(review.get("approved", False))
    human_feedback = str(review.get("feedback", "")).strip()

    return {
        "approved": approved,
        "human_feedback": human_feedback,
        "messages": [AIMessage(content="Human approval step completed.")],
    }


# =========================
# Final Response Agent - original format kept, HITL feedback added
# =========================
def final_agent(state: TravelState):
    if state.get("approved", False):
        review_instruction = (
            "The user approved the draft. Preserve its decisions while polishing it."
        )
    else:
        review_instruction = f"""
The user requested a revision. Apply this feedback carefully:
{state.get('human_feedback', '') or 'Improve the draft before finalizing it.'}
"""

    final_prompt = f"""
Generate the final travel response for the user.

Human Review:
{review_instruction}

User Request:
{state['user_query']}

Supervisor Constraints:
{state.get('trip_constraints', {})}

Flights:
{_truncate(state.get('flight_results', ''), 1000)}

Hotels:
{_truncate(state.get('hotel_results', ''), 1100)}

Weather:
{_truncate(state.get('weather_results', ''), 700)}

Budget Analysis:
{_truncate(state.get('budget_results', ''), 1000)}

Draft Itinerary:
{_truncate(state.get('itinerary', ''), 1800)}

Format the final answer cleanly using these exact Markdown headings:
## 1. Trip Summary
## 2. Flight Information
## 3. Hotel Suggestions
## 4. Weather Information
## 5. Day-by-Day Itinerary
## 6. Estimated Budget
## 7. Final Recommendations

Important:
- Under Day-by-Day Itinerary, format each day as `### Day 1: Title`, `### Day 2: Title`, etc., with Morning / Afternoon / Evening items.
- Under Estimated Budget, include a Markdown table (`| Category | Estimated Cost |`) ending with a Total row.
- Mention when live flight ticket prices are unavailable.
- Include weather-based travel advice and incorporate any human revision feedback.
"""

    response = _llm_invoke(
        [
            SystemMessage(
                content="You are a professional AI travel booking assistant."
            ),
            HumanMessage(content=final_prompt),
        ],
        max_tokens=1600,
    )

    return {
        "final_response": str(response.content),
        "messages": [response],
        "llm_calls": state.get("llm_calls", 0) + 1,
    }


# =========================
# Dynamic Supervisor Routing
# =========================
ROUTE_MAP = {
    "guardrail_blocked": "guardrail_blocked",
    "flight_agent": "flight_agent",
    "hotel_agent": "hotel_agent",
    "weather_agent": "weather_agent",
    "budget_agent": "budget_agent",
    "itinerary_agent": "itinerary_agent",
}


def _selected_agents(state: TravelState) -> list[str]:
    selected = state.get("selected_agents", [])
    return [agent for agent in AGENT_ORDER if agent in selected]


def route_from_supervisor(state: TravelState) -> str:
    if not state.get("guardrail_allowed", True):
        return "guardrail_blocked"

    selected = _selected_agents(state)
    return selected[0] if selected else "itinerary_agent"


def route_after_agent(current_agent: str):
    def route(state: TravelState) -> str:
        selected = _selected_agents(state)
        current_index = AGENT_ORDER.index(current_agent)

        for next_agent in AGENT_ORDER[current_index + 1 :]:
            if next_agent in selected:
                return next_agent

        return "itinerary_agent"

    return route


# =========================
# Build Graph
# =========================
graph = StateGraph(TravelState)

graph.add_node("supervisor", supervisor_agent)
graph.add_node("guardrail_blocked", guardrail_blocked_agent)
graph.add_node("flight_agent", flight_agent)
graph.add_node("hotel_agent", hotel_agent)
graph.add_node("weather_agent", weather_agent)
graph.add_node("budget_agent", budget_agent)
graph.add_node("itinerary_agent", itinerary_agent)
graph.add_node("human_approval", human_approval_agent)
graph.add_node("final_agent", final_agent)

graph.add_edge(START, "supervisor")
graph.add_conditional_edges("supervisor", route_from_supervisor, ROUTE_MAP)

graph.add_conditional_edges(
    "flight_agent", route_after_agent("flight_agent"), ROUTE_MAP
)
graph.add_conditional_edges(
    "hotel_agent", route_after_agent("hotel_agent"), ROUTE_MAP
)
graph.add_conditional_edges(
    "weather_agent", route_after_agent("weather_agent"), ROUTE_MAP
)
graph.add_conditional_edges(
    "budget_agent", route_after_agent("budget_agent"), ROUTE_MAP
)

graph.add_edge("itinerary_agent", "human_approval")
graph.add_edge("human_approval", "final_agent")
graph.add_edge("final_agent", END)
graph.add_edge("guardrail_blocked", END)

# =========================
# PostgreSQL Checkpointer - original persistence kept
# =========================
DATABASE_URL = get_database_url()
_conn = psycopg.connect(
    DATABASE_URL,
    autocommit=True,
    row_factory=dict_row,
)
checkpointer = PostgresSaver(_conn)
checkpointer.setup()

travel_graph = graph.compile(checkpointer=checkpointer)


# =========================
# FastAPI-facing helpers
# =========================
def _interrupt_payload(result: dict[str, Any]) -> dict[str, Any] | None:
    interrupts = result.get("__interrupt__", [])
    if not interrupts:
        return None

    first_interrupt = interrupts[0]
    payload = getattr(first_interrupt, "value", first_interrupt)
    return payload if isinstance(payload, dict) else {"value": payload}


def _serialize_result(
    result: dict[str, Any],
    thread_id: str,
) -> dict[str, Any]:
    messages = result.get("messages", [])
    last_message = messages[-1].content if messages else ""
    answer = result.get("final_response") or last_message
    interrupt_payload = _interrupt_payload(result)

    if interrupt_payload:
        answer = interrupt_payload.get("draft_itinerary") or result.get(
            "itinerary", ""
        )

    return {
        "thread_id": thread_id,
        "answer": answer,
        "requires_approval": interrupt_payload is not None,
        "approval_request": (
            interrupt_payload.get("approval_request", "")
            if interrupt_payload
            else result.get("approval_request", "")
        ),
        "flight_results": result.get("flight_results", ""),
        "hotel_results": result.get("hotel_results", ""),
        "weather_results": result.get("weather_results", ""),
        "budget_results": result.get("budget_results", ""),
        "itinerary": (
            interrupt_payload.get("draft_itinerary", "")
            if interrupt_payload
            else result.get("itinerary", "")
        ),
        "selected_agents": result.get("selected_agents", []),
        "trip_constraints": result.get("trip_constraints", {}),
        "supervisor_reasoning": result.get("supervisor_reasoning", ""),
        "guardrail_allowed": result.get("guardrail_allowed", True),
        "guardrail_reason": result.get("guardrail_reason", ""),
        "approved": result.get("approved"),
        "human_feedback": result.get("human_feedback", ""),
        "llm_calls": result.get("llm_calls", 0),
    }


def run_travel_agent(user_input: str, thread_id: str | None = None):
    """Start a new travel-planning run and pause at human approval."""
    if not thread_id:
        thread_id = f"user_{uuid.uuid4().hex}"

    config = {"configurable": {"thread_id": thread_id}}

    result = travel_graph.invoke(
        {
            "messages": [HumanMessage(content=user_input)],
            "user_query": user_input,
            "guardrail_allowed": True,
            "guardrail_reason": "",
            "selected_agents": [],
            "trip_constraints": _empty_constraints(),
            "supervisor_reasoning": "",
            "flight_results": "",
            "hotel_results": "",
            "weather_results": "",
            "budget_results": "",
            "itinerary": "",
            "approval_request": "",
            "approved": False,
            "human_feedback": "",
            "final_response": "",
            "llm_calls": 0,
        },
        config=config,
    )

    return _serialize_result(result, thread_id)


def resume_travel_agent(
    thread_id: str,
    approved: bool,
    feedback: str = "",
):
    """Resume the paused LangGraph thread after human review."""
    if not thread_id:
        raise ValueError("thread_id is required to resume a travel plan.")

    config = {"configurable": {"thread_id": thread_id}}
    result = travel_graph.invoke(
        Command(
            resume={
                "approved": approved,
                "feedback": feedback.strip(),
            }
        ),
        config=config,
    )

    return _serialize_result(result, thread_id)