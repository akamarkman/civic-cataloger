import type { Portal } from "./types";

/**
 * The cities this server knows. Adding a city is one entry here, as long as it runs
 * one of the supported platforms.
 */
export const PORTALS: Portal[] = [
  {
    city: "palo-alto",
    name: "Palo Alto, CA",
    place: "palo-alto",
    sourceLabel: "City data portal",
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
    place: "palo-alto",
    sourceLabel: "City map layers",
    platform: "arcgis",
    homepage: "https://opengis.cityofpaloalto.org/OpenGisData/",
    endpoint: "evmyRZRrsopdeog7",
    placeName: "Palo Alto (Calif.)",
    notes: "The city's map layers on ArcGIS Online, most without descriptions.",
  },
  {
    city: "san-francisco",
    name: "San Francisco, CA",
    place: "san-francisco",
    sourceLabel: "DataSF portal",
    platform: "socrata",
    homepage: "https://data.sf.gov",
    endpoint: "data.sf.gov",
    placeName: "San Francisco (Calif.)",
  },
  {
    city: "san-jose",
    name: "San Jose, CA",
    place: "san-jose",
    sourceLabel: "City data portal",
    platform: "ckan",
    homepage: "https://data.sanjoseca.gov",
    endpoint: "https://data.sanjoseca.gov",
    placeName: "San Jose (Calif.)",
  },
];

export interface Place {
  key: string;
  name: string;
  sources: Portal[];
}

/** Cities, each with every source it publishes through. */
export const PLACES: Place[] = [...new Set(PORTALS.map((p) => p.place))].map((key) => {
  const sources = PORTALS.filter((p) => p.place === key);
  return { key, name: sources[0].name.replace(/\s*\(.*\)$/, ""), sources };
});

/** Extra names for single sources, where a source's own slug is also its city's name. */
const SOURCE_ALIASES: Record<string, string> = { "palo-alto-portal": "palo-alto" };

/** Words a user or AI might pass for a city that is not quite its slug: "Palo Alto", "SF", "san jose". */
function normalise(key: string): string {
  const k = key.trim().toLowerCase().replace(/[,]+.*$/, "").replace(/[\s_]+/g, "-").replace(/é/g, "e");
  return ({ sf: "san-francisco", "san-fran": "san-francisco" } as Record<string, string>)[k] ?? k;
}

/**
 * The sources a city name covers. A city ("palo-alto") covers every source it publishes
 * through; a source slug ("palo-alto-gis", "palo-alto-portal") covers just that one.
 */
export function sourcesFor(key: string): Portal[] {
  const k = normalise(key);
  if (SOURCE_ALIASES[k]) return [getPortal(SOURCE_ALIASES[k])];
  const place = PLACES.find((p) => p.key === k);
  if (place) return place.sources;
  return [getPortal(k)];
}

/** The name to show for one source: its alias when its own slug is also its city's name. */
export function sourceName(city: string): string {
  return Object.entries(SOURCE_ALIASES).find(([, target]) => target === city)?.[0] ?? city;
}

/** Every name a tool accepts for a city or a source. */
export function cityNames(): string[] {
  return [...PLACES.map((p) => p.key), ...PORTALS.filter((p) => !PLACES.some((pl) => pl.key === p.city)).map((p) => p.city), ...Object.keys(SOURCE_ALIASES)];
}

export function getPortal(city: string): Portal {
  const portal = PORTALS.find((p) => p.city === city);
  if (!portal) {
    throw new Error(`Unknown city "${city}". Use one of: ${cityNames().join(", ")}.`);
  }
  return portal;
}
