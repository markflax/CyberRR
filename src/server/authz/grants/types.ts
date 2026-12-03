import type { Scope } from "../permissions";

/** The permissions one domain's grants may name, each with the scope at which a role holds it. */
export type Grants<P extends string> = Partial<Record<P, Scope>>;
