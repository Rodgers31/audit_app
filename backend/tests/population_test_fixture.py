"""Publisher-shaped responses for the bounded population client."""

import httpx


def wdi_response(
    request, values, *, release="2026-07-13", country="KEN", indicator=None
):
    observed_indicator = indicator or request.url.path.rsplit("/", 1)[-1]
    rows = [
        {
            "indicator": {"id": observed_indicator},
            "country": {"id": "KE"},
            "countryiso3code": country,
            "date": year,
            "value": value,
            "unit": "",
            "obs_status": "",
            "decimal": 0,
        }
        for year, value in values.items()
    ]
    return httpx.Response(
        200,
        json=[
            {
                "page": 1,
                "pages": 1,
                "total": len(rows),
                "sourceid": "2",
                "lastupdated": release,
            },
            rows,
        ],
        request=request,
    )
