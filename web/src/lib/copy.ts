export interface MetricGlossaryEntry {
  key:
    | "tuwe"
    | "dbic_j"
    | "loto"
    | "ess"
    | "ruwe"
    | "a0"
    | "f_m"
    | "vimo"
    | "sb1_dilution"
    | "unavailable_vs_fail";
  symbol: string;
  term: string;
  unit: string;
  definition: string;
  threshold: string;
  limitNote: string;
}

export interface AudiencePathway {
  id: "catalog" | "research" | "audit";
  title: string;
  audience: string;
  description: string;
  primaryHref: string;
  primaryLabel: string;
  links: Array<{ label: string; href: string }>;
}

export interface PageCopySpec {
  title: string;
  lead: string;
  emptyState: string;
  caveat?: string;
}

export const METRIC_GLOSSARY: readonly MetricGlossaryEntry[] = [
  {
    key: "tuwe",
    symbol: "TUWE",
    term: "Transit Unit Weight Error",
    unit: "dimensionless",
    definition:
      "Measures the root-mean-square normalized residual across Gaia transit normal points after fitting the orbit.",
    threshold: "Primary vetting requires TUWE ≤ 3.0.",
    limitNote:
      "Values near 1.0 indicate well-modeled scatter; elevated values signal unmodeled motion, blends, or underestimated noise.",
  },
  {
    key: "dbic_j",
    symbol: "ΔBIC_j",
    term: "Bayesian Information Criterion gain over 9-parameter jerk null",
    unit: "BIC units",
    definition:
      "Quantifies how strongly the Keplerian orbit improves the astrometric likelihood over a 9-parameter cubic jerk model with independent excess jitter.",
    threshold: "Primary vetting requires ΔBIC_j ≥ 20 (alongside ΔBIC_single ≥ 25 and ΔBIC_accel ≥ 20).",
    limitNote:
      "Nominal BIC gaps compare local point estimates and do not supply calibrated posterior probabilities or survey false-alarm rates.",
  },
  {
    key: "loto",
    symbol: "LOTO",
    term: "Leave-One-Transit-Out stability",
    unit: "σ (max shift)",
    definition:
      "Refits the orbit after removing each high-leverage transit in turn and reports the largest resulting parameter shift in standard deviations.",
    threshold: "Verification flags shifts above 3σ as unstable.",
    limitNote:
      "High-eccentricity orbits with sparse periastron sampling can fail LOTO even when the full-sample fit has high ΔBIC_j.",
  },
  {
    key: "ess",
    symbol: "ESS",
    term: "Effective Sample Size",
    unit: "independent draws",
    definition:
      "Estimates the number of independent posterior draws obtained from Student-t importance sampling (12p/14p) or ensemble MCMC (13p joint fits).",
    threshold: "Draft qualification requires ESS ≥ 50; low-ESS chains are flagged below 100.",
    limitNote:
      "ESS evaluates local mixing around one mode and cannot detect missed distant period aliases.",
  },
  {
    key: "ruwe",
    symbol: "RUWE",
    term: "Renormalised Unit Weight Error",
    unit: "dimensionless",
    definition:
      "Gaia DR4 catalog goodness-of-fit indicator comparing a source's 5-parameter single-star astrometric residuals against stars of similar magnitude and color.",
    threshold: "Values above ~1.4 typically motivate binary target selection.",
    limitNote:
      "Elevated RUWE also arises from resolved neighbors, bright-star saturation, or photometric variability without an orbital companion.",
  },
  {
    key: "a0",
    symbol: "a0",
    term: "Photocentric semi-major axis",
    unit: "mas",
    definition:
      "Angular semi-major axis traced by the system's combined center of light on the sky during one orbital cycle.",
    threshold: "Primary vetting requires a0 / σ(a0) ≥ 5.",
    limitNote:
      "Luminous companions pull the photocentre toward the barycenter, so a0 is smaller than the primary star's true orbit a1 unless the companion is dark.",
  },
  {
    key: "f_m",
    symbol: "f(M)",
    term: "Astrometric mass function",
    unit: "M☉",
    definition:
      "Dynamical quantity (a0 / ϖ)³ / P² combining photocentric semi-major axis, parallax, and period to place a lower bound on companion mass for a dark secondary.",
    threshold: "Reported with statistical uncertainty plus Gaia parallax zero-point scaling 3 σ_ϖ / ϖ.",
    limitNote:
      "Unmodeled companion flux reduces a0 and biases f(M) downward; parallax zero-point errors of 0.017 mas propagate as fractional systematics.",
  },
  {
    key: "vimo",
    symbol: "VIMO",
    term: "Variability-Induced Motion in an Orbit",
    unit: "1 − C/F(t)",
    definition:
      "Couples a periodic eclipse light curve F(t) to an outer astrometric orbit so brightness drops shift the combined photocentre along the instantaneous separation vector.",
    threshold: "Evaluated by chronological time-block held-out RMS against orbit-only, blend, and scan-angle models.",
    limitNote:
      "Current fits use fixed geometric Gaia light curves rather than physical stellar-surface models and remain unpromoted without independent spectroscopy.",
  },
  {
    key: "sb1_dilution",
    symbol: "a0 / a1",
    term: "SB1 photocentric dilution ratio",
    unit: "dimensionless",
    definition:
      "Compares the astrometric photocentre orbit a0 against the spectroscopic primary orbit a1 from a single-lined spectroscopic binary solution to test whether the companion emits significant light.",
    threshold: "Dark-companion exclusion requires a0 / a1 ≥ 0.85, log g ≥ 3.8, and > 3σ exclusion of main-sequence starlight.",
    limitNote:
      "Unavailable whenever a target lacks a Gaia DR4 SB1 solution; an inner binary of faint stars can still mimic a dark companion without high-resolution spectra.",
  },
  {
    key: "unavailable_vs_fail",
    symbol: "UNAVAILABLE vs FAIL",
    term: "Missing evidence versus failed verification",
    unit: "check state",
    definition:
      "UNAVAILABLE marks a check whose required external data or archive field does not exist, whereas FAIL marks a completed test that violated a quantitative verification threshold.",
    threshold: "Neither state counts as PASS; strict publication cuts exclude both incomplete coverage and FAIL verdicts.",
    limitNote:
      "Separating missing coverage from failed tests prevents absent archival data or service outages from masquerading as scientific confirmation or refutation.",
  },
] as const;

export const METRIC_GLOSSARY_BY_KEY: Record<
  MetricGlossaryEntry["key"],
  MetricGlossaryEntry
> = Object.fromEntries(
  METRIC_GLOSSARY.map((entry) => [entry.key, entry])
) as Record<MetricGlossaryEntry["key"], MetricGlossaryEntry>;

export const AUDIENCE_PATHWAYS: readonly AudiencePathway[] = [
  {
    id: "catalog",
    title: "Inspect candidates and download catalogs",
    audience: "Binary-star, compact-object, and exoplanet observers",
    description:
      "Filter vetted Gaia DR4 orbits by tier, fit mode, verification verdict, and search niche, then export Astropy ECSV, IVOA VOTable, AASTeX tables, and per-star diagnostic dossiers.",
    primaryHref: "/catalog",
    primaryLabel: "Open candidate catalog",
    links: [
      { label: "Competing RV periods", href: "/velocities" },
      { label: "Submission data bundle", href: "/submission" },
    ],
  },
  {
    id: "research",
    title: "Read findings and methodology releases",
    audience: "Astronomers evaluating yields, caveats, and null results",
    description:
      "Review dated discovery reports, white-dwarf and M-dwarf null yields, orbitize! forward-model checks, VIMO eclipse-motion tests, and the research roadmap from tracked Markdown reports.",
    primaryHref: "/research",
    primaryLabel: "Browse research releases",
    links: [
      { label: "Publications and drafts", href: "/publications" },
      { label: "Full raw report library", href: "/papers" },
    ],
  },
  {
    id: "audit",
    title: "Audit verification code, calibration, and drafts",
    audience: "Peer reviewers and pipeline maintainers",
    description:
      "Check the ten-pillar verification matrix, synthetic null and injection calibration bounds, chronological holdout scores, claim ledgers, and SHA-256 artifact manifests.",
    primaryHref: "/verification",
    primaryLabel: "Inspect verification queue",
    links: [
      { label: "Methods and calibration", href: "/methods" },
      { label: "Engine architecture", href: "/architecture" },
    ],
  },
] as const;

export const LANDING_COPY = {
  title: "Gaia DR4 orbit discovery and verification",
  subtitle:
    "Stjarna fits astrometric, joint radial-velocity, and eclipse-motion orbits from Gaia DR4 epoch data, audits every candidate across ten evidence checks, and publishes machine-readable catalogs with explicit caveats.",
  primaryActionLabel: "Explore candidate catalog",
  primaryActionHref: "/catalog",
  secondaryActionLabel: "Read research releases",
  secondaryActionHref: "/research",
  evidenceBannerTitle: "Candidate status and verification scope",
  evidenceBannerBody:
    "Passing primary orbit cuts indicates a statistically favored Keplerian fit on Gaia DR4 epoch data. Compact-object, hierarchical-triple, and substellar candidates remain provisional until confirmed by independent spectroscopy and photometry.",
  sections: {
    pathwaysHeading: "Where to start",
    pathwaysLead:
      "Three entry points for observers planning follow-up, researchers reading release notes, and reviewers auditing verification criteria.",
    figuresHeading: "Live catalog population",
    figuresLead:
      "Orbital period, eccentricity, companion mass, and sky distribution plotted directly from results/discoveries.json with reference alias and baseline lines.",
    releasesHeading: "Latest research releases",
    releasesLead:
      "Dated search runs, negative results, cross-code comparisons, and verification audits backed by tracked repository reports.",
    publicationsHeading: "Publications and data releases",
    publicationsLead:
      "Unsubmitted RNAAS manuscript bundle, verification-qualified per-source drafts with claim ledgers, and machine-readable tables with SHA-256 checksums.",
    glossaryHeading: "Key pipeline metrics",
    glossaryLead:
      "Exact definitions, vetting thresholds, and known limits for the diagnostic quantities reported across Stjarna tables and star dossiers.",
  },
} as const;

export const RESEARCH_BLOG_COPY: PageCopySpec = {
  title: "Research releases",
  lead: "Chronological search runs, validation studies, honest null yields, and architecture strategy notes loaded directly from tracked repository reports.",
  emptyState:
    "No research reports match the active filter. Clear the category filter to view all tracked releases.",
  caveat:
    "Counts inside historical run reports reflect the catalog snapshot at the time of each run; live catalog totals appear in the observatory workbench.",
};

export const PUBLICATIONS_COPY = {
  title: "Publications and data releases",
  lead: "Manuscript drafts, verification-qualified candidate dossiers, machine-readable catalogs, BibTeX records, and technical standards generated from live repository files.",
  unsubmittedNotice:
    "All manuscripts and per-source drafts listed on this page are local, unsubmitted drafts. Author scientific review, contact details, disclosures, and independent observational follow-up remain required before journal submission.",
  tracks: {
    preprint: {
      title: "Catalog preprint and data release",
      description:
        "AASTeX 6.31 Research Note draft filtered to complete-coverage candidates, paired with Astropy ECSV, IVOA VOTable 1.4, Zenodo metadata, BibTeX citations, exclusion manifest, and SHA-256 digests.",
    },
    drafts: {
      title: "Verification-qualified candidate drafts",
      description:
        "Immutable per-source dossiers written only when a candidate passes all ten verification checks, complete five-table DR4 NSS queries, matched observation masks, local posterior bounds, and three-fold chronological holdout prediction.",
    },
    reports: {
      title: "Technical reports and verification standards",
      description:
        "Tracked methods documentation, external solver comparisons, qualification policy standards, and major release reports.",
    },
  },
  emptyState:
    "No publication artifacts were found in results/submission/, results/paper/, or results/verification-*/drafts/.",
} as const;

export const WORKBENCH_COPY: Record<
  | "catalog"
  | "architecture"
  | "methods"
  | "verification"
  | "velocities"
  | "submission"
  | "star",
  PageCopySpec
> = {
  catalog: {
    title: "Candidate catalog",
    lead: "Vetted Gaia DR4 astrometric, joint astrometry+RV, and hierarchical-triple orbit fits cross-matched against SIMBAD, VizieR, and five Gaia DR4 non-single-star tables.",
    emptyState:
      "No candidates match the selected tier, mode, niche, or verification filters.",
    caveat:
      "Screening tiers (GOLD, VERIFIED, PROVISIONAL) reflect fit quality and cadence coverage. Read ten-pillar verification verdicts separately before selecting follow-up targets.",
  },
  architecture: {
    title: "Engine architecture",
    lead: "End-to-end pipeline map from sliced Gaia DR4 TAP target selection through variable-projection solvers, diagnostic branches, ten-pillar verification, and SHA-256 publication export.",
    emptyState:
      "Architecture telemetry is unavailable because starnoodle modules or catalog outputs could not be read.",
  },
  methods: {
    title: "Methods and calibration",
    lead: "Forward-model formulation, Gaia DR4 NSS benchmark pull residuals, synthetic null and injection recovery bounds, parallax zero-point systematics, and adversarial test results.",
    emptyState:
      "Calibration outputs (results/paper/calibration.json) have not been exported yet.",
    caveat:
      "Synthetic null trials (0/40 alerts, 7.22% one-sided 95% upper bound) test repeated cadences for primary astrometric vetting only and do not establish a survey-wide false-discovery rate.",
  },
  verification: {
    title: "Verification and qualification queue",
    lead: "Evidence-bound READY vs BLOCKED qualification decisions combining ten-pillar checks, input digests, exact observation masks, and three-fold chronological held-out prediction tests.",
    emptyState:
      "Verification snapshot (results/verification-pipeline.json) is missing or failed schema validation.",
    caveat:
      "A READY verdict permits writing a local, unsubmitted research draft about a candidate orbit. It does not establish novelty, companion identity, or independent confirmation.",
  },
  velocities: {
    title: "Competing radial-velocity orbits",
    lead: "Multi-mode RV period rankings fitted on identical Gaia DR4 epoch velocities, exposing near-tied aliases and maximum velocity divergence epochs for both passed and rejected primary targets.",
    emptyState:
      "No targets with scored radial-velocity mode comparisons are present in results/discoveries.json.",
    caveat:
      "Displayed BIC gaps compare RV-only local optima on fixed observations. They do not assign global posterior probabilities or alter primary astrometric tiers.",
  },
  submission: {
    title: "Submission bundle",
    lead: "Strict publication subset retaining only candidates with zero verification failures, complete ten-pillar and five-table DR4 NSS coverage, zero published DR4 astrometric orbits, and consistent SB1 eccentricities.",
    emptyState:
      "Submission bundle artifacts have not been exported to results/submission/.",
    caveat:
      "Candidates with UNAVAILABLE checks (including broadened-run orbits lacking Gaia DR4 SB1 dilution ratios) stay in excluded_systems.json until follow-up completes coverage.",
  },
  star: {
    title: "Candidate orbit dossier",
    lead: "Fitted orbital elements, conditional posterior intervals, parameter correlation matrix, ten-pillar verification breakdown, competing RV modes, eclipse-motion comparisons, and copyable citations.",
    emptyState:
      "Requested Gaia DR4 source_id was not found in the passed discovery catalog.",
    caveat:
      "Posterior intervals are conditional on the retained observation mask and local orbital mode with fixed jitter. Inspect LOTO stability, ESS, and verification flags before scheduling follow-up.",
  },
};

export const SCIENTIFIC_DISCLAIMER =
  "Orbit solutions in Stjarna derive from Gaia DR4 epoch astrometry, Gaia radial velocities, and archival multi-wavelength catalogs. Compact-object, hierarchical-triple, and substellar candidates are provisional until confirmed by independent high-resolution spectroscopy, multi-epoch radial-velocity monitoring, and photometric follow-up. All manuscripts and candidate dossiers remain unsubmitted drafts.";

export const ARCHIVE_ACKNOWLEDGMENTS = {
  summary:
    "This work uses data from the European Space Agency (ESA) mission Gaia (https://www.cosmos.esa.int/gaia), processed by the Gaia Data Processing and Analysis Consortium (DPAC). It also uses the SIMBAD database and the VizieR catalogue access tool, operated at CDS, Strasbourg, France (and the IDIA VizieR mirror when CDS was unavailable), and the Astropy software package.",
  services: [
    {
      name: "ESA Gaia DR4",
      url: "https://gea.esac.esa.int/archive/",
      role: "Epoch along-scan astrometry, epoch radial velocities, NSS tables, and DR4 CDN VOParquet repository.",
    },
    {
      name: "SIMBAD",
      url: "https://simbad.cds.unistra.fr/simbad/",
      role: "Object cross-identification, spectral types, and bibliographic reference counts.",
    },
    {
      name: "VizieR",
      url: "https://vizier.cds.unistra.fr/",
      role: "Multi-wavelength and binary archival catalogs (GALEX, 2MASS, AllWISE, eRASS1, 2RXS, TESS EB, ASAS-SN, SB9, WDS, APOGEE, LAMOST).",
    },
    {
      name: "Astropy",
      url: "https://www.astropy.org/",
      role: "ECSV and IVOA VOTable 1.4 machine-readable catalog serialization and coordinate utilities.",
    },
  ],
} as const;
