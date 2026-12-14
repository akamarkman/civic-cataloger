import type { Portal } from "./types";

/**
 * The cities this server knows. Adding a city is one entry here, as long as it runs
 * one of the supported platforms.
 */
export const PORTALS: Portal[] = [
  {
    city: "palo-alto",
    name: "Palo Alto, CA",
    platform: "junar",
    homepage: "https://data.paloalto.gov/home",
    endpoint: "https://data.paloalto.gov",
    placeName: "Palo Alto (Calif.)",
    notes:
      "The city's main portal. Its documented data API address (api.data.paloalto.gov) no longer resolves, so tables are read the way the portal's own pages read them.",
  },
  {
    city: "palo-alto-gis",
    name: "Palo Alto, CA (map data)",
    platform: "arcgis",
    homepage: "https://opengis.cityofpaloalto.org/OpenGisData/",
    endpoint: "evmyRZRrsopdeog7",
    placeName: "Palo Alto (Calif.)",
    notes: "The city's map layers on ArcGIS Online, most without descriptions.",
  },
  {
    city: "san-francisco",
    name: "San Francisco, CA",
    platform: "socrata",
    homepage: "https://data.sf.gov",
    endpoint: "data.sf.gov",
    placeName: "San Francisco (Calif.)",
  },
  {
    city: "san-jose",
    name: "San Jose, CA",
    platform: "ckan",
    homepage: "https://data.sanjoseca.gov",
    endpoint: "https://data.sanjoseca.gov",
    placeName: "San Jose (Calif.)",
  },
];

export function getPortal(city: string): Portal {
  const portal = PORTALS.find((p) => p.city === city);
  if (!portal) {
    throw new Error(`Unknown city "${city}". Known cities: ${PORTALS.map((p) => p.city).join(", ")}`);
  }
  return portal;
}
