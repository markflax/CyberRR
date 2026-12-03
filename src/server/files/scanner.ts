import net from "node:net";

/**
 * Optional malware scanning of uploaded files. Off unless CLAMAV_HOST is set. When it is on,
 * a file that is infected, or that cannot be scanned, is refused (fail closed). When it is off,
 * files are stored and labelled "not scanned".
 */

export type ScanOutcome =
  | { status: "NOT_SCANNED" }
  | { status: "CLEAN"; engine: string }
  | { status: "INFECTED"; engine: string; signature: string }
  | { status: "ERROR"; engine: string; message: string };

export interface MalwareScanner {
  readonly enabled: boolean;
  scan(bytes: Uint8Array): Promise<ScanOutcome>;
}

export const DISABLED_SCANNER: MalwareScanner = {
  enabled: false,
  scan: async () => ({ status: "NOT_SCANNED" }),
};

/** Interprets one clamd reply to INSTREAM, for example "stream: OK" or "stream: Win.Test.EICAR_HDB-1 FOUND". */
export function parseClamdReply(reply: string, engine = "ClamAV"): ScanOutcome {
  const text = reply.replace(/\0/g, "").trim();
  if (/^stream:\s+OK$/i.test(text)) return { status: "CLEAN", engine };
  const found = text.match(/^stream:\s+(.+?)\s+FOUND$/i);
  if (found) return { status: "INFECTED", engine, signature: found[1] ?? "unknown" };
  return { status: "ERROR", engine, message: text.slice(0, 200) || "Empty reply from the scanner." };
}

/** Streams the file to a clamd daemon over TCP using the INSTREAM command. */
export class ClamAvScanner implements MalwareScanner {
  readonly enabled = true;
  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly timeoutMs: number,
  ) {}

  scan(bytes: Uint8Array): Promise<ScanOutcome> {
    return new Promise((resolve) => {
      const engine = "ClamAV";
      const socket = net.connect({ host: this.host, port: this.port });
      let reply = "";
      let settled = false;
      const done = (outcome: ScanOutcome) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(outcome);
      };
      socket.setTimeout(this.timeoutMs, () => done({ status: "ERROR", engine, message: "The scanner timed out." }));
      socket.on("error", (e) => done({ status: "ERROR", engine, message: `The scanner could not be reached (${(e as NodeJS.ErrnoException).code ?? "error"}).` }));
      socket.on("data", (d) => {
        reply += d.toString("utf8");
      });
      socket.on("end", () => done(parseClamdReply(reply, engine)));
      socket.on("close", () => done(parseClamdReply(reply, engine)));
      socket.on("connect", () => {
        socket.write("zINSTREAM\0");
        const chunk = 64 * 1024;
        for (let offset = 0; offset < bytes.length; offset += chunk) {
          const part = bytes.subarray(offset, Math.min(offset + chunk, bytes.length));
          const header = Buffer.alloc(4);
          header.writeUInt32BE(part.length, 0);
          socket.write(header);
          socket.write(part);
        }
        socket.write(Buffer.alloc(4));
      });
    });
  }
}

/** The configured scanner. CLAMAV_HOST turns scanning on; CLAMAV_PORT (default 3310) and CLAMAV_TIMEOUT_MS (default 30000) tune it. */
export function getMalwareScanner(env: Record<string, string | undefined> = process.env): MalwareScanner {
  const host = env.CLAMAV_HOST?.trim();
  if (!host) return DISABLED_SCANNER;
  const port = Number(env.CLAMAV_PORT ?? 3310);
  const timeout = Number(env.CLAMAV_TIMEOUT_MS ?? 30_000);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isFinite(timeout) || timeout < 1000) {
    throw new Error("CLAMAV_PORT or CLAMAV_TIMEOUT_MS is not valid.");
  }
  return new ClamAvScanner(host, port, timeout);
}
