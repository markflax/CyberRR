import { describe, expect, it } from "vitest";
import { crossSiteProblem, ownOrigins } from "@/server/request-origin";

const own = ["https://risk.example.com"];
const base = { method: "POST", origin: null, secFetchSite: null, ownOrigins: own };

describe("cross-site check for routes that change data", () => {
  it("never refuses safe methods", () => {
    for (const method of ["GET", "HEAD", "OPTIONS", "get"]) {
      expect(crossSiteProblem({ ...base, method, secFetchSite: "cross-site" })).toBeNull();
    }
  });
  it("accepts a same-origin browser request", () => {
    expect(crossSiteProblem({ ...base, secFetchSite: "same-origin" })).toBeNull();
  });
  it("refuses cross-site, same-site and user-less fetch metadata", () => {
    for (const secFetchSite of ["cross-site", "same-site", "none"]) {
      expect(crossSiteProblem({ ...base, secFetchSite }), secFetchSite).not.toBeNull();
    }
  });
  it("prefers Sec-Fetch-Site over a matching Origin", () => {
    expect(crossSiteProblem({ ...base, secFetchSite: "cross-site", origin: own[0] ?? null })).not.toBeNull();
  });
  it("falls back to the Origin header when Sec-Fetch-Site is missing", () => {
    expect(crossSiteProblem({ ...base, origin: "https://risk.example.com" })).toBeNull();
    expect(crossSiteProblem({ ...base, origin: "https://evil.example" })).not.toBeNull();
    expect(crossSiteProblem({ ...base, origin: "null" })).not.toBeNull();
  });
  it("refuses a data-changing request that carries neither header", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect(crossSiteProblem({ ...base, method })).not.toBeNull();
  });
  it("lists the request origin and the configured one", () => {
    expect(ownOrigins("http://localhost:3000/api/v1/x", "https://risk.example.com/path")).toEqual(["http://localhost:3000", "https://risk.example.com"]);
    expect(ownOrigins("http://localhost:3000/x", "not a url")).toEqual(["http://localhost:3000"]);
    expect(ownOrigins("http://localhost:3000/x", undefined)).toEqual(["http://localhost:3000"]);
  });
});
