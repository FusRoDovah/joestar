import type { Source } from "../types";
import { arbeitsagentur } from "./arbeitsagentur";
import { jooble } from "./jooble";
import { careerjet } from "./careerjet";
import { adzuna } from "./adzuna";

export const sources: Source[] = [arbeitsagentur, jooble, careerjet, adzuna];
