/**
 * Bay Area cities that publish no open data portal, so there is nothing to look up for them.
 * A question about one gets an instant, honest reply from code: the city has no public data,
 * the city's own phone line where we checked one, and the county we do cover.
 *
 * Phone numbers were copied from each city's own website on CHECKED_ON; `source` is the page
 * (saved copies are in the project's contact-sources folder, named unlisted-*). A city without
 * a checked number gets no number: the model never writes one.
 *
 * Left out on purpose: Alameda, Napa and Sonoma, whose names are also counties we cover, so a
 * bare "Napa" goes to the normal lookup.
 */
import type { Contact } from "./contacts";

export const UNLISTED_CHECKED_ON = "2026-12-19";

export interface UnlistedCity {
  name: string;
  /** Place key of the covered county the city sits in (lib/portals.ts). */
  county: string;
  countyName: string;
  general?: Contact;
  police?: Contact;
}

const ALAMEDA = ["alameda-county", "Alameda County"] as const;
const CONTRA_COSTA = ["contra-costa-county", "Contra Costa County"] as const;
const MARIN = ["marin-county", "Marin County"] as const;
const NAPA = ["napa-county", "Napa County"] as const;
const SAN_MATEO = ["san-mateo-county", "San Mateo County"] as const;
const SANTA_CLARA = ["santa-clara-county", "Santa Clara County"] as const;
const SOLANO = ["solano-county", "Solano County"] as const;
const SONOMA = ["sonoma-county", "Sonoma County"] as const;

const NAMES: [readonly [string, string], string[]][] = [
  [ALAMEDA, ["Albany", "Emeryville", "Newark", "Piedmont", "Pleasanton", "San Leandro", "Union City"]],
  [CONTRA_COSTA, ["Antioch", "Brentwood", "Clayton", "Concord", "Danville", "El Cerrito", "Hercules", "Lafayette", "Martinez", "Oakley", "Orinda", "Pinole", "San Pablo", "San Ramon", "Walnut Creek"]],
  [MARIN, ["Belvedere", "Corte Madera", "Fairfax", "Larkspur", "Mill Valley", "Novato", "Ross", "San Anselmo", "San Rafael", "Sausalito", "Tiburon"]],
  [NAPA, ["American Canyon", "Calistoga", "St. Helena", "Yountville"]],
  [SAN_MATEO, ["Atherton", "Brisbane", "Burlingame", "Colma", "Daly City", "East Palo Alto", "Foster City", "Half Moon Bay", "Hillsborough", "Millbrae", "Pacifica", "Portola Valley", "San Bruno", "San Carlos", "San Mateo", "South San Francisco", "Woodside"]],
  [SANTA_CLARA, ["Campbell", "Cupertino", "Los Altos", "Los Altos Hills", "Los Gatos", "Monte Sereno", "Morgan Hill", "Santa Clara", "Saratoga", "Sunnyvale"]],
  [SOLANO, ["Dixon", "Rio Vista", "Suisun City"]],
  [SONOMA, ["Cloverdale", "Cotati", "Healdsburg", "Rohnert Park", "Sebastopol", "Windsor"]],
];

/** Checked on the city's own website; see the file comment. */
const CONTACTS: Record<string, { general?: Contact; police?: Contact }> = {
  Concord: {
    general: {
      name: "Concord City Hall",
      phone: "925-671-3430",
      url: "https://www.cityofconcord.org/",
      source: "https://www.cityofconcord.org/",
    },
    police: {
      name: "Concord Police (non-emergency dispatch)",
      phone: "925-671-3333",
      url: "https://www.cityofconcord.org/directory.aspx?DID=20",
      source: "https://www.cityofconcord.org/directory.aspx?DID=20",
    },
  },
  "Daly City": {
    general: { name: "Daly City City Hall", phone: "650-991-8000", url: "https://www.dalycity.org/", source: "https://www.dalycity.org/" },
  },
  "Walnut Creek": {
    general: { name: "Walnut Creek City Hall", phone: "925-943-5899", url: "https://www.walnutcreekca.gov/", source: "https://www.walnutcreekca.gov/" },
  },
  Cupertino: {
    general: { name: "Cupertino City Hall", phone: "408-777-3200", url: "https://www.cupertino.gov/", source: "https://www.cupertino.gov/Home" },
  },
  Novato: {
    general: { name: "City of Novato", phone: "415-899-8900", url: "https://www.novato.gov/", source: "https://www.novato.gov/" },
  },
  "San Mateo": {
    general: {
      name: "San Mateo City Manager's Office",
      phone: "650-522-7000",
      url: "https://www.cityofsanmateo.org/directory.aspx",
      source: "https://www.cityofsanmateo.org/directory.aspx",
    },
  },
  Pleasanton: {
    general: {
      name: "Pleasanton City Manager's Office",
      phone: "925-931-5002",
      url: "https://www.cityofpleasantonca.gov/contact-us/",
      source: "https://www.cityofpleasantonca.gov/contact-us/",
    },
  },
  "San Rafael": {
    police: {
      name: "San Rafael Police (non-emergency dispatch)",
      phone: "415-485-3000",
      url: "https://sanrafael.gov/contact/",
      source: "https://sanrafael.gov/contact/",
    },
  },
};

export const UNLISTED_CITIES: UnlistedCity[] = NAMES.flatMap(([[county, countyName], names]) =>
  names.map((name) => ({ name, county, countyName, ...CONTACTS[name] })),
);

/** Names that are also common words or places elsewhere: matched only when capitalised. */
const CAPITALISED_ONLY = new Set(["Albany", "Newark", "Clayton", "Hercules", "Fairfax", "Ross", "Colma", "Brisbane", "Campbell", "Dixon", "Windsor", "Belvedere"]);

function pattern(name: string): RegExp {
  const words = name.replace(/\./g, "\\.?").replace(/^St\\\.\?/, "(?:St\\.?|Saint)").split(" ").join("\\s+");
  // "Santa Clara County" and "San Mateo County" are covered places, not these cities.
  return new RegExp(`(?<![A-Za-z])${words}(?![A-Za-z])(?!\\s+county)`, CAPITALISED_ONLY.has(name) ? "" : "i");
}

const PATTERNS = UNLISTED_CITIES.map((city) => ({ city, re: pattern(city.name) }))
  // Longest first, so "Los Altos Hills" wins over "Los Altos" and "East Palo Alto" is taken before "Palo Alto" is looked for.
  .sort((a, b) => b.city.name.length - a.city.name.length);

/**
 * The one uncovered city a question is about, and the question with that name taken out (so
 * "East Palo Alto" or "South San Francisco" does not also read as a covered city). Null when
 * the question names no uncovered city, or more than one.
 */
export function unlistedCityIn(question: string): { city: UnlistedCity; rest: string } | null {
  let rest = question;
  const found: UnlistedCity[] = [];
  for (const { city, re } of PATTERNS) {
    if (re.test(rest)) {
      found.push(city);
      rest = rest.replace(new RegExp(re.source, re.flags + "g"), " ");
    }
  }
  return found.length === 1 ? { city: found[0], rest } : null;
}

const POLICE = /\b(police|crime|crimes|theft|thefts|burglar\w*|robber\w*|shooting\w*|arrest\w*|safety|safe)\b/i;

/** The checked contact for a question about this city: police for police questions when listed, else the general line; a police line is never offered for other topics. */
export function unlistedContact(city: UnlistedCity, question: string): Contact | null {
  if (POLICE.test(question)) return city.police ?? city.general ?? null;
  return city.general ?? null;
}

/** The whole reply, written by code: no lookup is possible, so no model call is made. */
export function unlistedReply(city: UnlistedCity, question: string): { text: string; contact: Contact | null } {
  const contact = unlistedContact(city, question);
  const lines = [
    `${city.name} doesn't publish its city data online, so I can't look that up.`,
    contact ? `For this, try ${contact.name}: ${contact.phone}.` : `${city.name}'s city hall is the place to ask.`,
    `I can answer from ${city.countyName}'s public data: ask about it by name.`,
  ];
  return { text: lines.join("\n"), contact };
}
