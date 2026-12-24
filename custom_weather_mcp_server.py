from mcp.server.fastmcp import FastMCP
import requests
import os 
from dotenv import load_dotenv

load_dotenv()

mcp = FastMCP("Weather MCP Server")


OPENWEATHER_API_KEY = os.getenv("OPENWEATHER_API_KEY")


@mcp.tool()
def get_current_weather(city: str):
    """Fetch current weather conditions for a city via OpenWeather."""
    if not OPENWEATHER_API_KEY:
        return {"error": "OPENWEATHER_API_KEY is missing."}

    try:
        response = requests.get(
            "https://api.openweathermap.org/data/2.5/weather",
            params={
                "q": city,
                "appid": OPENWEATHER_API_KEY,
                "units": "metric",
            },
            timeout=15,
        )
        data = response.json()
    except (requests.RequestException, ValueError) as exc:
        return {"error": f"Weather API request failed: {exc}"}

    if response.status_code != 200:
        return data

    weather_list = data.get("weather") or [{}]
    main = data.get("main") or {}
    wind = data.get("wind") or {}

    return {
        "city": data.get("name", city),
        "temperature_c": main.get("temp"),
        "feels_like_c": main.get("feels_like"),
        "humidity": main.get("humidity"),
        "condition": weather_list[0].get("description", ""),
        "wind_speed": wind.get("speed"),
    }


@mcp.tool()
def get_forecast(city: str):
    """Fetch upcoming 3-hour interval forecast entries for a city via OpenWeather."""
    if not OPENWEATHER_API_KEY:
        return {"error": "OPENWEATHER_API_KEY is missing."}

    url = "https://api.openweathermap.org/data/2.5/forecast"
    params = {
        "q": city,
        "appid": OPENWEATHER_API_KEY,
        "units": "metric",
    }

    try:
        response = requests.get(url, params=params, timeout=15)
        data = response.json()
    except (requests.RequestException, ValueError) as exc:
        return {"error": f"Forecast API request failed: {exc}"}

    if response.status_code != 200:
        return data

    forecast = []
    # Return first 5 forecast entries
    for item in data.get("list", [])[:5]:
        weather_list = item.get("weather") or [{}]
        main = item.get("main") or {}
        forecast.append(
            {
                "datetime": item.get("dt_txt", ""),
                "temperature": main.get("temp"),
                "weather": weather_list[0].get("description", ""),
            }
        )

    return {
        "city": (data.get("city") or {}).get("name", city),
        "forecast": forecast,
    }




if __name__ == "__main__":
    mcp.run()