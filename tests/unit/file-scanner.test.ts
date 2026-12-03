import { describe, expect, it } from "vitest";
import { ClamAvScanner, DISABLED_SCANNER, getMalwareScanner, parseClamdReply } from "@/server/files/scanner";

describe("clamd replies", () => {
  it("reads a clean reply", () => {
    expect(parseClamdReply("stream: OK\0")).toEqual({ status: "CLEAN", engine: "ClamAV" });
  });
  it("reads a detection and names the signature", () => {
    expect(parseClamdReply("stream: Win.Test.EICAR_HDB-1 FOUND\0")).toEqual({ status: "INFECTED", engine: "ClamAV", signature: "Win.Test.EICAR_HDB-1" });
  });
  it("treats anything else as an error, never as clean", () => {
    expect(parseClamdReply("INSTREAM size limit exceeded. ERROR")).toMatchObject({ status: "ERROR" });
    expect(parseClamdReply("")).toMatchObject({ status: "ERROR" });
    expect(parseClamdReply("stream: OKAY maybe")).toMatchObject({ status: "ERROR" });
  });
});

describe("scanner configuration", () => {
  it("is off unless CLAMAV_HOST is set", async () => {
    expect(getMalwareScanner({})).toBe(DISABLED_SCANNER);
    expect(getMalwareScanner({ CLAMAV_HOST: "  " })).toBe(DISABLED_SCANNER);
    expect(await DISABLED_SCANNER.scan(new Uint8Array([1]))).toEqual({ status: "NOT_SCANNED" });
    expect(DISABLED_SCANNER.enabled).toBe(false);
  });
  it("turns on with a host and validates port and timeout", () => {
    const scanner = getMalwareScanner({ CLAMAV_HOST: "clamav.internal", CLAMAV_PORT: "3311" });
    expect(scanner).toBeInstanceOf(ClamAvScanner);
    expect(scanner.enabled).toBe(true);
    expect(() => getMalwareScanner({ CLAMAV_HOST: "h", CLAMAV_PORT: "99999" })).toThrow();
    expect(() => getMalwareScanner({ CLAMAV_HOST: "h", CLAMAV_TIMEOUT_MS: "10" })).toThrow();
  });
  it("fails closed when the scanner cannot be reached", async () => {
    const outcome = await new ClamAvScanner("127.0.0.1", 1, 2000).scan(new Uint8Array([1, 2, 3]));
    expect(outcome.status).toBe("ERROR");
  });
});
