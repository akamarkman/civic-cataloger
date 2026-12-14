import type { Portal } from "./types";

/**
 * The cities this server knows. Adding a city is one entry here, as long as it runs
 * one of the supported platforms.
 */
export const PORTALS: Portal[] = [
  {
    city: "palo-alto",
    name: "Palo Alto, CA",
    platform: "arcgis",
    homepage: "https://opengis.cityofpaloalto.org/OpenGisData/",
    endpoint: "evmyRZRrsopdeog7",
    placeName: "Palo Alto (Calif.)",
    notes:
      "The city's former Junar portal (data.cityofpaloalto.org) is offline. Its open data now lives as ArcGIS Online services, most without descriptions.",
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
