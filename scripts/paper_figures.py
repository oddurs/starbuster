"""Render the 13 December 2026 paper figures from frozen project records."""

import hashlib
import json
import os
import platform
from collections import Counter
from importlib.metadata import version
from pathlib import Path
from typing import Any

import matplotlib as mpl
from matplotlib import pyplot as plt
from matplotlib.patches import Circle, Rectangle

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "papers/opentex-2026-12-13/figures"
AUDIT = "results/academic-2026-12-13/"
CAT = AUDIT + "discoveries.json"
PIPE = AUDIT + "pipeline.json"
CAL = AUDIT + "calibration.json"
PRIOR = "docs/scholarly-review-2026-12-13/catalog-priors.json"
RV = "results/rv-modes-2026-12-12/calibration-summary.json"
RES = "results/release-2026-12-12/residual-calibration/summary.json"
HIST = "Historical experiment, 12 December 2026"
CURRENT = "Academic snapshot, 13 December 2026"
INK = "#162f44"
NAVY = "#235779"
TEAL = "#006e65"
LIGHT = "#d0e9e5"
FOG = "#dde5eb"
GRAY = "#4c6170"
GOLD = "#f5bf5e"
RED = "#ab3c2c"
PURPLE = "#753957"
WIDTH = 504
FIGURES: dict[str, dict[str, Any]] = {}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(path):
    return json.loads((ROOT / path).read_text())


def dump(path, data):
    path.write_text(json.dumps(data, indent=2, allow_nan=False, ensure_ascii=False) + "\n")


class Chart:
    """Use physical points for legible text and stable placement across exports."""

    def __init__(self, height):
        self.height = height
        self.fig = plt.figure(figsize=(7, height / 72), dpi=144)
        self.ax = self.fig.add_axes([0, 0, 1, 1], xlim=(0, WIDTH), ylim=(height, 0))
        self.ax.set_axis_off()

    def text(self, x, y, t, size=9, color=INK, bold=False, align="left"):
        self.ax.text(
            x, y, str(t), fontsize=size, color=color, ha=align, va="center", weight="bold" if bold else "normal"
        )

    def rect(self, x, y, w, h, c):
        self.ax.add_patch(Rectangle((x, y), w, h, color=c, lw=0))

    def line(self, x1, y1, x2, y2, c=FOG, lw=0.65):
        self.ax.plot([x1, x2], [y1, y2], lw=lw, color=c, solid_capstyle="butt", zorder=0)

    def key(self, x, y, c, label):
        self.rect(x, y - 4, 8, 8, c)
        self.text(x + 12, y, label, 8.5)

    def stack(self, x, y, w, h, counts, colors):
        for count, color in zip(counts, colors, strict=True):
            span = count * w / sum(counts)
            if count:
                self.rect(x, y - h / 2, span, h, color)
            x += span

    def save(self, name, source, cohort, caption, values):
        item = {
            "cohort": cohort,
            "caption": caption,
            "width_inches": 7,
            "height_inches": self.height / 72,
            "inputs": {path: sha(ROOT / path) for path in source},
        }
        dump(OUT / (name + ".json"), {**item, "data": values})
        self.fig.canvas.draw()
        for t in self.ax.texts:
            if not self.fig.bbox.contains(*t.get_window_extent().get_points()[0]) or not self.fig.bbox.contains(
                *t.get_window_extent().get_points()[1]
            ):
                raise ValueError(f"Clipped label {name}: {t.get_text()}")
        for ext, metadata in [
            ("pdf", {"Creator": None, "Producer": None, "CreationDate": None}),
            ("svg", {"Date": None, "Creator": None}),
            ("png", {"Software": None}),
        ]:
            self.fig.savefig(OUT / f"{name}.{ext}", dpi=300, metadata=metadata, facecolor="white")
        plt.close(self.fig)
        item["files"] = {
            p.name: sha(p) for p in sorted(OUT.glob(name + ".*")) if p.suffix in (".pdf", ".svg", ".json", ".png")
        }
        FIGURES[name] = item
        print(name, item["width_inches"], item["height_inches"])


def screening(d):
    errors = sum(s["mode"] == "error" for s in d["rejected"])
    verdict = Counter(s["verification"]["overall_status"] for s in d["discoveries"])
    q = {r["source_id"]: r["qualification"]["status"] for r in load(PIPE)["rows"] if r["primary_passed"]}
    assert set(q) == {r["source_id"] for r in d["discoveries"]}
    n = len(q)
    ready = sum(v == "READY" for v in q.values())
    rows = [
        [n, len(d["rejected"]) - errors, errors],
        [verdict[k] for k in ["PASS", "WARN", "FAIL"]],
        [n - ready, ready],
    ]
    assert rows == [[48, 107, 12], [3, 16, 29], [48, 0]]
    f = Chart(187)
    for i, (name, labels, colors) in enumerate(
        [
            ("Orbit screening", ["Pass", "Rejected fit", "Fit error"], [TEAL, FOG, PURPLE]),
            ("Verification", ["Pass", "Warning", "Fail"], [TEAL, GOLD, RED]),
            ("Draft eligibility", ["Blocked", "Qualified"], [NAVY, TEAL]),
        ]
    ):
        y = 17 + i * 62
        f.text(5, y, name, 10, INK, True)
        f.text(5, y + 17, f"{sum(rows[i])} sources", 8.8, GRAY)
        f.stack(129, y + 2, 369, 22, rows[i], colors)
        for j, (amount, c, label) in enumerate(zip(rows[i], colors, labels, strict=True)):
            f.key(129 + 124 * j, y + 27, c, f"{amount}  {label}")
        if i < 2:
            f.line(5, y + 43, 498, y + 43)
    f.save(
        "screening",
        [CAT, PIPE],
        CURRENT,
        "Primary outcomes for 167 screened sources. The lower two rows use the same 48 screening passes. Three passed verification, but none met all draft requirements.",
        {
            "screened": sum(rows[0]),
            "primary_passed": n,
            "rejected_after_fit": rows[0][1],
            "fit_errors": errors,
            "verification": dict(verdict),
            "qualification": dict(Counter(q.values())),
        },
    )


def overlap():
    d = load(PRIOR)
    table_keys = ["allmain", "allsupp", "alld3"]
    membership = {x["source_id"]: sorted({o["receipt_id"] for o in x["prior_orbits"]}) for x in d["sources"]}
    patterns = Counter(tuple(int(k in keys) for k in table_keys) for keys in membership.values())
    sets = [(1, 0, 0), (0, 1, 0), (0, 0, 1), (1, 1, 0), (1, 0, 1), (0, 1, 1), (1, 1, 1), (0, 0, 0)]
    counts = [patterns[p] for p in sets]
    assert counts == [10, 2, 10, 3, 6, 2, 0, 15]
    f = Chart(237)
    xs = [32, 96, 158]
    for j, header in enumerate(["DR4 main", "DR4 suppl.", "DR3"]):
        f.text(xs[j], 10, header, 8.6, INK, True, "center")
        f.text(xs[j], 24, f"n = {sum(p[j] for p in patterns.elements())}", 8, GRAY, False, "center")
    f.text(200, 10, "Distinct systems in each combination", 9, INK, True)
    for v in [0, 5, 10, 15]:
        x = 200 + v * 18
        f.text(x, 25, v, 8.4, GRAY, False, "center")
        f.line(x, 34, x, 214)
    for i, (p, n) in enumerate(zip(sets, counts, strict=True)):
        y = 44 + i * 22 + (5 if i == 7 else 0)
        active = [x for x, on in zip(xs, p, strict=True) if on]
        if active:
            f.line(min(active), y, max(active), y, INK, 1.7)
        for x, on in zip(xs, p, strict=True):
            f.ax.add_patch(Circle((x, y), 4.3, color=INK if on else FOG, lw=0))
        if n:
            f.rect(200, y - 6, n * 18, 12, TEAL if active else GRAY)
        f.text(207 + n * 18, y, n, 9, INK, True)
        if i == 6:
            f.line(5, y + 13, 498, y + 13)
    f.text(5, 227, "Filled dots indicate table membership. The last row has no match in these three tables.", 8.6, GRAY)
    f.save(
        "prior-overlap",
        [PRIOR],
        CURRENT,
        "Mutually exclusive combinations of Gaia two-body catalogs for 48 screened systems. Each source contributes to one bar. Multiple solutions count once per table. An empty match leaves priority unresolved.",
        {
            "columns": table_keys,
            "groups": [{"present": p, "systems": n} for p, n in zip(sets, counts, strict=True)],
            "source_membership": membership,
        },
    )


def calibration():
    d = load(CAL)
    c = d["completeness"]["cells"]
    nulls = d["far"]["by_class"]
    inj = {
        s: [sum(r[k] for r in c if r["snr"] == s) for k in ["n_trials", "n_recovered", "n_failed"]] for s in [3, 6, 12]
    }
    assert sum(r["n_false_positives"] for r in nulls.values()) == 0 and sum(v[1] for v in inj.values()) == 46
    f = Chart(257)
    f.text(5, 10, "A   Null trials", 10, INK, True)
    f.key(130, 10, NAVY, "Complete without alert")
    f.key(285, 10, PURPLE, "Fit failed")
    f.text(497, 10, "Complete / failed", 8.5, INK, True, "right")
    for i, (k, label) in enumerate(
        zip(
            ["single_low_jitter", "single_high_jitter", "pure_accel", "pure_jerk"],
            ["Low jitter", "High jitter", "Acceleration", "Jerk"],
            strict=True,
        )
    ):
        r = nulls[k]
        n = r["n_completed"]
        failed = r["n_failed"]
        assert n + failed == r["n_eligible"] == 25
        y = 32 + i * 20
        f.text(5, y, label)
        f.stack(107, y, 299, 12, [n, failed], [NAVY, PURPLE])
        f.text(496, y, f"{n} / {failed}", 9, align="right")
    f.text(5, 112, "No alerts among 78 completed fits. The other 22 of 100 trials remain unresolved.", 8.6, GRAY)
    f.line(5, 126, 498, 126)
    f.text(5, 141, "B   Injections", 10, INK, True)
    f.key(130, 141, TEAL, "Recovered")
    f.key(213, 141, FOG, "Missed")
    f.key(285, 141, PURPLE, "Fit failed")
    f.text(497, 141, "Counts in bar order", 8.3, INK, True, "right")
    for i, (s, (n, r, fa)) in enumerate(inj.items()):
        y = 163 + 21 * i
        assert n == 30
        f.text(5, y, f"SNR = {s}")
        f.stack(107, y, 299, 12, [r, n - r - fa, fa], [TEAL, FOG, PURPLE])
        f.text(496, y, f"{r} / {n - r - fa} / {fa}", 9, align="right")
    f.text(5, 230, "Each signal level uses 30 trials on one cadence. Of 90 injections, 46 were recovered,", 8.6, GRAY)
    f.text(5, 243, "42 were missed after a fit and two failed to fit.", 8.6, GRAY)
    f.save(
        "calibration",
        [CAL],
        CURRENT,
        "A. Each null class has 25 attempts. Incomplete fits remain unresolved. B. Recovery uses all 90 injections, including failed fits. SNR is the injected axis divided by the median formal transit uncertainty.",
        {
            "null": nulls,
            "injections": [
                {"snr": s, "attempts": n, "recovered": r, "failed": fa, "missed_after_fit": n - r - fa}
                for s, (n, r, fa) in inj.items()
            ],
        },
    )


def rv_modes():
    cases = load(RV)["by_case"]
    assert sum(x["n_attempted"] for x in cases.values()) == 90
    f = Chart(212)
    f.key(5, 10, TEAL, "First-ranked match")
    f.key(132, 10, GOLD, "Match only in an alternative")
    f.key(309, 10, FOG, "No matching mode")
    for j, (metric, heading) in enumerate([("period", "A   Period"), ("joint", "B   Period and amplitude")]):
        x = 105 + 200 * j
        f.text(x, 36, heading, 9.5, INK, True)
        for i, (k, label) in enumerate(
            [("signal", "Reference"), ("jitter", "Added jitter"), ("outlier", "One outlier"), ("sparse", "Nine visits")]
        ):
            r = cases[k]
            best = r["n_best_" + metric]
            anyfit = r["n_any_" + metric]
            n = r["n_attempted"]
            assert n == 18 and best <= anyfit <= n
            y = 60 + 27 * i
            if not j:
                f.text(5, y, label)
            f.stack(x, y, 136, 15, [best, anyfit - best, n - anyfit], [TEAL, GOLD, FOG])
            f.text(x + 184, y, f"{best} / {anyfit}", 9, align="right")
    f.line(5, 159, 498, 159)
    f.text(5, 173, "Numbers give first-ranked / any matching mode among 18 paired cadences per row.", 8.6, GRAY)
    f.text(5, 187, "The 18 constant controls have no injected orbit. None reached a BIC gain of 20.", 8.6, GRAY)
    f.text(5, 201, "Across all 90 searches, 105 of 1,080 local starts failed.", 8.6, GRAY)
    assert sum(x["n_failed_starts"] for x in cases.values()) == 105 and cases["constant"]["n_gain_ge_20"] == 0
    f.save(
        "rv-modes",
        [RV],
        HIST,
        "Recovery among converged radial-velocity modes on 18 paired cadences. The best fit minimizes orbital BIC. Alternatives can recover an injection even if the best period misses. Each joint match requires both quantities on the same solution.",
        cases,
    )


def residuals():
    d = load(RES)["summary"]
    f = Chart(283)
    f.text(5, 10, "A   Null trials", 10, INK, True)
    for x, c, label in [
        (100, RED, "Primary"),
        (175, GOLD, "Residual only"),
        (270, FOG, "No alert"),
        (343, PURPLE, "Unresolved"),
    ]:
        f.key(x, 10, c, label)
    for i, (k, label) in enumerate(
        [
            ("single_low_jitter", "Low jitter"),
            ("single_high_jitter", "High jitter"),
            ("pure_accel", "Acceleration"),
            ("pure_jerk", "Jerk"),
            ("scan_bias", "Scan-angle bias"),
        ]
    ):
        y = 33 + 19 * i
        r = d[k]
        n = r["n_trials"]
        p = r["n_primary_alert"]
        s = r["n_residual_only_complete"]
        u = r["n_incomplete_no_alert"]
        assert p + s == r["n_any_alert"] and n == 91
        f.text(5, y, label, 8.8)
        f.stack(100, y, 285, 11, [p, s, n - p - s - u, u], [RED, GOLD, FOG, PURPLE])
        f.text(495, y, f"{p} / {s} / {n - p - s - u} / {u}", 8.8, align="right")
    f.text(5, 128, "Counts follow the bar order. Each row uses the same 91 observing cadences.", 8.5, GRAY)
    f.line(5, 140, 497, 140)
    f.text(5, 154, "B   Injected orbits recovered", 10, INK, True)
    for x, t in [(165, "620 d primary"), (290, "Inner in residuals"), (414, "Both signals")]:
        f.text(x, 173, t, 8.5, INK, True, "center")
    for i, (k, label) in enumerate(
        [("primary_only", "620 d only"), ("pair_115", "Add 115 d"), ("pair_94_5", "Add 94.5 d")]
    ):
        y = 193 + i * 20
        f.text(5, y, label, 8.8)
        for x, metric in [
            (114, "n_primary_620_recovered"),
            (239, "n_residual_inner_recovered"),
            (364, "n_both_recovered"),
        ]:
            v = d[k].get(metric)
            if v is None:
                f.text(x + 47, y, "—", 9, GRAY)
            else:
                f.rect(x, y - 5, 85, 10, FOG)
                f.rect(x, y - 5, v * 85 / 91, 10, TEAL)
                f.text(x + 104, y, v, 8.7, align="right")
    f.text(
        5, 254, "Recovery counts use 91 attempts per row. Columns overlap. Dashes mark absent injections.", 8.4, GRAY
    )
    f.text(
        5,
        269,
        "After primary rejection the residual search still recovered 36 of 41 and 14 of 23 inner signals.",
        8.4,
        GRAY,
    )
    f.save(
        "residuals",
        [RES],
        HIST,
        "Historical primary and residual screens on 91 repeated cadences. Scan-angle bias produced 15 primary and seven residual-only alerts. The lower panel counts recoveries across all attempts, including incomplete trials.",
        {k: {a: b for a, b in v.items() if a != "stages"} for k, v in d.items() if k != "across_null_classes"},
    )


def eclipse(d):
    records = []
    models = ["orbit", "moving", "static", "drifting", "scan"]
    for r in d["discoveries"] + d["rejected"]:
        e = r["eclipse_motion"]
        if e["status"] == "excluded":
            continue
        assert e["n_folds"] == 5
        records.append(
            {
                "source_id": r["source_id"],
                "status": e["status"],
                "n_transits": e["n_transits"],
                "pooled_rms_mas": {k: e["models"][k].get("pooled_rms_mas") for k in models},
            }
        )
    records.sort(key=lambda r: (r["status"] != "scored", r["source_id"]))
    assert [r["status"] for r in records] == ["scored"] * 5 + ["error"]
    f = Chart(226)
    f.text(5, 10, "Gaia DR4 source", 8.8, INK, True)
    f.text(142, 10, "Visits", 8.2, INK, True, "center")
    for j, title in enumerate(["Orbit", "Moving", "Static", "Drifting", "Scan"]):
        f.text(195 + 67 * j, 10, title, 8.6, INK, True, "center")
    for i, r in enumerate(records):
        y = 34 + i * 26
        f.text(5, y, r["source_id"], 8.6)
        f.text(142, y, r["n_transits"], 8.6, align="center")
        vals = r["pooled_rms_mas"]
        base = vals["orbit"]
        for j, k in enumerate(models):
            x = 195 + j * 67
            v = vals[k]
            bg = FOG if base is None else NAVY if v == min(vals.values()) else LIGHT if v < base else "#f0f3f6"
            f.rect(x - 32, y - 12, 64, 24, bg)
            f.text(x, y, "×" if v is None else f"{v:.4f}", 8.9, "white" if bg == NAVY else INK, bg == NAVY, "center")
    f.key(5, 187, NAVY, "Lowest RMS in a complete row")
    f.key(183, 187, LIGHT, "Below orbit RMS")
    f.key(307, 187, FOG, "Incomplete comparison")
    f.text(
        5, 204, "Pooled held-out RMS in mas across five chronological folds. Lower values predict better.", 8.5, GRAY
    )
    f.text(
        5, 217, "×  Model fit failed. The last source has only one score and cannot support a comparison.", 8.5, GRAY
    )
    f.save(
        "eclipse",
        [CAT],
        CURRENT,
        "Held-out along-scan root mean square residual in milliarcseconds. Five sources have complete comparisons. One has a moving-model score only. Folds reuse each source and condition on fixed catalog photometry.",
        records,
    )


def checks(d):
    names = [
        "scan_law_alias",
        "scan_angle_psf",
        "oos_cv",
        "residual_diagnostics",
        "dark_companion_exclusion",
        "neighbor_and_nss",
        "loto_and_posterior",
        "multiwavelength_sed_var",
        "rv_astro_consistency",
        "cmd_and_degeneracy",
    ]
    labels = [
        "Scan-law aliases",
        "Scan-angle bias",
        "Odd/even check",
        "Residuals",
        "Dark companion",
        "Neighbor and NSS",
        "Transit deletion and ESS",
        "Multiwavelength",
        "Velocity consistency",
        "CMD and parallax",
    ]
    colors = {"PASS": LIGHT, "WARN": GOLD, "FAIL": RED, "UNAVAILABLE": FOG, "ERROR": INK}
    signs = {"PASS": "", "WARN": "!", "FAIL": "×", "UNAVAILABLE": "–", "ERROR": "E"}
    rows = []
    for r in sorted(d["discoveries"], key=lambda r: r["designation"]):
        st = {x["name"]: x["status"] for x in r["verification"]["checks"]}
        assert set(st) == set(names)
        rows.append({"designation": r["designation"], "source_id": r["source_id"], "checks": st})
    counts = Counter(v for r in rows for v in r["checks"].values())
    assert len(rows) == 48 and set(counts) == set(colors)
    f = Chart(428)
    for x, k, label in zip(
        [5, 91, 180, 255, 402], colors, ["Pass", "Warn", "Fail", "Unavailable", "Error"], strict=True
    ):
        f.rect(x, 3, 13, 10, colors[k])
        f.text(x + 6.5, 8, signs[k], 8, "white" if k in ("FAIL", "ERROR") else INK, True, "center")
        f.text(x + 17, 8, f"{label} ({counts[k]})", 8.4)
    for offset in [0, 1]:
        x = 5 + 252 * offset
        f.text(x, 30, "Source", 8.2, INK, True)
        for j in range(10):
            f.text(x + 55 + 19 * j, 30, j + 1, 8.3, INK, True, "center")
        for i, r in enumerate(rows[offset * 24 : offset * 24 + 24]):
            y = 44 + 12 * i + 3 * (i // 6)
            f.text(x, y, r["designation"], 8.2)
            for j, k in enumerate(names):
                val = r["checks"][k]
                cx = x + 55 + 19 * j
                f.rect(cx - 8.8, y - 5.5, 17.6, 11, colors[val])
                f.text(cx, y, signs[val], 8, "white" if val in ("FAIL", "ERROR") else INK, True, "center")
    f.line(5, 342, 496, 342)
    for i, label in enumerate(labels):
        x = 6 + 252 * (i // 5)
        y = 354 + 15 * (i % 5)
        f.text(x + 10, y, i + 1, 8.4, INK, True, "right")
        f.text(x + 17, y, label, 8.7)
    f.save(
        "checks",
        [CAT],
        CURRENT,
        "Ten verification outcomes for each of 48 primary passes, ordered by internal designation across two panels. Unavailable inputs and evaluation errors are separate from a failed scientific check.",
        {"counts": dict(counts), "column_order": names, "rows": rows},
    )


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    os.environ["SOURCE_DATE_EPOCH"] = "1797120000"
    mpl.use("Agg")
    mpl.rcParams.update(
        {"font.family": "DejaVu Sans", "svg.hashsalt": "stjarna-2026-12-13", "pdf.fonttype": 42, "svg.fonttype": "path"}
    )
    d = load(CAT)
    screening(d)
    overlap()
    calibration()
    rv_modes()
    residuals()
    eclipse(d)
    checks(d)
    dump(
        OUT / "manifest.json",
        {
            "source_snapshot": "ed4219a1d3955b828c531fa561000b44a1d38fdc",
            "command": "python scripts/paper_figures.py",
            "script_sha256": sha(Path(__file__)),
            "python": platform.python_version(),
            "versions": {
                k: version(k)
                for k in [
                    "matplotlib",
                    "numpy",
                    "pillow",
                    "fonttools",
                    "contourpy",
                    "cycler",
                    "kiwisolver",
                    "packaging",
                    "pyparsing",
                    "python-dateutil",
                    "tzdata",
                ]
            },
            "png_dpi": 300,
            "figures": FIGURES,
        },
    )


if __name__ == "__main__":
    main()
