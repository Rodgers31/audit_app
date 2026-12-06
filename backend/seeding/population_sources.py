"""Literal World Bank Kenya indicators shared by native ingestion and health selection."""

WDI_BASE = "https://api.worldbank.org/v2/country/KEN/indicator"
WDI_POPULATION_FIELDS = {
    "total_population": "SP.POP.TOTL",
    "male_population": "SP.POP.TOTL.MA.IN",
    "female_population": "SP.POP.TOTL.FE.IN",
}
