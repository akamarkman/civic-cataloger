import type { Adapter, Platform } from "../types";
import { arcgis } from "./arcgis";
import { ckan } from "./ckan";
import { junar } from "./junar";
import { socrata } from "./socrata";

const ADAPTERS: Record<Platform, Adapter> = { socrata, ckan, arcgis, junar };

export function adapterFor(platform: Platform): Adapter {
  return ADAPTERS[platform];
}
