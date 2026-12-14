import type { Portal } from "./types";

type Kind = Portal["kind"];

function socrata(city: string, place: string, name: string, kind: Kind, domain: string, placeName: string, sourceLabel = "Open data portal", notes?: string): Portal {
  return { city, place, name, kind, sourceLabel, platform: "socrata", homepage: `https://${domain}`, endpoint: domain, placeName, notes };
}

function arcgis(city: string, place: string, name: string, kind: Kind, orgId: string, homepage: string, placeName: string, sourceLabel = "Open data hub (map layers)", notes?: string): Portal {
  return { city, place, name, kind, sourceLabel, platform: "arcgis", homepage, endpoint: orgId, placeName, notes };
}

/**
 * Every San Francisco Bay Area city and county found publishing open data on a platform
 * this server reads (checked 2026-12-14), plus the regional agency. Adding a place is one
 * entry here. A place with several sources lists each; tools accept the place's key for
 * all of them. Cities with no public portal are not listed.
 */
export const PORTALS: Portal[] = [
  {
    city: "palo-alto",
    place: "palo-alto",
    name: "Palo Alto, CA",
    kind: "city",
    sourceLabel: "City data portal",
    platform: "junar",
    homepage: "https://data.paloalto.gov/home",
    endpoint: "https://data.paloalto.gov",
    placeName: "Palo Alto (Calif.)",
    notes:
      "The city's main portal. Its documented data API address (api.data.paloalto.gov) no longer resolves, so tables are read the way the portal's own pages read them.",
  },
  arcgis("palo-alto-gis", "palo-alto", "Palo Alto, CA (map data)", "city", "evmyRZRrsopdeog7", "https://opengis.cityofpaloalto.org/OpenGisData/", "Palo Alto (Calif.)", "City map layers", "The city's map layers on ArcGIS Online, most without descriptions."),
  socrata("san-francisco", "san-francisco", "San Francisco, CA", "city", "data.sf.gov", "San Francisco (Calif.)", "DataSF portal"),
  { city: "san-jose", place: "san-jose", name: "San Jose, CA", kind: "city", sourceLabel: "City data portal", platform: "ckan", homepage: "https://data.sanjoseca.gov", endpoint: "https://data.sanjoseca.gov", placeName: "San Jose (Calif.)" },

  // Cities
  socrata("oakland", "oakland", "Oakland, CA", "city", "data.oaklandca.gov", "Oakland (Calif.)"),
  socrata("berkeley", "berkeley", "Berkeley, CA", "city", "data.cityofberkeley.info", "Berkeley (Calif.)"),
  arcgis("berkeley-gis", "berkeley", "Berkeley, CA (map data)", "city", "IYiCpZoSIq9lAxi8", "https://city-of-berkeley.hub.arcgis.com", "Berkeley (Calif.)", "City map layers"),
  socrata("richmond", "richmond", "Richmond, CA", "city", "www.transparentrichmond.org", "Richmond (Calif.)", "Transparent Richmond portal"),
  arcgis("belmont", "belmont", "Belmont, CA", "city", "yj9NEYUuOce5iBjA", "https://open-belmontca.opendata.arcgis.com", "Belmont (Calif.)"),
  arcgis("benicia", "benicia", "Benicia, CA", "city", "eclQh1J6mUFYeV4m", "https://gis-benicia1.hub.arcgis.com", "Benicia (Calif.)"),
  arcgis("dublin", "dublin", "Dublin, CA", "city", "YduA3dd0porqlP5K", "https://gis-dublinca.opendata.arcgis.com", "Dublin (Calif.)"),
  arcgis("fairfield", "fairfield", "Fairfield, CA", "city", "A14KNJpxNyBTu19J", "https://data-fairfield.hub.arcgis.com", "Fairfield (Calif.)"),
  arcgis("fremont", "fremont", "Fremont, CA", "city", "AVso4yDITKsybTJg", "https://fremont-ca-open-data-cofgis.hub.arcgis.com", "Fremont (Calif.)"),
  arcgis("gilroy", "gilroy", "Gilroy, CA", "city", "n7NW5ijV4dJUmrID", "https://welcome-to-gilroys-gis-data-hub-cityofgilroy.hub.arcgis.com", "Gilroy (Calif.)"),
  arcgis("hayward", "hayward", "Hayward, CA", "city", "VRO5V8PH7DzSE6AU", "https://opendata.hayward-ca.gov", "Hayward (Calif.)"),
  arcgis("livermore", "livermore", "Livermore, CA", "city", "BJisQXdgVScP0JMy", "https://gisopendata.livermoreca.gov", "Livermore (Calif.)"),
  arcgis("menlo-park", "menlo-park", "Menlo Park, CA", "city", "uRrQ0O3z2aaiIWYU", "https://data.menlopark.gov", "Menlo Park (Calif.)"),
  arcgis("milpitas", "milpitas", "Milpitas, CA", "city", "OPmRdssd8jj0bT5H", "https://milpitas-gis-milpitas.hub.arcgis.com", "Milpitas (Calif.)"),
  arcgis("moraga", "moraga", "Moraga, CA", "city", "xLuiwIVVBKkNT0vQ", "https://gis-MoragaTown.opendata.arcgis.com", "Moraga (Calif.)"),
  arcgis("mountain-view", "mountain-view", "Mountain View, CA", "city", "Ps0xUhK5N3PQT26Q", "https://data-mountainview.opendata.arcgis.com", "Mountain View (Calif.)"),
  arcgis("petaluma", "petaluma", "Petaluma, CA", "city", "KHsKN8XpwKs0HwZg", "https://open-data-petaluma.hub.arcgis.com", "Petaluma (Calif.)"),
  arcgis("pittsburg", "pittsburg", "Pittsburg, CA", "city", "X3LnFc9yy269fH43", "https://gisdata-cityofpittsburg.opendata.arcgis.com", "Pittsburg (Calif.)"),
  arcgis("pleasant-hill", "pleasant-hill", "Pleasant Hill, CA", "city", "XbzAj96XFjVnq4ZS", "https://pleasant-hill-spatial-data-MapPleasantHill.hub.arcgis.com", "Pleasant Hill (Calif.)"),
  arcgis("redwood-city", "redwood-city", "Redwood City, CA", "city", "Uh0ljpjBCHfLDhav", "https://redwood-city-gis-public-portal-RWC.hub.arcgis.com", "Redwood City (Calif.)"),
  arcgis("santa-rosa", "santa-rosa", "Santa Rosa, CA", "city", "BhTdzxiJkq4oXsPh", "https://data-SantaRosa.opendata.arcgis.com", "Santa Rosa (Calif.)"),
  arcgis("vacaville", "vacaville", "Vacaville, CA", "city", "ceLnGXX8aWBjc5h0", "https://gis-cov.hub.arcgis.com", "Vacaville (Calif.)"),
  arcgis("vallejo", "vallejo", "Vallejo, CA", "city", "MyTOuXKXZoizwPz9", "https://vallejo-open-data-COVIT.hub.arcgis.com", "Vallejo (Calif.)"),

  // Counties
  arcgis("alameda-county", "alameda-county", "Alameda County, CA", "county", "ROBnTHSNjoZ2Wm1P", "https://data.acgov.org", "Alameda County (Calif.)"),
  arcgis("contra-costa-county", "contra-costa-county", "Contra Costa County, CA", "county", "42Dx6OWonqK9LoEE", "https://contra-costa-gis-cocogis.hub.arcgis.com", "Contra Costa County (Calif.)"),
  socrata("marin-county", "marin-county", "Marin County, CA", "county", "data.marincounty.gov", "Marin County (Calif.)"),
  arcgis("marin-county-gis", "marin-county", "Marin County, CA (map data)", "county", "T8eS7sop5hLmgRRH", "https://gisopendata.marincounty.gov", "Marin County (Calif.)", "County map layers"),
  socrata("napa-county", "napa-county", "Napa County, CA", "county", "data.napacounty.gov", "Napa County (Calif.)"),
  arcgis("napa-county-gis", "napa-county", "Napa County, CA (map data)", "county", "Ko5rxt00spOfjMqj", "https://gisdata.napacounty.gov", "Napa County (Calif.)", "County map layers"),
  socrata("san-mateo-county", "san-mateo-county", "San Mateo County, CA", "county", "data.smcgov.org", "San Mateo County (Calif.)"),
  arcgis("san-mateo-county-gis", "san-mateo-county", "San Mateo County, CA (map data)", "county", "yq3FgOI44hYHAFVZ", "https://gisdata-smcmaps.opendata.arcgis.com", "San Mateo County (Calif.)", "County map layers"),
  socrata("santa-clara-county", "santa-clara-county", "Santa Clara County, CA", "county", "data.sccgov.org", "Santa Clara County (Calif.)"),
  arcgis("solano-county", "solano-county", "Solano County, CA", "county", "yZMpWjUY470LlO5I", "https://gis.solanogis.org", "Solano County (Calif.)"),
  socrata("sonoma-county", "sonoma-county", "Sonoma County, CA", "county", "data.sonomacounty.ca.gov", "Sonoma County (Calif.)"),
  arcgis("sonoma-county-gis", "sonoma-county", "Sonoma County, CA (map data)", "county", "P5Mv5GY5S66M8Z1Q", "https://gis.sonomacounty.gov", "Sonoma County (Calif.)", "County map layers"),

  // Region
  socrata("bay-area", "bay-area", "Bay Area region (MTC/ABAG)", "region", "data.bayareametro.gov", "San Francisco Bay Area (Calif.)", "MTC/ABAG open data portal", "The Metropolitan Transportation Commission and Association of Bay Area Governments: regional transportation, housing and land-use data."),
];


export interface Place {
  key: string;
  name: string;
  kind: Portal["kind"];
  sources: Portal[];
}

/** Cities, each with every source it publishes through. */
export const PLACES: Place[] = [...new Set(PORTALS.map((p) => p.place))].map((key) => {
  const sources = PORTALS.filter((p) => p.place === key);
  return { key, name: sources[0].name.replace(/\s*\(.*\)$/, ""), kind: sources[0].kind, sources };
});

/**
 * Extra names for single sources, where a source's own slug is also its city's name:
 * "palo-alto-portal" is Palo Alto's portal alone, while "palo-alto" covers its map layers too.
 */
const SOURCE_ALIASES: Record<string, string> = Object.fromEntries(
  PLACES.filter((p) => p.sources.length > 1 && p.sources.some((s) => s.city === p.key)).map((p) => [`${p.key}-portal`, p.key]),
);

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
