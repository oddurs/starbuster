import fs from "node:fs";
import path from "node:path";
import {
  buildRelPathToHrefMap,
  listResearchDocuments,
  resolveRepoRoot,
  slugifyHeading,
  type DocumentHeading,
  type ResearchDocumentMeta,
} from "./documents";
import { loadLiveCatalog } from "./results";
import type { Discovery, RejectedCandidate } from "./types";

export type ResearchPostKind =
  | "Discovery release"
  | "Methods & validation"
  | "Negative result & audit"
  | "Research strategy";

export const RESEARCH_POST_KINDS: readonly ResearchPostKind[] = [
  "Discovery release",
  "Methods & validation",
  "Negative result & audit",
  "Research strategy",
] as const;

export interface ResearchSubReport {
  slug: string;
  relPath: string;
  href: string;
  title: string;
  excerpt: string;
  wordCount: number;
  readMinutes: number;
}

export interface ResearchSourceHighlight {
  sourceId: string;
  role: string;
  inCatalog: boolean;
  catalogStatus: "passed" | "rejected" | "external";
  href: string | null;
  designation: string | null;
  simbadId: string | null;
  tier: string | null;
  mode: string | null;
  periodDays: number | null;
  eccentricity: number | null;
  semiMajorAxisMas: number | null;
  verificationStatus: string | null;
}

export interface ResearchPostMeta {
  slug: string;
  href: string;
  libraryHref: string;
  relPath: string;
  title: string;
  kind: ResearchPostKind;
  date: string;
  featured: boolean;
  order: number;
  summary: string;
  excerpt: string;
  keyTakeaways: string[];
  tags: string[];
  wordCount: number;
  readMinutes: number;
  subReportCount: number;
  subReports: ResearchSubReport[];
  relatedSources: ResearchSourceHighlight[];
}

export interface ResearchPost extends ResearchPostMeta {
  content: string;
  headings: DocumentHeading[];
  pathToHref: Record<string, string>;
}

interface SourceRefSpec {
  sourceId: string;
  role: string;
}

interface CuratedPostSpec {
  slug: string;
  relPath: string;
  kind: ResearchPostKind;
  featured: boolean;
  order: number;
  summary: string;
  keyTakeaways: string[];
  tags: string[];
  relatedSources: SourceRefSpec[];
  extraSubReportPaths?: string[];
}

const CURATED_POSTS: readonly CuratedPostSpec[] = [
  {
    slug: "triple-stars-2026-12-27",
    relPath: "results/triple-stars-2026-12-27/README.md",
    kind: "Discovery release",
    featured: true,
    order: -3.5,
    summary:
      "A search of 67,145 light curves for three stars that all eclipse. It found two known triple stars again and a second new candidate.",
    keyTakeaways: [
      "Gaia DR4 2325938753170457216 has small dips from a close pair and two wide dips on the date that its 231-day Gaia orbit predicts.",
      "The search also found the published triples TIC 321978218 and TIC 295741342.",
      "16 stars dip on the predicted date, against an average of 1 on wrong dates. Four pass the image test.",
      "ZTF saw the eclipses of three more of our stars again.",
    ],
    tags: ["triple stars", "eclipsing binaries", "TESS", "ZTF", "Gaia DR4"],
    relatedSources: [
      { sourceId: "2325938753170457216", role: "Triple star candidate, G = 11.7, outer orbit 231 days" },
      { sourceId: "2950766334789742080", role: "Triple star candidate, G = 12.8, outer orbit 116 days" },
    ],
  },
  {
    slug: "drip-finds-2026-12-27",
    relPath: "results/drip-finds-2026-12-27/README.md",
    kind: "Discovery release",
    featured: true,
    order: -3,
    summary:
      "A candidate for three stars that all eclipse, with the next event near 22 January 2027, and 35 more eclipsing stars in no catalogue that we searched.",
    keyTakeaways: [
      "Gaia DR4 2950766334789742080 has small dips each 8.68 days and a group of three larger dips on the date that its 116-day Gaia orbit predicts.",
      "ZTF saw a dip of the same size 13 orbits later, in two colours.",
      "The next group of dips is expected on 22 January 2027, with an error of about one day.",
      "51 of 1,268 stars dip on the predicted date, against an average of 1.7 on wrong dates.",
    ],
    tags: ["triple stars", "eclipsing binaries", "TESS", "ZTF", "Gaia DR4"],
    relatedSources: [
      { sourceId: "2950766334789742080", role: "Triple star candidate, G = 12.8, outer orbit 116 days" },
      { sourceId: "6628047686430516480", role: "G = 9.4, 211-day orbit" },
    ],
  },
  {
    slug: "eclipse-calendar-2026-12-27",
    relPath: "results/eclipse-calendar-2026-12-27/README.md",
    kind: "Discovery release",
    featured: false,
    order: -2.5,
    summary:
      "Checks the 163 new eclipsing stars in the TESS images and predicts their eclipses in 2027. 152 dips are on the correct star and none is on a neighbour.",
    keyTakeaways: [
      "152 of 163 dips are on the correct star. The other 11 are not decided.",
      "63 stars now have a period from the eclipses themselves, typically 200 times more exact than the Gaia period.",
      "The calendar has 1,610 eclipses of 161 stars in 2027.",
      "In a test with 45 hidden eclipses, the median miss is 1.8 minutes and 90% are within 8 minutes.",
    ],
    tags: ["eclipsing binaries", "ephemerides", "TESS", "Gaia DR4"],
    relatedSources: [
      { sourceId: "3404186685061564288", role: "G = 9.9, 17-day orbit, both eclipses timed" },
      { sourceId: "3493660130964683776", role: "G = 9.8, 68-day orbit, needs a second eclipse" },
    ],
  },
  {
    slug: "predicted-eclipses-2026-12-27",
    relPath: "results/predicted-eclipses-2026-12-27/README.md",
    kind: "Discovery release",
    featured: true,
    order: -2,
    summary:
      "Uses Gaia orbits to predict when one star crosses the other, and finds the dip in TESS data. 922 stars eclipse on the predicted date. 163 of them have no earlier record in our search.",
    keyTakeaways: [
      "922 of 5,976 stars eclipse on the predicted date. The same search on wrong dates gives 17 on average.",
      "163 stars have no earlier record that we found. 56 of them have periods above 100 days.",
      "Other groups ran similar searches in the same weeks. The table names the earlier record of each star.",
      "SIMBAD was not available for this check, so a few of the 163 stars can be known.",
    ],
    tags: ["eclipsing binaries", "astrometric orbits", "TESS", "Gaia DR4"],
    relatedSources: [
      { sourceId: "3493660130964683776", role: "68-day orbit, eccentricity 0.79, 12.5% dip" },
      { sourceId: "343551513429985536", role: "352-day orbit, 4.0% dip" },
    ],
  },
  {
    slug: "deep-timing-2026-12-27",
    relPath: "results/deep-timing-2026-12-27/README.md",
    kind: "Discovery release",
    featured: false,
    order: -1.5,
    summary:
      "Times 31,643 more stars with lighter companions and adds a stronger test. 15 signals follow the companion at the orbit phase that Gaia measured.",
    keyTakeaways: [
      "15 of 25 stars pass a new test: the signal must fit the orbit best at the phase that Gaia measured.",
      "The naked-eye star HR 6826 has four such signals, but a normal companion of its mass does not pulsate so fast.",
      "The companion of HR 6826 should cross in front of the star on 10 January 2028, plus or minus 3 days.",
      "Below 0.9 Msun the method does not work well: 4 stars pass and 4 pass with the orbit reversed.",
    ],
    tags: ["pulsating companions", "delta Scuti", "light travel time", "TESS", "Gaia DR4"],
    relatedSources: [
      { sourceId: "2109179141088143232", role: "HR 6826, four signals, mass ratio 2.37 ± 0.13" },
      { sourceId: "5287084198549723392", role: "Giant with a pulsating companion, 3,130-day orbit" },
    ],
  },
  {
    slug: "multi-clock-2026-12-27",
    relPath: "results/multi-clock-2026-12-27/README.md",
    kind: "Discovery release",
    featured: true,
    order: -1,
    summary:
      "Follows up to six signals per star. In 18 hidden companions, two to six separate signals agree on the mass ratio. The run adds 31 companion signals that the first timing run missed.",
    keyTakeaways: [
      "18 companions have two to six signals that agree on the ratio of the masses.",
      "31 more companions have a confirmed signal. 22 of them look like pulsating stars beside giants.",
      "In the best system, six signals weigh a 1.88 ± 0.13 Msun companion of a giant without a stellar model.",
      "9 stars pass with the orbit reversed. Most of them fit a visible star that pulsates, but a few detections can be false.",
    ],
    tags: ["pulsating companions", "delta Scuti", "light travel time", "TESS", "Gaia DR4"],
    relatedSources: [
      { sourceId: "2283713727094226944", role: "Six signals, mass ratio 1.220 ± 0.033" },
      { sourceId: "5537912212792483328", role: "Five signals, mass ratio 1.172 ± 0.048" },
    ],
  },
  {
    slug: "pair-clock-2026-12-25",
    relPath: "results/pair-clock-2026-12-25/README.md",
    kind: "Discovery release",
    featured: true,
    order: 0,
    summary:
      "Times the flicker of 11,108 heavy companions with TESS. In 101 systems the signal arrives early and late as the Gaia orbit of the companion requires. The test needs no eclipse.",
    keyTakeaways: [
      "101 signals come from the companion and not from the visible star. 4 stars pass when the orbit is reversed.",
      "60 of the 101 have no earlier timing record and no entry in the variable star index in our search.",
      "56 are pairs of stars. 21 look like pulsating stars beside red giants, with periods of 1.8 to 2.9 hours.",
      "In six stars the visible star flickers. The method must give -1 there and gives -0.97 ± 0.07.",
    ],
    tags: ["hidden triples", "delta Scuti", "light travel time", "TESS", "Gaia DR4"],
    relatedSources: [
      { sourceId: "5437474574366697088", role: "HD 81919: a hidden pair at magnitude 6.6" },
      { sourceId: "2283713727094226944", role: "Pulsator-like companion of a red giant, weighed by timing" },
    ],
  },
  {
    slug: "orbit-census-2026-12-25",
    relPath: "results/orbit-census-2026-12-25/README.md",
    kind: "Discovery release",
    featured: true,
    order: 1,
    summary:
      "Measures companion light for all 334,802 Gaia DR4 stars with a photocentre orbit and a velocity orbit. 863 heavy companions emit light but are too faint to be one star. They are candidate hidden close pairs.",
    keyTakeaways: [
      "86 of the 863 hidden-pair candidates contain a known eclipsing binary. Only 1 of 12,000 control stars does.",
      "19 companions of 1.2 to 1.5 Msun are dark after every test. Other authors had already listed all 19.",
      "Eight luminous companions are too faint for two main-sequence stars. A white dwarf with a faint star, or three stars, can explain them.",
      "Gaia-BHOI-065 gives eta = 0.273 ± 0.029, where a single black hole gives 1. This confirms an earlier refutation.",
    ],
    tags: ["hidden triples", "white dwarf", "photocentre", "radial velocity", "Gaia DR4"],
    relatedSources: [
      { sourceId: "3686039034776012672", role: "Luminous companion of 1.6 to 1.7 Msun, too faint for two stars" },
      { sourceId: "2922533968571295488", role: "Gaia-BHOI-065: black hole candidate with a luminous companion" },
    ],
  },
  {
    slug: "sb1-light-2026-12-25",
    relPath: "results/sb1-light-2026-12-25/README.md",
    kind: "Discovery release",
    featured: true,
    order: 2,
    summary:
      "Tests 151 published compact-object candidates for companion light. Of 16 open candidates that the data can judge, 15 have luminous companions and none is dark. J0107-2827, a published white dwarf candidate, also has a luminous companion.",
    keyTakeaways: [
      "15 of 16 judged open candidates emit companion light above 3 standard errors. The other one is undecided.",
      "J0107-2827 gives eta = 0.675 ± 0.038. A dark companion gives 1 and an equal main-sequence pair gives 0.65.",
      "J2034-5037 is dark. Its companion mass is 1.42 ± 0.03 Msun, in agreement with an earlier value from Mathur (2026).",
      "Eight of nine confirmed dark binaries return eta = 1 within 1.7 standard errors. The ninth has nine velocities and gives a false result.",
      "Gaia's own orbit table gives the same eta within 0.021 for the 14 open candidates with usable orbits.",
    ],
    tags: ["hidden triples", "white dwarf", "photocentre", "radial velocity", "Gaia DR4"],
    relatedSources: [
      { sourceId: "5033197892724532736", role: "J0107-2827: published white dwarf candidate with a luminous companion" },
      { sourceId: "6475655404885617920", role: "J2034-5037: dark companion of 1.42 Msun" },
    ],
  },
  {
    slug: "dilution-2026-12-25",
    relPath: "results/dilution-2026-12-25/README.md",
    kind: "Discovery release",
    featured: true,
    order: 3,
    summary:
      "Measures companion light for 104 stars by fitting the velocity amplitude separately from the photocentre orbit. Gives an inclination for the published white dwarf binary J1111+5515 and one new white dwarf candidate, HD 54621.",
    keyTakeaways: [
      "J1111+5515 had a published minimum companion mass of 1.367 Msun. The Gaia positions give an inclination of 93.0 ± 1.0 degrees, so the companion mass is 1.37 ± 0.03 Msun.",
      "The companion of J1111+5515 adds no measurable light (eta = 1.006 ± 0.013). A close pair of main-sequence stars would give 0.90 to 0.95.",
      "HD 54621 has a 0.88 Msun companion and no orbit in the checked catalogs. One main-sequence star is disfavoured. A pair of M dwarfs remains possible.",
      "The earlier joint fit assumed dark companions. That assumption gave wrong masses for four stars, including BH-048 (0.79 to 1.21 Msun).",
      "A search for lensing by J1111+5515 in TESS sector 75 is inconclusive.",
    ],
    tags: ["photocentre", "white dwarf", "epoch astrometry", "radial velocity", "Gaia DR4"],
    relatedSources: [
      {
        sourceId: "843829411442724864",
        role: "J1111+5515 (BH-011): published white dwarf binary, inclination and light limit measured here",
      },
      {
        sourceId: "3044496711763420288",
        role: "HD 54621 (BH-042): new white dwarf candidate, unconfirmed",
      },
      {
        sourceId: "2572477297664367360",
        role: "TYC 622-1301-1 (BH-048): the companion emits light, mass corrected",
      },
    ],
  },
  {
    slug: "academic-scholarly-papers-2026-12-13",
    relPath: "results/academic-2026-12-13/README.md",
    kind: "Methods & validation",
    featured: true,
    order: 5,
    summary:
      "Replays all 167 screened Gaia DR4 sources under strict convergence, exact-mask, and posterior diagnostics, adds the bounded Scholarly Review prior-work stage, and seals three checked unsubmitted companion reports backed by 3,878 verified evidence values.",
    keyTakeaways: [
      "Strict numerical replay retains 48 primary screening passes from 167 screened sources, keeps 12 explicit fit errors in the denominator, and blocks all 167 sources from automated draft generation (0 qualified drafts, 0 confirmed new discoveries).",
      "Scholarly Review audits all 48 primary passes across three Gaia two-body orbit tables (finding reported orbits for 33 systems and no match within scope for 15) alongside 678 Crossref, arXiv, and unavailable ADS search entries.",
      "Three checked unsubmitted companion reports (catalog audit, 6 pp.; methods and validation, 8 pp.; prior-work audit, 8 pp.) share evidence across 43 claims, 3,878 SHA-256-verified evidence values, and 7 reproducible vector figures.",
      "Two former screening passes (5383818303849948544 and 5518145394599285248) drop out after enforcing required clipped-refit convergence and Jacobian rank checks; all 22 retained joint chains carry an unresolved autocorrelation tail (ESS recorded as 0).",
    ],
    tags: [
      "academic audit",
      "scholarly review",
      "companion reports",
      "claim ledger",
      "prior-catalog audit",
      "Gaia DR4",
    ],
    relatedSources: [
      {
        sourceId: "1864682733293254016",
        role: "Case comparison (BH-023): DR3 astrometric orbit (210.963 d) and DR4 SB1 (211.885 d) recovered; earlier draft archived after incomplete alias search",
      },
      {
        sourceId: "4478420918484111360",
        role: "Case comparison (BH-015 / HR 6902): DR4 supplementary combined orbit (385.086 d) and SB9 sequence 1050; earlier draft archived after incomplete alias search",
      },
      {
        sourceId: "2019208922116329856",
        role: "Recovery control (BH-039 / HD 344394): DR3 combined 132.327 d orbit recovered locally at 132.248 d; posterior mixing unresolved",
      },
      {
        sourceId: "2572477297664367360",
        role: "Open lead (BH-048 / TYC 622-1301-1): 110.030 d fit with a 2004 lunar-occultation observing log (no detection); odd/even error and unresolved posterior mixing",
      },
    ],
    extraSubReportPaths: [
      "results/scholarly-2026-12-13/README.md",
      "docs/academic-audit-2026-12-13/README.md",
      "docs/academic-audit-2026-12-13/numerics.md",
      "docs/academic-audit-2026-12-13/ingestion.md",
      "docs/scholarly-review-2026-12-13/README.md",
      "docs/scholarly-review-2026-12-13/portal.md",
    ],
  },
  {
    slug: "broadening-2026-12-12",
    relPath: "results/broadening-2026-12-12/README.md",
    kind: "Discovery release",
    featured: true,
    order: 10,
    summary:
      "Repairs four broadened Gaia DR4 TAP niche queries, harvests 66 targets via ESA's DR4 CDN VOParquet repository, and adds 12 primary passes (BH-039 through BH-050) alongside null yields in the white-dwarf and M-dwarf searches.",
    keyTakeaways: [
      "Harvested 66 fresh targets across four broadened niches; 12 pass primary screening (6 blind DR3 NSS recoveries or 3D upgrades and 6 leads with no prior orbit in checked Gaia DR4, DR3, SIMBAD, or SB9 catalogs).",
      "Bright white-dwarf (0/18) and nearby M-dwarf (0/18) searches produced honest null yields; strong nearby M-dwarf signals exceed the 5.5-year DR4 baseline and are absorbed by acceleration or jerk nulls.",
      "Documented three explicit caveats: BH-047 (HD 194153) is a reddened B1Iab supergiant rather than a metal-poor giant, BH-049 fails the 1-year parallax-degeneracy check (rv_dBIC = 1.7), and BH-050 fails LOTO stability (4.78 sigma) at e = 0.936.",
      "All 12 new candidates carry dark_companion_exclusion = UNAVAILABLE without a DR4 SB1 dilution ratio, so strict publication filtering holds them in excluded_systems.json while retaining all 50 candidates in the main catalog.",
    ],
    tags: [
      "Gaia DR4",
      "VOParquet CDN",
      "discovery run",
      "null yield",
      "prior-catalog audit",
    ],
    relatedSources: [
      {
        sourceId: "2572477297664367360",
        role: "Top new lead (9 PASS, 0 WARN, 0 FAIL, 1 UNAVAILABLE among tested checks)",
      },
      {
        sourceId: "5383818303849948544",
        role: "Historical triple candidate. A separate Gaia RV fit recovered a 39.795 d period. The hierarchy remains unconfirmed.",
      },
      {
        sourceId: "2061024551888440064",
        role: "Supergiant caveat: B1Iab star misclassified as metal-poor by Gaia GSP-Phot",
      },
      {
        sourceId: "2167341760020320128",
        role: "Verification FAIL: 365.61 d period sits 0.1% from 1 year with weak RV support",
      },
      {
        sourceId: "5383315827036173696",
        role: "Verification FAIL: high-eccentricity DR3 recovery (e = 0.936) fails LOTO stability",
      },
    ],
  },
  {
    slug: "verification-2026-12-12",
    relPath: "results/verification-2026-12-12/README.md",
    kind: "Methods & validation",
    featured: true,
    order: 20,
    summary:
      "Evaluates 101 screened sources under the research-draft v1 qualification gate with three-fold chronological holdout prediction tests, producing two evidence-bound local drafts for known Gaia SB1 binaries and blocking 99 sources.",
    keyTakeaways: [
      "Reviewed 101 sources under research-draft v1: 2 qualify as READY and produce local unsubmitted drafts, while 99 remain BLOCKED with recorded reasons.",
      "Both qualifying sources (BH-023 and BH-015) are known Gaia SB1 binaries; each dossier binds Markdown, AASTeX 7.0.2, claim-ledger.json, references.json, and SHA-256 hashes to exact input digests.",
      "Three chronological holdout folds refit orbit and acceleration-null models on training transits; held-out RMS drops from 1.6551 to 0.053178 mas for 1864682733293254016 and from 1.1928 to 0.13784 mas for 4478420918484111360.",
      "Source 4806196806567227008 failed to converge in its middle training fold and stays recorded as ERROR; unchanged-input replay reused both valid bundles and retried the error without promoting it.",
    ],
    tags: [
      "verification",
      "chronological holdout",
      "claim ledger",
      "provenance",
      "research drafts",
    ],
    relatedSources: [
      {
        sourceId: "1864682733293254016",
        role: "Qualified local draft: held-out RMS 0.053178 mas vs 1.6551 mas acceleration null",
      },
      {
        sourceId: "4478420918484111360",
        role: "Qualified local draft: held-out RMS 0.13784 mas vs 1.1928 mas acceleration null",
      },
      {
        sourceId: "4806196806567227008",
        role: "Middle holdout fold reached evaluation budget; recorded as ERROR and blocked",
      },
    ],
  },
  {
    slug: "rv-modes-2026-12-12",
    relPath: "results/rv-modes-2026-12-12/README.md",
    kind: "Methods & validation",
    featured: true,
    order: 30,
    summary:
      "Adds an alternate radial-velocity period search on identical observations, retaining 222 distinct local fits across 22 sources, exposing six near-tied period rankings, and testing sparse-cadence recovery across 90 paired simulations.",
    keyTakeaways: [
      "Retained 222 distinct RV fits across 22 sources (803 valid Gaia RV observations) without altering any of the 101 primary screening verdicts; 20 of 264 starts hit evaluation budgets and 8 searches are flagged incomplete.",
      "Six sources show a separation below 2 BIC units between their top two RV periods, demonstrating that single-mode summaries hide plausible orbital aliases.",
      "Reproduced the TYC 3143-2169-1 ambiguity (93.6399 d vs 8.0443 d, 0.175 BIC gap on 20 blend-filtered RVs); removing one outlier-flagged point reverses the ranking.",
      "Independent bracketed Kepler replay verified all 222 orbit fits and 40,182 predicted velocities to within 4.90e-11 in BIC and 1.86e-7 km/s in velocity.",
    ],
    tags: [
      "radial velocity",
      "period aliases",
      "multimodal search",
      "calibration",
      "Kepler solver",
    ],
    relatedSources: [
      {
        sourceId: "106051542927008128",
        role: "Ambiguous RV periods: 5.3231 d vs 1.5686 d (0.039 BIC gap)",
      },
      {
        sourceId: "1409536042377187072",
        role: "Ambiguous RV periods: 5.1631 d vs 2.5125 d (1.453 BIC gap)",
      },
      {
        sourceId: "4009121799224513280",
        role: "Ambiguous RV periods: 6.3383 d vs 3587.9792 d (1.234 BIC gap)",
      },
      {
        sourceId: "5406865785567348480",
        role: "Ambiguous RV periods: 1.5140 d vs 2.1160 d (1.777 BIC gap)",
      },
    ],
  },
  {
    slug: "release-2026-12-12",
    relPath: "results/release-2026-12-12/README.md",
    kind: "Methods & validation",
    featured: true,
    order: 40,
    summary:
      "Locks exact CCD and RV observation masks into every fit, cross-checks the along-scan forward model against orbitize! on Gaia BH3, calibrates primary-plus-residual searches across 728 trials, and adds chronological VIMO eclipse-motion tests.",
    keyTakeaways: [
      "Retained exact CCD and RV observation masks for all 98 usable fits; auditing 38 posteriors corrected two transit-selection mismatches (including BH-018: 65 reconstructed vs 89 retained transits, shifting median P from 1725.53 to 1778.26 d).",
      "Cross-checked six fixed Gaia BH3 orbit cases against orbitize! with a maximum along-scan difference of 7.24e-12 mas, while showing transit-reduction choices shift positions by up to 0.0535 mas.",
      "A frozen 728-trial experiment over 91 Gaia cadences showed scan-angle bias triggers 22 primary alerts (all caught on original positions), while primary subtraction allows 4 of 7 residual alerts to pass scan-angle checks.",
      "Implemented all six Gaia geometric eclipsing-binary light curves and the VIMO 1 - C/F(t) photocentre factor, freezing a disjoint 100/100 VIMO development/evaluation split.",
    ],
    tags: [
      "exact observation masks",
      "orbitize!",
      "residual calibration",
      "VIMO",
      "eclipse motion",
    ],
    relatedSources: [
      {
        sourceId: "4883510895115548928",
        role: "Mask audit corrected 65 to 89 transits; VIMO held-out RMS 0.0700 vs 0.3617 mas",
      },
      {
        sourceId: "4632931233072288896",
        role: "Development eclipse control (TYC 9353-516-1): held-out RMS 0.0407 vs 0.1811 mas",
      },
      {
        sourceId: "1977099276019785984",
        role: "Weak eclipse-motion control: held-out RMS 0.1508 vs 0.1560 mas",
      },
    ],
  },
  {
    slug: "engine-2026-12-12",
    relPath: "results/engine-2026-12-12/README.md",
    kind: "Methods & validation",
    featured: false,
    order: 50,
    summary:
      "Reprocesses all 101 retained fits with explicit UNAVAILABLE and ERROR evidence states, third-harmonic scan-angle PSF checks, proper bounded posterior priors, five-table DR4 NSS queries, and full residual coverage.",
    keyTakeaways: [
      "Reprocessed 101 retained fits with identical primary screening passes (38 passed, 60 usable rejections, 3 fit errors) while raising residual-search coverage from 28 to all 98 usable fits.",
      "Separated UNAVAILABLE, NOT_APPLICABLE, and ERROR states from PASS across all ten verification checks and queried five Gaia DR4 NSS tables for 334 sources (134 targets plus 200 VIMO controls).",
      "Added third-harmonic scan-angle diagnostics for marginally resolved pairs, bounded periodic posterior priors with isotropic inclination priors, and per-target resumable fit signatures.",
      "Primary-only calibration returned 0/40 null alerts (7.22% one-sided 95% upper bound), 46/90 injection recoveries (0/18 at 3200 d), and 7/7 adversarial rejections.",
    ],
    tags: [
      "evidence states",
      "PSF harmonics",
      "posterior priors",
      "resumability",
      "five-table NSS",
    ],
    relatedSources: [
      {
        sourceId: "2077494755035436416",
        role: "Rejected primary with 94.406 d residual lead (retains blend-flagged velocity caveat)",
      },
      {
        sourceId: "2103564828559484544",
        role: "Rejected primary with 26.367 d residual period lead",
      },
    ],
  },
  {
    slug: "deep-2026-12-12",
    relPath: "results/deep-2026-12-12/README.md",
    kind: "Discovery release",
    featured: false,
    order: 60,
    summary:
      "Recovers the BH-018 eclipse clock independently from NEOWISE infrared and ASAS-SN optical photometry, tests simultaneous eclipse-plus-orbit motion across five time blocks, and identifies TYC 9353-516-1 as a second motion candidate.",
    keyTakeaways: [
      "Independent period searches of 253 NEOWISE pairs (1.361484 d) and 393 ASAS-SN V points (1.361492 d) recover the BH-018 eclipse cycle without Gaia timing.",
      "Five chronological time-block predictions for BH-018 drop pooled Gaia RMS from 0.3584 mas (orbit only) to 0.0675 mas (ASAS-SN clock), 0.0708 mas (Gaia clock), and 0.0711 mas (NEOWISE clock).",
      "The secondary-to-primary fractional flux-loss ratio in BH-018 is 3.35 times higher in NEOWISE infrared than in ASAS-SN V (16th-84th percentile 2.80-3.78); SB1 velocity amplitude (16.9 +- 1.6 km/s) favors the third star as the dominant line source.",
      "Applying the joint diagnostic to six eclipse systems identifies TYC 9353-516-1 (0.1643 to 0.0414 mas across all five blocks) alongside weaker and negative controls.",
    ],
    tags: [
      "eclipse motion",
      "NEOWISE",
      "ASAS-SN",
      "hierarchical triples",
      "BH-018",
    ],
    relatedSources: [
      {
        sourceId: "4883510895115548928",
        role: "Primary eclipse-motion candidate (BH-018): 1.3615 d inner eclipses on a 1776 d outer orbit",
      },
      {
        sourceId: "4632931233072288896",
        role: "Second strong eclipse-motion candidate (TYC 9353-516-1): near mass/light cancellation",
      },
      {
        sourceId: "4702006058222771072",
        role: "Control system: improves in only 3 of 5 chronological blocks",
      },
    ],
  },
  {
    slug: "creative-2026-12-12",
    relPath: "results/creative-2026-12-12/README.md",
    kind: "Discovery release",
    featured: false,
    order: 70,
    summary:
      "Tests eclipse-dependent photocentre shifts in BH-018, searches rejected primary residuals for second periods, runs NEOWISE infrared variability checks on four candidates, and audits cached Gaia G-band columns.",
    keyTakeaways: [
      "Training-only five-block eclipse-motion modeling on BH-018 (102 transit normal points) cuts pooled astrometric RMS from 0.266 to 0.136 mas, with every block improving.",
      "Residual second-orbit screening across 98 usable fits produces four passes — all from rejected primary fits — including a known 50.226 d SB1 period and a 94 d lead in TYC 3143-2169-1 sensitive to blend-flagged velocities.",
      "Eight fixed-period NEOWISE tests (1,528 exposures in 86 visits) across four earlier candidates detect no modulation above reference thresholds; sparse visits leave brief periastron windows unsampled.",
      "An input audit showed all 101 cached astrometry files repeat one constant g_mag value, stopping contemporaneous brightness-centroid tests instead of reporting a false constant-star claim.",
    ],
    tags: [
      "eclipse motion",
      "residual orbits",
      "NEOWISE",
      "input audit",
      "negative test",
    ],
    relatedSources: [
      {
        sourceId: "4883510895115548928",
        role: "Eclipse-dependent photocentre displacement detected across 102 transit normal points",
      },
      {
        sourceId: "5406865785567348480",
        role: "NEOWISE variability null test (BH-006): closest visit median sits 27 d from periastron",
      },
    ],
  },
  {
    slug: "run-2026-12-12",
    relPath: "results/run-2026-12-12/README.md",
    kind: "Negative result & audit",
    featured: false,
    order: 80,
    summary:
      "Documents an ESA DataLink HTTP 500 outage that halted epoch downloads with zero new orbits fitted, while completing a five-table DR4/DR3 prior-catalog audit, a 33-target retry manifest, and a ten-check reassessment of earlier passes.",
    keyTakeaways: [
      "Zero new orbits were fitted because ESA DataLink returned six HTTP 500 errors and three interrupted calls; all 101 retained fits and 27 pending targets remain intact.",
      "Auditing pending targets across five Gaia DR4 tables and DR3 found 19 with published period fields (9 of 10 acceleration sources also appear in nss_multiple_orbits) and identified six fresh metadata targets for a 33-target retry queue.",
      "Reassessing the seven 11 December screening passes under the ten-check verifier returned 3 PASS, 1 WARN, and 3 FAIL, moving 20 Ari (BH-036) from WARN to FAIL on weak RV support and large residuals.",
      "Preserved request logs, UTC timestamps, response hashes, and offline validation checks so failed archive queries are never mistaken for scientific null results.",
    ],
    tags: [
      "negative result",
      "ESA DataLink outage",
      "prior-catalog audit",
      "reassessment",
      "retry queue",
    ],
    relatedSources: [
      {
        sourceId: "106051542927008128",
        role: "Reassessed from WARN to FAIL (20 Ari / BH-036) due to weak RV support and large residuals",
      },
      {
        sourceId: "1741667001544338176",
        role: "Retained PASS in reassessment; RV consistency check noted as N/A without epoch RVs",
      },
      {
        sourceId: "4806196806567227008",
        role: "Retained PASS in reassessment; DataLink control probe confirmed service outage",
      },
    ],
  },
  {
    slug: "search-2026-12-11",
    relPath: "results/search-2026-12-11.md",
    kind: "Discovery release",
    featured: false,
    order: 90,
    summary:
      "Initial bounded 17-target Gaia DR4 screening run yielding seven primary passes, three eight-check verification passes (including two unconfirmed orbital leads), a targeted 94.5-day alias test, and a harvest queue reservation fix.",
    keyTakeaways: [
      "Fitted 17 previously queued targets: 7 passed primary screening and 3 passed all eight baseline verification checks (known binary HD 106398 plus unconfirmed leads BH-035 and BH-034).",
      "A targeted 36-start fixed-period profile on TYC 1124-824-1 (BH-034, P = 93.385 d) disfavored the 94.5 d scan-law multiple by 96.451 BIC units (92.340 after period-selection penalty), with RV confirmation still required.",
      "Fixed a reversed-axis plotting defect in starnoodle/plots.py that collapsed sky-plane orbit panels and reserved the first slot of bounded harvests for unattempted astrometry targets.",
      "Audited all 31 baseline screening passes and 44 pending targets against DR3 NSS, establishing that screening tiers describe fit quality and must be read separately from verification verdicts.",
    ],
    tags: [
      "Gaia DR4",
      "baseline search",
      "alias profile",
      "harvest queue",
      "orbit plots",
    ],
    relatedSources: [
      {
        sourceId: "4806196806567227008",
        role: "Long-period lead (BH-035, 2665.89 d, 40 RVs, 0.71 cycles covered)",
      },
      {
        sourceId: "1741667001544338176",
        role: "Short-period astrometric lead (BH-034, TYC 1124-824-1, 93.385 d; DR3 accel only)",
      },
      {
        sourceId: "4003416983143535104",
        role: "Known binary recovery (BH-032, HD 106398)",
      },
      {
        sourceId: "5409048316153889792",
        role: "Retained follow-up candidate (BH-002, high eccentricity e = 0.936)",
      },
    ],
    extraSubReportPaths: [
      "results/screening-2026-12-11/README.md",
      "results/audit/README.md",
      "results/harvest-validation.md",
    ],
  },
  {
    slug: "research-2026-12-12",
    relPath: "docs/research-2026-12-12/README.md",
    kind: "Research strategy",
    featured: false,
    order: 100,
    summary:
      "Comparative technical review of orbitize!, orvara, The Joker, PHOEBE, ellc, and Gaia VIMO that orders seven implementation work packages (R1-R7) and sets falsifiable false-alert and recovery gates before scaling search volume.",
    keyTakeaways: [
      "Establishes the core principle: make every orbital claim testable before expanding search volume, separating missing evidence from passing tests.",
      "Maps external solvers to matched-data roles (orbitize! for DR4 along-scan forward checks, The Joker for sparse RV aliases, ellc and PHOEBE for physical eclipse tests) rather than blind replacement.",
      "Defines concrete release gates: at least 299 independent null trials for a one-sided 95% false-alert upper bound below 1% (vs 7.22% from 0/40 trials), plus 300 nulls per contaminant class for eclipse motion.",
      "Requires disjoint development and evaluation VIMO cohorts so development targets (BH-018, TYC 9353-516-1, and deep controls) never serve as unseen validation.",
    ],
    tags: [
      "research strategy",
      "orbitize!",
      "The Joker",
      "VIMO",
      "release criteria",
    ],
    relatedSources: [
      {
        sourceId: "4883510895115548928",
        role: "Designated development target (BH-018): requires time-resolved spectra and new eclipse epochs",
      },
      {
        sourceId: "4632931233072288896",
        role: "Designated development target (TYC 9353-516-1): test inferred mass/light cancellation",
      },
    ],
  },
  {
    slug: "verification-standards-2026-12-12",
    relPath: "docs/verification-standards-2026-12-12/README.md",
    kind: "Research strategy",
    featured: false,
    order: 110,
    summary:
      "Synthesizes 17 primary astronomical, statistical, and AAS publication references to define the READY vs BLOCKED qualification policy for local research drafts, chronological holdout rules, and IVOA/FAIR provenance handoff.",
    keyTakeaways: [
      "Defines research-draft v1 (starnoodle/qualification.py): READY permits an unsubmitted local draft about a candidate orbit, while BLOCKED retains evidence and explicit blocker reasons; neither permits submission.",
      "Requires ten distinct passing verification checks, complete five-table DR4 NSS coverage, matched exact observation masks, ordered local posteriors (ESS >= 50), and positive log-score gain across all three chronological holdouts.",
      "Summarizes four mechanisms that can overturn a candidate: scan-angle aliases (Holl et al.), selection-induced false alarms (Baluev; El-Badry et al.), fragile RV mode rankings, and prior literature precedence.",
      "Records AAS ethics, Research Notes of the AAS constraints (1,500 words, one figure or table), NASA Exoplanet Archive peer-review criteria, and IVOA/FAIR provenance bindings.",
    ],
    tags: [
      "verification standards",
      "AAS policy",
      "RNAAS",
      "IVOA provenance",
      "FAIR data",
    ],
    relatedSources: [],
  },
];

function unescapeMarkdownText(text: string): string {
  return text
    .replace(/\\([_*()[\]])/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTitle(md: string, fallback: string): string {
  for (const rawLine of md.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("# ")) {
      return unescapeMarkdownText(line.slice(2));
    }
  }
  return fallback;
}

function extractHeadings(md: string): DocumentHeading[] {
  const headings: DocumentHeading[] = [];
  const seen = new Map<string, number>();
  let inCode = false;

  for (const rawLine of md.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("```")) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    let level: 2 | 3 | null = null;
    let rawText = "";
    if (line.startsWith("## ")) {
      level = 2;
      rawText = line.slice(3);
    } else if (line.startsWith("### ")) {
      level = 3;
      rawText = line.slice(4);
    }
    if (level !== null) {
      const text = unescapeMarkdownText(rawText);
      const base = slugifyHeading(text) || "section";
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count}`;
      headings.push({ level, text, id });
    }
  }

  return headings;
}

function countWords(md: string): number {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
}

function extractDate(relPath: string): string {
  const m = relPath.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : "2026-12-12";
}

function collectSubReports(
  spec: CuratedPostSpec,
  allDocs: ResearchDocumentMeta[]
): ResearchSubReport[] {
  const matched = new Map<string, ResearchDocumentMeta>();

  if (spec.relPath.endsWith("/README.md")) {
    const dirPrefix = `${path.posix.dirname(spec.relPath)}/`;
    for (const doc of allDocs) {
      if (doc.relPath === spec.relPath) continue;
      if (doc.category === "draft") continue;
      if (doc.relPath.startsWith(dirPrefix)) {
        matched.set(doc.relPath, doc);
      }
    }
  }

  if (spec.extraSubReportPaths) {
    for (const extraRel of spec.extraSubReportPaths) {
      const doc = allDocs.find((d) => d.relPath === extraRel);
      if (doc) {
        matched.set(doc.relPath, doc);
      }
    }
  }

  return Array.from(matched.values())
    .sort((a, b) => a.relPath.localeCompare(b.relPath))
    .map((doc) => ({
      slug: doc.slug.join("/"),
      relPath: doc.relPath,
      href: doc.href,
      title: doc.title,
      excerpt: doc.excerpt,
      wordCount: doc.wordCount,
      readMinutes: doc.readMinutes,
    }));
}

function resolveSourceHighlights(
  specs: SourceRefSpec[],
  discoveriesById: Map<string, Discovery>,
  rejectedById: Map<string, RejectedCandidate>
): ResearchSourceHighlight[] {
  return specs.map((ref) => {
    const disc = discoveriesById.get(ref.sourceId);
    if (disc) {
      return {
        sourceId: ref.sourceId,
        role: ref.role,
        inCatalog: true,
        catalogStatus: "passed",
        href: `/star/${ref.sourceId}`,
        designation: disc.designation ?? null,
        simbadId: disc.simbad_id ? disc.simbad_id.replace(/\s+/g, " ").trim() : null,
        tier: disc.tier,
        mode: disc.mode,
        periodDays: Number.isFinite(disc.period) ? disc.period : null,
        eccentricity: Number.isFinite(disc.eccentricity) ? disc.eccentricity : null,
        semiMajorAxisMas: Number.isFinite(disc.semi_major_axis)
          ? disc.semi_major_axis
          : null,
        verificationStatus: disc.verification?.overall_status ?? null,
      };
    }

    const rej = rejectedById.get(ref.sourceId);
    if (rej) {
      return {
        sourceId: ref.sourceId,
        role: ref.role,
        inCatalog: false,
        catalogStatus: "rejected",
        href: null,
        designation: null,
        simbadId: null,
        tier: rej.tier || null,
        mode: rej.mode || null,
        periodDays: Number.isFinite(rej.period) ? rej.period : null,
        eccentricity: Number.isFinite(rej.eccentricity) ? rej.eccentricity : null,
        semiMajorAxisMas: null,
        verificationStatus: null,
      };
    }

    return {
      sourceId: ref.sourceId,
      role: ref.role,
      inCatalog: false,
      catalogStatus: "external",
      href: null,
      designation: null,
      simbadId: null,
      tier: null,
      mode: null,
      periodDays: null,
      eccentricity: null,
      semiMajorAxisMas: null,
      verificationStatus: null,
    };
  });
}

function loadCatalogIndex(): {
  discoveriesById: Map<string, Discovery>;
  rejectedById: Map<string, RejectedCandidate>;
} {
  const discoveriesById = new Map<string, Discovery>();
  const rejectedById = new Map<string, RejectedCandidate>();
  try {
    const catalog = loadLiveCatalog();
    for (const d of catalog.discoveries) {
      discoveriesById.set(d.source_id, d);
    }
    for (const r of catalog.rejected) {
      rejectedById.set(r.source_id, r);
    }
  } catch {
    // Allow graceful fallback if discoveries.json is absent in minimal test setups.
  }
  return { discoveriesById, rejectedById };
}

function buildResearchPathToHrefMap(
  allDocs: ResearchDocumentMeta[]
): Record<string, string> {
  const map = buildRelPathToHrefMap(allDocs);
  for (const spec of CURATED_POSTS) {
    map[spec.relPath] = `/research/${spec.slug}`;
  }
  return map;
}

function buildPostMeta(
  spec: CuratedPostSpec,
  repoRoot: string,
  allDocs: ResearchDocumentMeta[],
  discoveriesById: Map<string, Discovery>,
  rejectedById: Map<string, RejectedCandidate>
): { meta: ResearchPostMeta; content: string } | null {
  const absPath = path.resolve(repoRoot, spec.relPath);
  if (!absPath.startsWith(repoRoot + path.sep) || !fs.existsSync(absPath)) {
    return null;
  }

  let content: string;
  try {
    content = fs.readFileSync(absPath, "utf8");
  } catch {
    return null;
  }

  const docMeta = allDocs.find((d) => d.relPath === spec.relPath) ?? null;
  const wordCount = docMeta?.wordCount ?? countWords(content);
  const readMinutes = docMeta?.readMinutes ?? Math.max(1, Math.round(wordCount / 220));
  const title = docMeta?.title ?? extractTitle(content, spec.slug);
  const excerpt = docMeta?.excerpt ?? spec.summary;
  const subReports = collectSubReports(spec, allDocs);

  const meta: ResearchPostMeta = {
    slug: spec.slug,
    href: `/research/${spec.slug}`,
    libraryHref: docMeta?.href ?? `/papers/reports/${spec.slug}`,
    relPath: spec.relPath,
    title,
    kind: spec.kind,
    date: docMeta?.date ?? extractDate(spec.relPath),
    featured: spec.featured,
    order: spec.order,
    summary: spec.summary,
    excerpt,
    keyTakeaways: spec.keyTakeaways,
    tags: spec.tags,
    wordCount,
    readMinutes,
    subReportCount: subReports.length,
    subReports,
    relatedSources: resolveSourceHighlights(
      spec.relatedSources,
      discoveriesById,
      rejectedById
    ),
  };

  return { meta, content };
}

export function listResearchPosts(): ResearchPostMeta[] {
  const repoRoot = resolveRepoRoot();
  const allDocs = listResearchDocuments();
  const { discoveriesById, rejectedById } = loadCatalogIndex();

  const posts: ResearchPostMeta[] = [];
  for (const spec of CURATED_POSTS) {
    const built = buildPostMeta(
      spec,
      repoRoot,
      allDocs,
      discoveriesById,
      rejectedById
    );
    if (built) {
      posts.push(built.meta);
    }
  }

  posts.sort((a, b) => a.order - b.order);
  return posts;
}

export function getResearchPostBySlug(slug: string): ResearchPost | null {
  const spec = CURATED_POSTS.find((item) => item.slug === slug);
  if (!spec) return null;

  const repoRoot = resolveRepoRoot();
  const allDocs = listResearchDocuments();
  const { discoveriesById, rejectedById } = loadCatalogIndex();

  const built = buildPostMeta(
    spec,
    repoRoot,
    allDocs,
    discoveriesById,
    rejectedById
  );
  if (!built) return null;

  return {
    ...built.meta,
    content: built.content,
    headings: extractHeadings(built.content),
    pathToHref: buildResearchPathToHrefMap(allDocs),
  };
}

export function getFeaturedResearchPosts(limit = 4): ResearchPostMeta[] {
  const all = listResearchPosts();
  const featured = all.filter((post) => post.featured);
  const selected = featured.length > 0 ? featured : all;
  return selected.slice(0, Math.max(0, limit));
}
