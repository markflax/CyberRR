/**
 * Builds the public framework catalogs shipped with CyberRR (GRC platform plan G10, section 10)
 * from their published machine-readable sources, and writes them in the CyberRR catalog format to
 * `src/server/domains/framework/catalogs/`. Run by a developer when a source changes:
 *
 *   npx tsx scripts/build-framework-catalogs.ts
 *
 * It downloads from NIST (OSCAL content on GitHub, pinned to a commit), the US eCFR and the EU
 * Publications Office, and records each source's address, retrieval date and SHA-256 in the file.
 * Only public content is built here. Licensed catalogs (ISO/IEC, SIG, CAIQ and others) are never
 * built or shipped; customers import them with an attestation.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CATALOG_FORMAT, catalogFileSchema, parseOscalCatalog, structureProblems, type CatalogFile, type CatalogObligation, type CatalogRequirement } from "../src/server/domains/framework/catalog";

const OSCAL_COMMIT = "f0de6d8d8c059d374f15e0ae07508d82e370fc1d";
const OSCAL_BASE = `https://raw.githubusercontent.com/usnistgov/oscal-content/${OSCAL_COMMIT}/nist.gov`;
const ECFR_DATE = "2026-12-01";
const OUT = path.join(__dirname, "..", "src", "server", "domains", "framework", "catalogs");
const today = new Date().toISOString().slice(0, 10);

const sha256 = (data: string) => createHash("sha256").update(data, "utf8").digest("hex");

async function fetchText(url: string, headers: Record<string, string> = {}): Promise<string> {
  const res = await fetch(url, { headers: { "Accept-Encoding": "gzip", "User-Agent": "CyberRR catalog build", ...headers } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

function write(name: string, catalog: CatalogFile) {
  const checked = catalogFileSchema.parse(catalog);
  const problems = structureProblems(checked.requirements);
  if (problems.length) throw new Error(`${name}: ${problems.map((p) => p.message).join("; ")}`);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, name), JSON.stringify(checked) + "\n");
  console.log(`${name}: ${checked.requirements.length} requirements`);
}

const decode = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
const stripTags = (s: string) => decode(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

// ───────────────────────────── NIST (OSCAL) ─────────────────────────────

async function nist(file: string, url: string, meta: Pick<CatalogFile, "framework"> & { label: string; sourceName: string; attribution: string }) {
  const text = await fetchText(url);
  const parsed = parseOscalCatalog(text);
  if (!parsed.ok) throw new Error(`${file}: ${parsed.problems.map((p) => p.message).join("; ")}`);
  write(file, {
    format: CATALOG_FORMAT,
    formatVersion: 1,
    framework: meta.framework,
    version: {
      label: meta.label,
      licenceType: "PUBLIC_DOMAIN",
      contentScope: "FULL_TEXT",
      attribution: meta.attribution,
      sourceName: meta.sourceName,
      sourceUrl: url,
      sourceVersion: parsed.summary.version,
      publishedOn: parsed.summary.published ?? parsed.summary.lastModified,
    },
    source: { retrievedOn: today, sha256: sha256(text), url },
    requirements: parsed.requirements,
  });
  console.log(`  ${parsed.summary.title}, version ${parsed.summary.version}; ${parsed.summary.withdrawn} withdrawn items left out`);
}

// ───────────────────────────── GDPR (EU Publications Office) ─────────────────────────────

const GDPR_URL = "http://publications.europa.eu/resource/celex/32016R0679";
const GDPR_REGULATOR = "EU and EEA data protection supervisory authorities";
const GDPR_JURISDICTION = "European Union and EEA";

const GDPR_OBLIGATIONS: Record<number, Omit<CatalogObligation, "regulator" | "jurisdiction">> = {
  5: { obligationType: "GOVERNANCE", note: "Principles the controller must be able to demonstrate compliance with (accountability).", deadlines: [] },
  12: {
    obligationType: "RIGHTS_REQUEST",
    note: "The period may be extended by two further months where necessary (Article 12(3)); the data subject is told of the extension within one month.",
    deadlines: [{ label: "Inform the data subject of action taken on a request", kind: "EVENT_DRIVEN", periodValue: 1, periodUnit: "MONTHS", trigger: "Receipt of a request under Articles 15 to 22", recurrenceMonths: null }],
  },
  24: { obligationType: "GOVERNANCE", note: null, deadlines: [] },
  25: { obligationType: "SAFEGUARD", note: null, deadlines: [] },
  28: { obligationType: "GOVERNANCE", note: "Processing by a processor is governed by a contract or other legal act.", deadlines: [] },
  30: { obligationType: "RECORD_KEEPING", note: null, deadlines: [] },
  32: { obligationType: "SAFEGUARD", note: null, deadlines: [] },
  33: {
    obligationType: "NOTIFICATION",
    note: "Without undue delay and, where feasible, within 72 hours; a later notification is accompanied by reasons for the delay. Not required where the breach is unlikely to result in a risk to the rights and freedoms of natural persons.",
    deadlines: [{ label: "Notify the supervisory authority of a personal data breach", kind: "EVENT_DRIVEN", periodValue: 72, periodUnit: "HOURS", trigger: "Becoming aware of a personal data breach", recurrenceMonths: null }],
  },
  34: {
    obligationType: "NOTIFICATION",
    note: "Required when the breach is likely to result in a high risk to the rights and freedoms of natural persons, unless an exemption in Article 34(3) applies.",
    deadlines: [{ label: "Communicate the breach to data subjects without undue delay", kind: "EVENT_DRIVEN", periodValue: null, periodUnit: null, trigger: "A personal data breach likely to result in a high risk", recurrenceMonths: null }],
  },
  35: {
    obligationType: "ASSESSMENT",
    note: null,
    deadlines: [{ label: "Carry out a data protection impact assessment before the processing", kind: "EVENT_DRIVEN", periodValue: null, periodUnit: null, trigger: "Planned processing likely to result in a high risk", recurrenceMonths: null }],
  },
  37: { obligationType: "GOVERNANCE", note: null, deadlines: [] },
};

async function gdpr() {
  const html = await fetchText(GDPR_URL, { Accept: "application/xhtml+xml", "Accept-Language": "eng" });
  const marks: { at: number; kind: "chapter" | "article"; id: string }[] = [];
  for (const m of html.matchAll(/<div[^>]*id="cpt_([IVX]+)"/g)) marks.push({ at: m.index, kind: "chapter", id: m[1]! });
  for (const m of html.matchAll(/<div[^>]*id="art_(\d+)"/g)) marks.push({ at: m.index, kind: "article", id: m[1]! });
  marks.sort((a, b) => a.at - b.at);
  const requirements: CatalogRequirement[] = [];
  let chapter: { identifier: string; title: string } | null = null;
  marks.forEach((mark, i) => {
    const chunk = html.slice(mark.at, marks[i + 1]?.at ?? html.length);
    if (mark.kind === "chapter") {
      const title = stripTags(chunk.match(/class="oj-ti-section-2"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "");
      chapter = { identifier: `Chapter ${mark.id}`, title };
      requirements.push({ identifier: chapter.identifier, title: title || null, description: null, parent: null, category: null, sourceReference: `Regulation (EU) 2016/679, Chapter ${mark.id}`, replaces: [], obligation: null });
      return;
    }
    const n = Number(mark.id);
    const title = stripTags(chunk.match(/class="oj-sti-art"[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "");
    const paragraphs = [...chunk.matchAll(/<p[^>]*class="oj-normal"[^>]*>([\s\S]*?)<\/p>/g)].map((p) => stripTags(p[1]!)).filter(Boolean);
    const lines: string[] = [];
    for (const p of paragraphs) {
      const last = lines[lines.length - 1];
      if (last !== undefined && /^\([a-z0-9]+\)$/.test(last)) lines[lines.length - 1] = `${last} ${p}`;
      else lines.push(p);
    }
    const obligation = GDPR_OBLIGATIONS[n];
    requirements.push({
      identifier: `Art. ${n}`,
      title: title || null,
      description: lines.join("\n") || null,
      parent: chapter?.identifier ?? null,
      category: chapter?.title ?? null,
      sourceReference: `Regulation (EU) 2016/679, Article ${n}`,
      replaces: [],
      obligation: obligation ? { regulator: GDPR_REGULATOR, jurisdiction: GDPR_JURISDICTION, ...obligation } : null,
    });
  });
  if (requirements.filter((r) => r.identifier.startsWith("Art.")).length !== 99) throw new Error("GDPR: expected 99 articles.");
  write("gdpr-2016-679.json", {
    format: CATALOG_FORMAT,
    formatVersion: 1,
    framework: {
      key: "eu-gdpr",
      name: "General Data Protection Regulation (EU) 2016/679",
      kind: "REGULATION",
      publisher: "European Parliament and Council of the European Union",
      description: "Regulation on the protection of natural persons with regard to the processing of personal data and on the free movement of such data.",
    },
    version: {
      label: "2016/679 (OJ L 119, 4.5.2016)",
      licenceType: "OPEN_WITH_ATTRIBUTION",
      contentScope: "FULL_TEXT",
      attribution: "Source: EUR-Lex, © European Union, https://eur-lex.europa.eu/. Text of Regulation (EU) 2016/679 as published in the Official Journal L 119 of 4 May 2016; later corrigenda are not included. Only the Official Journal text is authentic.",
      sourceName: "Publications Office of the European Union (Official Journal)",
      sourceUrl: GDPR_URL,
      sourceVersion: "OJ L 119, 4.5.2016, p. 1-88",
      publishedOn: "2016-05-04",
    },
    source: { retrievedOn: today, sha256: sha256(html), url: GDPR_URL },
    requirements,
  });
}

// ───────────────────────────── HIPAA Security Rule (eCFR) ─────────────────────────────

const HIPAA_SECTIONS = ["164.302", "164.306", "164.308", "164.310", "164.312", "164.314", "164.316"];
const HIPAA_REGULATOR = "U.S. Department of Health and Human Services, Office for Civil Rights";
const ROMAN = new Set(["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"]);

/** The paragraph path after reading a run of labels such as "(a)(1)(i)". Levels: (a) (1) (i) (A). */
function advance(pathNow: string[], labels: string[]): string[] {
  const next = [...pathNow];
  for (const l of labels) {
    let level: number;
    if (/^\d+$/.test(l)) level = 1;
    else if (/^[A-Z]$/.test(l)) level = 3;
    else if (ROMAN.has(l) && next[1] !== undefined && (next[2] !== undefined || l === "i")) level = 2;
    else level = 0;
    next[level] = l;
    next.length = level + 1;
  }
  return next;
}

async function hipaa() {
  const requirements: CatalogRequirement[] = [];
  const raw: string[] = [];
  for (const section of HIPAA_SECTIONS) {
    const url = `https://www.ecfr.gov/api/versioner/v1/full/${ECFR_DATE}/title-45.xml?part=164&section=${section}`;
    const xml = await fetchText(url);
    raw.push(xml);
    const heading = stripTags(xml.match(/<HEAD>([\s\S]*?)<\/HEAD>/)?.[1] ?? "").replace(/^§\s*[\d.]+\s*/, "").replace(/\.$/, "");
    const paragraphs = [...xml.matchAll(/<P>([\s\S]*?)<\/P>/g)].map((m) => m[1]!);
    const sectionReq: CatalogRequirement = { identifier: section, title: heading, description: null, parent: null, category: "Security Rule", sourceReference: `45 CFR ${section}`, replaces: [], obligation: null };
    requirements.push(sectionReq);
    let pathNow: string[] = [];
    let standard: string | null = null;
    let last: CatalogRequirement | null = null;
    let found = 0;
    const append = (p: string) => {
      if (last) last.description = [last.description, stripTags(p)].filter(Boolean).join("\n");
    };
    for (const p of paragraphs) {
      const labelRun = p.match(/^((?:\([A-Za-z0-9]+\))+)\s*/);
      if (labelRun) pathNow = advance(pathNow, [...labelRun[1]!.matchAll(/\(([A-Za-z0-9]+)\)/g)].map((m) => m[1]!));
      const rest = labelRun ? p.slice(labelRun[0].length) : p;
      const italic = rest.match(/^<I>([\s\S]*?)<\/I>\s*([\s\S]*)$/);
      if (!italic) {
        append(p);
        continue;
      }
      const head = stripTags(italic[1]!).replace(/\.$/, "");
      const body = stripTags(italic[2]!);
      const citation = `${section}${pathNow.map((l) => `(${l})`).join("")}`;
      const std = head.match(/^Standard:\s*(.+)$/);
      const spec = head.match(/^(.+?)\s*\((Required|Addressable)\)$/);
      if (/^Implementation specifications/.test(head)) {
        if (body) append(p);
        continue;
      }
      if (!std && !(spec && standard)) {
        append(p);
        continue;
      }
      if (std) {
        standard = citation;
        found++;
        last = {
          identifier: citation,
          title: std[1]!,
          description: body || null,
          parent: section,
          category: "Standard",
          sourceReference: `45 CFR ${citation}`,
          replaces: [],
          obligation: {
            regulator: HIPAA_REGULATOR,
            jurisdiction: "United States",
            obligationType: section === "164.316" ? "RECORD_KEEPING" : section === "164.314" ? "GOVERNANCE" : "SAFEGUARD",
            note: null,
            deadlines:
              citation === "164.316(b)(1)"
                ? [{ label: "Retain the required documentation", kind: "RETENTION", periodValue: 6, periodUnit: "YEARS", trigger: "From its creation or the date it was last in effect, whichever is later (45 CFR 164.316(b)(2)(i))", recurrenceMonths: null }]
                : [],
          },
        };
        requirements.push(last);
      } else if (spec && standard) {
        last = {
          identifier: citation,
          title: `${spec[1]!} (${spec[2]!})`,
          description: body || null,
          parent: standard,
          category: `${spec[2]} implementation specification`,
          sourceReference: `45 CFR ${citation}`,
          replaces: [],
          obligation: null,
        };
        requirements.push(last);
      }
    }
    if (found === 0) sectionReq.description = paragraphs.map(stripTags).join("\n");
  }
  write("hipaa-security-rule.json", {
    format: CATALOG_FORMAT,
    formatVersion: 1,
    framework: {
      key: "hipaa-security-rule",
      name: "HIPAA Security Rule (45 CFR Part 164, Subpart C)",
      kind: "REGULATION",
      publisher: "U.S. Department of Health and Human Services",
      description: "Security standards for the protection of electronic protected health information.",
    },
    version: {
      label: `eCFR as of ${ECFR_DATE}`,
      licenceType: "PUBLIC_DOMAIN",
      contentScope: "FULL_TEXT",
      attribution: "Text of 45 CFR 164.302 to 164.316 from the Electronic Code of Federal Regulations (eCFR), a US government work. The eCFR is an editorial compilation and is not an official legal edition of the CFR.",
      sourceName: "Electronic Code of Federal Regulations (eCFR)",
      sourceUrl: "https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-C",
      sourceVersion: ECFR_DATE,
      publishedOn: ECFR_DATE,
    },
    source: { retrievedOn: today, sha256: sha256(raw.join("")), url: "https://www.ecfr.gov/api/versioner/v1/full/" },
    requirements,
  });
}

// ───────────────────────────── SEC cybersecurity disclosure (eCFR and Form 8-K) ─────────────────────────────

const SEC = { regulator: "U.S. Securities and Exchange Commission", jurisdiction: "United States" };
const MATERIALITY = "The platform never determines materiality; that is the registrant's determination.";

async function sec() {
  const url = `https://www.ecfr.gov/api/versioner/v1/full/${ECFR_DATE}/title-17.xml?part=229&section=229.106`;
  const xml = await fetchText(url);
  const paras = [...xml.matchAll(/<P>([\s\S]*?)<\/P>/g)].map((m) => stripTags(m[1]!));
  const between = (start: RegExp, end: RegExp | null) => {
    const from = paras.findIndex((p) => start.test(p));
    if (from < 0) throw new Error(`SEC: paragraph ${start} not found.`);
    const to = end ? paras.findIndex((p, i) => i > from && end.test(p)) : paras.length;
    return paras.slice(from, to < 0 ? paras.length : to).join("\n").replace(/^\((b|c)\) (Risk management and strategy|Governance)\.\s*/, "");
  };
  const annual = (label: string) => ({
    ...SEC,
    obligationType: "DISCLOSURE" as const,
    note: `Disclosed in the annual report on Form 10-K (Item 1C). ${MATERIALITY}`,
    deadlines: [{ label, kind: "RECURRING" as const, periodValue: null, periodUnit: null, trigger: "Each fiscal year's annual report", recurrenceMonths: 12 }],
  });
  const requirements: CatalogRequirement[] = [
    { identifier: "Form 8-K", title: "Current report", description: null, parent: null, category: null, sourceReference: "Form 8-K (17 CFR 249.308)", replaces: [], obligation: null },
    {
      identifier: "8-K Item 1.05",
      title: "Material Cybersecurity Incidents",
      description:
        "(a) If the registrant experiences a cybersecurity incident that is determined by the registrant to be material, describe the material aspects of the nature, scope, and timing of the incident, and the material impact or reasonably likely material impact on the registrant, including its financial condition and results of operations.\n(b) A registrant shall provide the information required by this Item in an Interactive Data File in accordance with Rule 405 of Regulation S-T and the EDGAR Filer Manual.",
      parent: "Form 8-K",
      category: "Current report",
      sourceReference: "Form 8-K, Item 1.05; General Instruction B.1",
      replaces: [],
      obligation: {
        ...SEC,
        obligationType: "DISCLOSURE",
        note: `General Instruction B.1: a report under Item 1.05 is filed within four business days after the registrant determines that it has experienced a material cybersecurity incident. Item 1.05(c) and (d) allow delay in limited cases. ${MATERIALITY}`,
        deadlines: [{ label: "File Form 8-K Item 1.05", kind: "EVENT_DRIVEN", periodValue: 4, periodUnit: "BUSINESS_DAYS", trigger: "The registrant determines that a cybersecurity incident it experienced is material", recurrenceMonths: null }],
      },
    },
    { identifier: "S-K Item 106", title: "Cybersecurity", description: null, parent: null, category: null, sourceReference: "17 CFR 229.106", replaces: [], obligation: null },
    { identifier: "S-K Item 106(b)", title: "Risk management and strategy", description: between(/^\(b\) Risk management and strategy/, /^\(c\) Governance/), parent: "S-K Item 106", category: "Annual report", sourceReference: "17 CFR 229.106(b)", replaces: [], obligation: annual("Disclose cybersecurity risk management and strategy") },
    { identifier: "S-K Item 106(c)", title: "Governance", description: between(/^\(c\) Governance/, /^\(d\) Structured Data/), parent: "S-K Item 106", category: "Annual report", sourceReference: "17 CFR 229.106(c)", replaces: [], obligation: annual("Disclose cybersecurity governance") },
  ];
  write("sec-cybersecurity-disclosure.json", {
    format: CATALOG_FORMAT,
    formatVersion: 1,
    framework: {
      key: "sec-cybersecurity-disclosure",
      name: "SEC cybersecurity disclosure rules",
      kind: "REGULATION",
      publisher: "U.S. Securities and Exchange Commission",
      description: "Form 8-K Item 1.05 (material cybersecurity incidents) and Regulation S-K Item 106 (risk management, strategy and governance).",
    },
    version: {
      label: `2023 rules; eCFR as of ${ECFR_DATE}`,
      licenceType: "PUBLIC_DOMAIN",
      contentScope: "FULL_TEXT",
      attribution: "Regulation S-K Item 106 from the Electronic Code of Federal Regulations (eCFR, 17 CFR 229.106). Form 8-K Item 1.05 and General Instruction B.1 from the Form 8-K instructions published by the SEC (https://www.sec.gov/files/form8-k.pdf). US government works.",
      sourceName: "eCFR and SEC Form 8-K",
      sourceUrl: "https://www.ecfr.gov/current/title-17/chapter-II/part-229/subpart-229.100/section-229.106",
      sourceVersion: ECFR_DATE,
      publishedOn: ECFR_DATE,
    },
    source: { retrievedOn: today, sha256: sha256(xml), url },
    requirements,
  });
}

async function main() {
  await nist("nist-csf-2.0.json", `${OSCAL_BASE}/CSF/v2.0/json/NIST_CSF_v2.0_catalog.json`, {
    framework: { key: "nist-csf", name: "NIST Cybersecurity Framework", kind: "FRAMEWORK", publisher: "National Institute of Standards and Technology", description: "Functions, categories and subcategories of cybersecurity outcomes." },
    label: "2.0",
    sourceName: "NIST OSCAL content (usnistgov/oscal-content)",
    attribution: "NIST Cybersecurity Framework (CSF) 2.0, National Institute of Standards and Technology, https://doi.org/10.6028/NIST.CSWP.29. A US government work, not subject to copyright in the United States. Implementation examples are not included.",
  });
  await nist("nist-sp-800-53-r5.json", `${OSCAL_BASE}/SP800-53/rev5/json/NIST_SP-800-53_rev5_catalog.json`, {
    framework: { key: "nist-sp-800-53", name: "NIST SP 800-53 Security and Privacy Controls", kind: "FRAMEWORK", publisher: "National Institute of Standards and Technology", description: "Security and privacy controls for information systems and organizations." },
    label: "Rev. 5",
    sourceName: "NIST OSCAL content (usnistgov/oscal-content)",
    attribution: "NIST Special Publication 800-53 Revision 5, Security and Privacy Controls for Information Systems and Organizations, National Institute of Standards and Technology, https://doi.org/10.6028/NIST.SP.800-53r5. A US government work, not subject to copyright in the United States. Control statements only; discussion and assessment procedures are not included.",
  });
  await gdpr();
  await hipaa();
  await sec();
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
