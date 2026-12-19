/**
 * Who to ask when the data can't answer: a small, hand-checked list of official city contacts.
 * Every entry was copied from the city's own website on the date in CHECKED_ON, and `source`
 * is the page it came from (saved copies are in the project's contact-sources folder). The
 * model never writes a phone number or link: it names a topic, and code picks the entry here.
 * A department the city's site does not list a direct line for is left out on purpose; the
 * city's general line covers it.
 */

export const CHECKED_ON = "2026-12-18";

export const CONTACT_TOPICS = ["general", "police", "streets", "planning", "clerk", "elections", "utilities", "parks", "traffic"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export interface Contact {
  /** Plain name, as it reads after "For this, try". */
  name: string;
  /** As people dial it. */
  phone: string;
  /** The official page a person should open. */
  url: string;
  /** The official page the phone number was copied from. */
  source: string;
}

const PALO_ALTO: Partial<Record<ContactTopic, Contact>> = {
  general: {
    name: "Palo Alto City Hall",
    phone: "(650) 329-2100",
    url: "https://www.paloalto.gov/About/Contact-Us",
    source: "https://www.paloalto.gov/About/Contact-Us",
  },
  police: {
    name: "Palo Alto Police (non-emergency)",
    phone: "(650) 329-2413",
    url: "https://www.paloalto.gov/Departments/Police/Contact-Directory",
    source: "https://www.paloalto.gov/Departments/Police/Contact-Directory",
  },
  streets: {
    name: "Palo Alto Public Works",
    phone: "(650) 329-2151",
    url: "https://www.paloalto.gov/Departments/Public-Works",
    source: "https://www.paloalto.gov/Departments/Public-Works",
  },
  planning: {
    name: "Palo Alto Planning & Development Services",
    phone: "(650) 329-2496",
    url: "https://www.paloalto.gov/Departments/Planning-Development-Services",
    source: "https://www.paloalto.gov/Departments/Planning-Development-Services",
  },
  clerk: {
    name: "Palo Alto City Clerk",
    phone: "(650) 329-2571",
    url: "https://www.paloalto.gov/Departments/City-Clerk",
    source: "https://www.paloalto.gov/Departments/City-Clerk",
  },
  utilities: {
    name: "City of Palo Alto Utilities",
    phone: "(650) 329-2161",
    url: "https://www.paloalto.gov/Departments/Utilities",
    source: "https://www.paloalto.gov/Departments/Utilities",
  },
  parks: {
    name: "Palo Alto Parks, Open Space & Golf",
    phone: "(650) 496-6962",
    url: "https://www.paloalto.gov/Departments/Community-Services/Parks-Open-Space-Golf-Division",
    source: "https://www.paloalto.gov/Departments/Community-Services/Parks-Open-Space-Golf-Division",
  },
};

const SAN_FRANCISCO: Partial<Record<ContactTopic, Contact>> = {
  general: {
    name: "SF 311",
    phone: "311 (415-701-2311 outside SF)",
    url: "https://www.sf.gov/departments--311-customer-service-center",
    source: "https://www.sf.gov/departments--311-customer-service-center",
  },
  police: {
    name: "SF Police (non-emergency)",
    phone: "415-553-0123",
    url: "https://www.sanfranciscopolice.org/contact-and-directory",
    source: "https://www.sanfranciscopolice.org/contact-and-directory",
  },
  // Public Works takes street requests through 311; its own page lists no other public line.
  streets: {
    name: "SF Public Works via 311",
    phone: "311 (415-701-2311 outside SF)",
    url: "https://sfpublicworks.org/",
    source: "https://www.sf.gov/departments--city-administrator--public-works",
  },
  planning: {
    name: "SF Planning",
    phone: "628-652-7600",
    url: "https://sfplanning.org/location",
    source: "https://sfplanning.org/location",
  },
  clerk: {
    name: "SF Board of Supervisors (Clerk of the Board)",
    phone: "415-554-5184",
    url: "https://www.sf.gov/departments--board-supervisors",
    source: "https://www.sf.gov/departments--board-supervisors",
  },
  elections: {
    name: "SF Department of Elections",
    phone: "415-558-6100",
    url: "https://www.sf.gov/departments--department-elections",
    source: "https://www.sf.gov/departments--department-elections",
  },
  utilities: {
    name: "SF Public Utilities Commission",
    phone: "415-551-3000",
    url: "https://www.sfpuc.gov/about-us/contact-us",
    source: "https://www.sfpuc.gov/about-us/contact-us",
  },
  parks: {
    name: "SF Recreation and Park Department",
    phone: "415-831-2700",
    url: "https://www.sf.gov/departments--recreation-and-park-department",
    source: "https://www.sf.gov/departments--recreation-and-park-department",
  },
};

// San Jose's department pages list only the city's main line; those departments fall back to 311.
const SAN_JOSE: Partial<Record<ContactTopic, Contact>> = {
  general: {
    name: "San Jose 311",
    phone: "311",
    url: "https://311.sanjoseca.gov/",
    source: "https://www.sjpd.org/about-us/inside-sjpd/phone-directory",
  },
  police: {
    name: "San Jose Police (non-emergency)",
    phone: "408-277-8900",
    url: "https://www.sjpd.org/about-us/inside-sjpd/phone-directory",
    source: "https://www.sjpd.org/about-us/inside-sjpd/phone-directory",
  },
  clerk: {
    name: "San Jose City Clerk",
    phone: "(408) 535-1260",
    url: "https://www.sanjoseca.gov/your-government/appointees/city-clerk",
    source: "https://www.sanjoseca.gov/your-government/appointees/city-clerk",
  },
};

/** Freeways and regional traffic belong to no city: the Bay Area's 511 line covers them. */
const BAY_AREA_TRAFFIC: Contact = {
  name: "511 Bay Area traffic (say \"Traffic Conditions\")",
  phone: "511",
  url: "https://511.org/",
  source: "https://511.org/511phone",
};

/** Keyed by the place keys in lib/portals.ts. */
export const CONTACTS: Record<string, Partial<Record<ContactTopic, Contact>>> = {
  "palo-alto": PALO_ALTO,
  "san-francisco": SAN_FRANCISCO,
  "san-jose": SAN_JOSE,
};

/** "palo-alto-portal" and "palo-alto-gis" are sources inside Palo Alto: they share its contacts. */
function placeOf(city: string | null | undefined): string | null {
  if (!city) return null;
  const key = city.toLowerCase().trim();
  if (CONTACTS[key]) return key;
  const base = key.replace(/-(portal|gis)$/, "");
  return CONTACTS[base] ? base : null;
}

/**
 * The best contact for a topic in a place: the department if the list has it, else the
 * city's general line (elections falls back to the clerk first). Traffic is regional and needs
 * no place. Places not in the list get nothing.
 */
export function pickContact(topic: string | null | undefined, city: string | null | undefined): Contact | null {
  const t = (CONTACT_TOPICS as readonly string[]).includes(topic ?? "") ? (topic as ContactTopic) : "general";
  if (t === "traffic") return BAY_AREA_TRAFFIC;
  const place = placeOf(city);
  if (!place) return null;
  const list = CONTACTS[place];
  return list[t] ?? (t === "elections" ? list.clerk : undefined) ?? list.general ?? null;
}

/** The line added to a can't-answer reply. Texts get name and phone; the web page shows the link separately. */
export function contactLine(contact: Contact): string {
  return `For this, try ${contact.name}: ${contact.phone}.`;
}

const TAG = /\s*\[\[\s*no[_ -]?data\s*:?\s*([a-z_-]*)\s*(?::\s*([a-z-]*)\s*)?\]\]\s*/i;

/**
 * Finds and removes the hidden can't-answer tag the model ends such replies with:
 * [[NO_DATA:topic:place]], place optional.
 */
export function takeNoDataTag(text: string): { text: string; noData: boolean; topic: string | null; place: string | null } {
  const m = TAG.exec(text);
  if (!m) return { text, noData: false, topic: null, place: null };
  const cleaned = (text.slice(0, m.index) + " " + text.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim();
  return { text: cleaned, noData: true, topic: m[1] ? m[1].toLowerCase() : null, place: m[2] ? m[2].toLowerCase() : null };
}

const NAMED: [RegExp, string][] = [
  [/\bpalo\s+alto\b/i, "palo-alto"],
  [/\bsan\s+francisco\b|\bSF\b/, "san-francisco"],
  [/\bsan\s+jos[eé](?![a-z])|\bSJ\b/i, "san-jose"],
];

/** The listed city a question names, if exactly one. */
export function placeNamedIn(question: string): string | null {
  const hits = NAMED.filter(([re]) => re.test(question)).map(([, key]) => key);
  return hits.length === 1 ? hits[0] : null;
}
