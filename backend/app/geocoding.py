import asyncio
import time

import httpx

from app.config import settings


_request_lock = asyncio.Lock()
_last_request_at = 0.0
_address_cache: dict[tuple[float, float], str | None] = {}


def _format_address(address: dict, display_name: str | None = None) -> str | None:
    street = next((address[key] for key in (
        "road", "residential", "pedestrian", "living_street", "service", "footway",
        "path", "cycleway", "track", "unclassified", "tertiary", "secondary", "primary",
    ) if address.get(key)), None)
    locality = next((address[key] for key in (
        "neighbourhood", "suburb", "quarter", "locality", "hamlet", "village", "town", "city_district",
    ) if address.get(key)), None)
    city = next((address[key] for key in (
        "city", "municipality", "district", "state_district",
    ) if address.get(key)), None)

    parts = []
    for part in (street, locality, city):
        if part and part.casefold() not in {existing.casefold() for existing in parts}:
            parts.append(part)
    if parts:
        return ", ".join(parts)
    if display_name:
        parts = [part.strip() for part in display_name.split(",") if part.strip()]
        return ", ".join(parts[:3]) or None
    return None


async def reverse_geocode(latitude: float, longitude: float) -> str | None:
    """Resolve coordinates to the nearest mapped street/locality, if available."""
    global _last_request_at

    cache_key = (round(latitude, 5), round(longitude, 5))
    if cache_key in _address_cache:
        return _address_cache[cache_key]

    # The public Nominatim service asks clients to stay at or below one request
    # per second. Reports are infrequent, and this serializes bursts per process.
    async with _request_lock:
        if cache_key in _address_cache:
            return _address_cache[cache_key]
        delay = 1.0 - (time.monotonic() - _last_request_at)
        if delay > 0:
            await asyncio.sleep(delay)
        address_name = None
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(5.0, connect=2.0),
                headers={"User-Agent": "RoadkindPotholeReporting/1.0"},
            ) as client:
                response = await client.get(
                    settings.nominatim_url,
                    params={
                        "format": "jsonv2",
                        "lat": latitude,
                        "lon": longitude,
                        "zoom": 18,
                        "addressdetails": 1,
                    },
                )
                response.raise_for_status()
                result = response.json()
                address_name = _format_address(result.get("address") or {}, result.get("display_name"))
        except (httpx.HTTPError, ValueError):
            # Reporting should still work if the geocoding service is unavailable.
            address_name = None
        finally:
            _last_request_at = time.monotonic()

        _address_cache[cache_key] = address_name
        if len(_address_cache) > 500:
            _address_cache.pop(next(iter(_address_cache)))
        return address_name
