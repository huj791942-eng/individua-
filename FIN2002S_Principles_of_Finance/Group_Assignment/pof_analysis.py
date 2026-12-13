"""
FIN2002S Principles of Finance - group assignment
Two-stock portfolio analysis: Stock 1 = Marriott International (MAR), Stock 2 = The Southern Company (SO).

Pipeline for parts a to e (later parts are added to this same script):

    python pof_analysis.py --mar data/MAR.csv --so data/SO.csv --downloaded 2026-12-09

Steps it runs:
  1. Reads the two price files (Yahoo Finance monthly history; uses the Adj Close column only).
  2. Checks the data: exactly 61 consecutive months, Nov 2021 - Nov 2026, no gaps, no duplicates,
     and compares three prices per stock with the validation values in the brief.
  3. Computes every Part a statistic independently in Python (numpy, population formulas, /60).
  4. Writes POF_MAR_SO_calculations.xlsx with live Excel formulas (no typed results).
  5. Recalculates the workbook with LibreOffice and compares every Excel result with Python.
  6. Writes working_lines.txt (report-ready working) and results_summary.md.
  7. Parts c-e: risk-free rate, ORP, MVP and efficient frontier on a 'Part c-e' sheet, plus a stand-alone
     Part_C_D_E_ORP_MVP.xlsx,
     each checked against Python and against two independent routes (matrix form, numerical search).

Accepted price-file formats: a Yahoo Finance CSV download, a CSV saved by yfinance, or the Yahoo
Historical Data table copied and pasted into a .txt/.csv file (dividend rows are ignored).
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
import subprocess
import sys
from datetime import date, datetime
from pathlib import Path

import numpy as np
import pandas as pd
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

HERE = Path(__file__).resolve().parent
WORKBOOK = HERE / "POF_MAR_SO_calculations.xlsx"
RECALC_DEFAULT = Path(
    "/root/.claude/skills/synced/948190e0-a5cd-499d-8a64-1473969c2382_"
    "d65fbc16-6221-478f-b138-191d79934804/xlsx/scripts/recalc.py"
)

START = pd.Period("2021-11", "M")
END = pd.Period("2026-11", "M")
N_PRICES = 61
N_RETURNS = 60
MONTHS_PER_YEAR = 12
W_STEP = 0.05          # part b: weight step for MAR
N_GRID = 31            # part b: w1 = 0%, 5%, ..., 150%

# Validation prices from the brief (adjusted closes retrieved 9 Dec 2026).
VALIDATION_PRICES = {
    "MAR": {"2021-11": 141.2228, "2021-12": 158.1435, "2026-11": 420.9500},
    "SO": {"2021-11": 51.0156, "2021-12": 57.2610, "2026-11": 94.4000},
}

# Expected Part a results from the brief, section 7: (value as a decimal, decimals shown in the brief).
EXPECTED_A = {
    "sum_r1": (1.268516, 6), "sum_r2": (0.703551, 6),
    "mean1": (0.021142, 6), "mean2": (0.011726, 6),
    "var1": (0.00554613, 8), "var2": (0.00287670, 8),
    "sd1": (0.074472, 6), "sd2": (0.053635, 6),
    "ann_mean1": (0.253703, 6), "ann_mean2": (0.140710, 6),
    "ann_sd1": (0.257980, 6), "ann_sd2": (0.185797, 6),
    "cov_m": (0.00054942, 8), "cov_a": (0.00659301, 8),
    "rho": (0.13755, 5),
    "both_fell": (8, 0),
}

# The group's own Part A table (screenshot shared 9 Dec 2026), computed from 2-dp Yahoo prices.
GROUP_A = {
    "mean1": 2.11421981e-2, "mean2": 1.17238866e-2, "var1": 0.005546000843, "var2": 0.002875660029,
    "sd1": 7.44714767e-2, "sd2": 5.36251809e-2, "ann_mean1": 25.37063772e-2, "ann_mean2": 14.06866395e-2,
    "ann_var1": 0.066552010112, "ann_var2": 0.034507920354, "ann_sd1": 25.79767627e-2, "ann_sd2": 18.57630759e-2,
    "cov_m": 0.000548748228, "cov_a": 0.006584978732, "rho": 0.137408751781,
}

# Expected Part b results from the brief, section 7 (annual figures shown to 2 dp in %).
EXPECTED_B = {
    "E_50": (0.1972, 4), "sd_50": (0.1690, 4),
    "E_150": (0.3102, 4), "sd_150": (0.3853, 4),
    "min_w1": (0.30, 2), "min_sd": (0.1602, 4),
    "sd_50_rho1": (0.2219, 4),
}

# Risk-free rate for parts c and f: the group chose the daily secondary-market rate on the 13-week US Treasury
# bill on 30 Nov 2026, the end of the sample (the Nov 2026 monthly prices are the 30 Nov closes), taken from Yahoo Finance ('13 Week Treasury Bill', ^IRX, daily close) and read from the saved raw
# response. The quote is a discount rate (% of face value, 360-day year); it is converted to an annual yield on the
# price paid (365-day year) so that it is comparable with the annualised returns of part a.
RF_DAILY = {
    "raw": HERE / "data" / "raw" / "IRX_yahoo_chart_1d.json",
    "date": date(2026, 11, 30),    # last trading day of the sample: the Nov 2026 monthly prices are 30 Nov closes
    "days": 91,                    # 13-week bill
    "name": "Yahoo Finance: 13 Week Treasury Bill (^IRX), daily close",
    "url": "https://finance.yahoo.com/quote/%5EIRX/history/",
}
# Official 13-week auction of 7 Dec 2026 (results PDF checked by the group): used only to check the conversion.
RF_AUCTION = {
    "cusip": "912797WK9", "auction": date(2026, 12, 7), "high_rate": 0.04255, "investment_rate": 0.04361,
    "url": "https://www.treasurydirect.gov/instit/annceresult/press/preanre/2026/R_20261207_1.pdf",
}
RF_BRIEF = 0.04361                 # rf used by the brief's section 7 figures (the auction rate)
# appendix: ORP weight at other risk-free rates; "used" = the rf above, "quote" = the raw ^IRX quote
RF_SENS = [("Round number", 0.03),
           ("^IRX quote used directly (wrong: a discount rate, not a yield)", "quote"),
           ("Daily rate converted to a yield (used above)", "used"),
           ("Auction investment rate, 7 Dec 2026", 0.04361),
           ("Round number", 0.05)]
N_IOS = 21                                         # parts c-d table: w1 = 0% to 100%, as in the group's Part B

# Expected part c-d results from the brief, section 7 (computed there from unrounded prices).
EXPECTED_CD = {
    "orp_w1": (0.5657, 4), "orp_E": (0.2046, 4), "orp_sd": (0.1762, 4), "orp_sharpe": (0.9138, 4),
    "sharpe1": (0.8144, 4), "sharpe2": (0.5226, 4),
    "mvp_w1": (0.3178, 4), "mvp_E": (0.1766, 4), "mvp_sd": (0.1601, 4), "mvp_sharpe": (0.8305, 4),
    "grid_max_sharpe_w1": (0.55, 2), "grid_max_sharpe": (0.9135, 4),
}

# ---------------------------------------------------------------- styles
FONT = "Arial"
F_BASE = Font(name=FONT, size=10)
F_BOLD = Font(name=FONT, size=10, bold=True)
F_TITLE = Font(name=FONT, size=13, bold=True)
F_NOTE = Font(name=FONT, size=9, italic=True, color="595959")
F_INPUT = Font(name=FONT, size=10, color="0000FF")          # blue = typed input data
F_LINK = Font(name=FONT, size=10, color="008000")           # green = link to another sheet
F_LINK_BOLD = Font(name=FONT, size=10, color="008000", bold=True)
FILL_HEAD = PatternFill("solid", fgColor="D9E1F2")
FILL_KEY = PatternFill("solid", fgColor="FFF2CC")
FILL_INPUT = PatternFill("solid", fgColor="FFFF00")
THIN = Side(style="thin", color="A6A6A6")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
WRAP = Alignment(wrap_text=True, vertical="top")
CENTER = Alignment(horizontal="center", vertical="center", wrap_text=True)

FMT_PRICE = "0.000000"     # reset in main() to match --price-decimals
FMT_6 = "0.000000"
PRICE_DP = None            # None = full precision; 2 = as displayed on the Yahoo Historical Data page
PRICE_NOTE = ""
FMT_RET = "0.0000%"
FMT_ANN = "0.00%"
FMT_VAR = "0.00000000"
FMT_RHO = "0.00000"
FMT_INT = "0"


# ================================================================ 1. data
def _parse_date(text: str):
    text = text.strip().strip('"')
    if not text:
        return None
    m = re.match(r"^(\d{4}-\d{2}-\d{2})", text)
    try:
        if m:
            return pd.Timestamp(m.group(1))
        return pd.Timestamp(pd.to_datetime(text, format="mixed"))
    except (ValueError, TypeError):
        return None


def _parse_number(text: str):
    text = text.strip().strip('"').replace(",", "")
    try:
        value = float(text)
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def load_adj_close(path: Path, ticker: str) -> pd.DataFrame:
    """Return a DataFrame (month, label, adj_close) with exactly the 61 months Nov 2021 - Nov 2026."""
    raw = path.read_text(encoding="utf-8-sig")
    lines = [ln for ln in raw.splitlines() if ln.strip()]
    if not lines:
        raise SystemExit(f"{path}: file is empty")
    sep = "\t" if any("\t" in ln for ln in lines[:5]) else ","
    rows = list(csv.reader(io.StringIO("\n".join(lines)), delimiter=sep))

    # The Adj Close header must START with "Adj" ("Adj Close", "Adj. Close", "Adjusted Close"). Yahoo's pasted
    # table labels the plain Close column "Close price adjusted for splits", which must not be matched.
    is_adj = lambda c: re.match(r"\s*adj(\.|usted)?\s*close", c, re.IGNORECASE) is not None
    header_idx = next((i for i, row in enumerate(rows) if any(is_adj(c) for c in row)), None)
    if header_idx is None:
        raise SystemExit(f"{path}: no 'Adj Close' column found. The plain Close column must not be used.")
    header = [c.lower() for c in rows[header_idx]]
    adj_col = next(i for i, c in enumerate(header) if is_adj(c))
    date_col = next((i for i, c in enumerate(header) if c.strip().startswith("date")), 0)

    records = []
    for row in rows[header_idx + 1:]:
        if len(row) <= max(adj_col, date_col):
            continue  # dividend / split rows in a pasted table have fewer cells
        when = _parse_date(row[date_col])
        price = _parse_number(row[adj_col])
        if when is None or price is None:
            continue
        records.append((when, price))
    if not records:
        raise SystemExit(f"{path}: no dated Adj Close values could be read")

    df = pd.DataFrame(records, columns=["label", "adj_close"])
    df["month"] = df["label"].dt.to_period("M")
    df = df[(df["month"] >= START) & (df["month"] <= END)].sort_values("label").reset_index(drop=True)

    dup = df[df["month"].duplicated(keep=False)]
    if not dup.empty:
        raise SystemExit(f"{ticker}: more than one row for month(s) {sorted(set(dup['month'].astype(str)))}. "
                         "Use Frequency = Monthly and remove any mid-month rows.")
    expected = pd.period_range(START, END, freq="M")
    missing = sorted(set(expected) - set(df["month"]))
    if missing or len(df) != N_PRICES:
        raise SystemExit(f"{ticker}: need {N_PRICES} monthly prices Nov 2021 - Nov 2026, found {len(df)}; "
                         f"missing months: {[str(m) for m in missing]}")
    if (df["adj_close"] <= 0).any():
        raise SystemExit(f"{ticker}: non-positive price found")
    if PRICE_DP is not None:
        df["adj_close"] = df["adj_close"].round(PRICE_DP)
    return df[["month", "label", "adj_close"]]


def validate_prices(ticker: str, df: pd.DataFrame) -> list[str]:
    notes = []
    by_month = dict(zip(df["month"].astype(str), df["adj_close"]))
    for month, ref in VALIDATION_PRICES[ticker].items():
        got = by_month[month]
        diff = got - ref
        tol = 5e-5 if PRICE_DP is None else 0.5 * 10 ** (-PRICE_DP) + 5e-5
        status = "OK" if abs(diff) <= tol else "DIFFERENT"
        notes.append(f"{ticker} {month}: used {got:.6f} vs brief {ref:.4f} (diff {diff:+.6f}) {status}")
    return notes


# ================================================================ 2. Python calculations
def compute_part_a(p1: np.ndarray, p2: np.ndarray) -> dict:
    """Independent population-formula calculations (divide by n = 60)."""
    r1 = p1[1:] / p1[:-1] - 1
    r2 = p2[1:] / p2[:-1] - 1
    n = len(r1)
    mean1, mean2 = r1.sum() / n, r2.sum() / n
    d1, d2 = r1 - mean1, r2 - mean2
    var1, var2 = (d1 ** 2).sum() / n, (d2 ** 2).sum() / n
    sd1, sd2 = math.sqrt(var1), math.sqrt(var2)
    cov_m = (d1 * d2).sum() / n
    k = MONTHS_PER_YEAR
    out = {
        "n_prices1": len(p1), "n_prices2": len(p2), "n_returns": n,
        "first_p1": p1[0], "first_p2": p2[0], "last_p1": p1[-1], "last_p2": p2[-1],
        "p1_dec21": p1[1], "p2_dec21": p2[1],
        "r1_first": r1[0], "r2_first": r2[0],
        "sum_r1": r1.sum(), "sum_r2": r2.sum(),
        "mean1": mean1, "mean2": mean2,
        "sumsq1": (d1 ** 2).sum(), "sumsq2": (d2 ** 2).sum(),
        "var1": var1, "var2": var2, "sd1": sd1, "sd2": sd2,
        "ann_mean1": mean1 * k, "ann_mean2": mean2 * k,
        "ann_sd1": sd1 * math.sqrt(k), "ann_sd2": sd2 * math.sqrt(k),
        "ann_var1": var1 * k, "ann_var2": var2 * k,
        "sumprod": (d1 * d2).sum(), "cov_m": cov_m, "cov_a": cov_m * k,
        "rho": (cov_m * k) / (sd1 * math.sqrt(k) * sd2 * math.sqrt(k)),
        "both_fell": int(((r1 < 0) & (r2 < 0)).sum()),
    }
    # second, library-based route for the same numbers (pandas, ddof=0) as a cross-check
    s1, s2 = pd.Series(r1), pd.Series(r2)
    lib = {"mean1": s1.mean(), "mean2": s2.mean(), "var1": s1.var(ddof=0), "var2": s2.var(ddof=0),
           "sd1": s1.std(ddof=0), "sd2": s2.std(ddof=0), "cov_m": np.cov(r1, r2, ddof=0)[0, 1],
           "rho": s1.corr(s2)}
    out["_lib_max_diff"] = max(abs(out[k_] - v) for k_, v in lib.items())
    out["_r1"], out["_r2"] = r1, r2
    return out


def compute_part_b(py: dict) -> dict:
    """Investment opportunity set, computed two ways: the two-asset formula and the matrix form w'Σw."""
    E1, E2, s1, s2, rho = py["ann_mean1"], py["ann_mean2"], py["ann_sd1"], py["ann_sd2"], py["rho"]
    sigma = np.cov(np.vstack([py["_r1"], py["_r2"]]), ddof=0) * MONTHS_PER_YEAR   # annual covariance matrix
    mu = np.array([E1, E2])
    grid, worst_matrix = [], 0.0
    for i in range(N_GRID):
        w1 = round(i * W_STEP, 10)
        w2 = 1 - w1
        a, b, c = w1 ** 2 * s1 ** 2, w2 ** 2 * s2 ** 2, 2 * w1 * w2 * rho * s1 * s2
        var = a + b + c
        w = np.array([w1, w2])
        worst_matrix = max(worst_matrix, abs(math.sqrt(w @ sigma @ w) - math.sqrt(var)), abs(w @ mu - (w1 * E1 + w2 * E2)))
        grid.append({"n": i + 1, "w1": w1, "w2": w2, "E": w1 * E1 + w2 * E2, "a": a, "b": b, "c": c,
                     "var": var, "sd": math.sqrt(var)})
    k_min = min(range(N_GRID), key=lambda k: grid[k]["sd"])
    by_w = {round(g["w1"], 2): g for g in grid}
    return {"grid": grid, "k_min": k_min, "matrix_max_diff": worst_matrix,
            "E_50": by_w[0.5]["E"], "sd_50": by_w[0.5]["sd"], "E_150": by_w[1.5]["E"], "sd_150": by_w[1.5]["sd"],
            "min_w1": grid[k_min]["w1"], "min_sd": grid[k_min]["sd"], "min_E": grid[k_min]["E"],
            "sd_50_rho1": 0.5 * s1 + 0.5 * s2}


def _orp_w1(E1, E2, v1, v2, cov, rf):
    x1, x2 = E1 - rf, E2 - rf
    return (x1 * v2 - x2 * cov) / (x1 * v2 + x2 * v1 - (x1 + x2) * cov)


def _golden_min(f, lo, hi, tol=1e-12):
    """Golden-section search for the minimum of a one-humped function on [lo, hi] (independent check)."""
    g = (math.sqrt(5) - 1) / 2
    a, b = lo, hi
    c, d = b - g * (b - a), a + g * (b - a)
    for _ in range(300):
        if b - a < tol:
            break
        if f(c) < f(d):
            b, d = d, c
            c = b - g * (b - a)
        else:
            a, c = c, d
            d = a + g * (b - a)
    return (a + b) / 2


def load_rf_quote(path: Path, day: date) -> float:
    """Daily close of Yahoo's ^IRX on `day`, from the saved chart response (3 dp, as shown on Yahoo)."""
    res = json.loads(path.read_text())["chart"]["result"][0]
    off = res["meta"].get("gmtoffset", 0)
    for t, c in zip(res["timestamp"], res["indicators"]["quote"][0]["close"]):
        if datetime.utcfromtimestamp(t + off).date() == day and c is not None:
            return round(c, 3) / 100
    raise SystemExit(f"no ^IRX close for {day} in {path}")


def rf_from_quote(d: float, t: int) -> tuple[float, float, float]:
    """discount-rate quote d -> (price per $100, exact annual yield, yield rounded to 3 dp in %)."""
    P = 100 * (1 - d * t / 360)
    y = (100 - P) / P * 365 / t
    return P, y, round(y, 5)


def compute_part_cd(py: dict, d: float, rf_override: float | None = None) -> dict:
    """Part c (risk-free rate, ORP) and part d (MVP) by the study guide's formulas, plus independent routes:
    the matrix solutions Σ⁻¹(μ - rf) and Σ⁻¹1, and a numerical search for the highest Sharpe / lowest σ.
    d is the ^IRX discount-rate quote; rf_override replaces rf (used to compare with the brief)."""
    E1, E2, s1, s2, rho = py["ann_mean1"], py["ann_mean2"], py["ann_sd1"], py["ann_sd2"], py["rho"]
    v1, v2, cov = s1 ** 2, s2 ** 2, rho * s1 * s2
    days = RF_DAILY["days"]
    P, rf_exact, rf = rf_from_quote(d, days)
    h = RF_AUCTION["high_rate"]
    auction_check = 365 * h / (360 - h * days)
    if rf_override is not None:
        rf = rf_override

    def port(w):
        return w * E1 + (1 - w) * E2, math.sqrt(w * w * v1 + (1 - w) ** 2 * v2 + 2 * w * (1 - w) * cov)

    def sharpe(w):
        e, s = port(w)
        return (e - rf) / s

    out = {"v1": v1, "v2": v2, "cov": cov, "cov_a": py["cov_a"], "days": days, "rf_d": d, "rf_price": P,
           "rf_exact": rf_exact, "auction_check": auction_check, "rf": rf}
    x1, x2 = E1 - rf, E2 - rf
    t1, t2, t3, t4 = x1 * v2, x2 * cov, x2 * v1, (x1 + x2) * cov
    w1 = (t1 - t2) / (t1 + t3 - t4)
    w2 = 1 - w1
    E, sd = port(w1)
    out.update(x1=x1, x2=x2, t1=t1, t2=t2, t3=t3, t4=t4, orp_num=t1 - t2, orp_den=t1 + t3 - t4,
               orp_w1=w1, orp_w2=w2, orp_wsum=w1 + w2, orp_E=E,
               orp_a=w1 * w1 * v1, orp_b=w2 * w2 * v2, orp_c=2 * w1 * w2 * cov,
               orp_var=w1 * w1 * v1 + w2 * w2 * v2 + 2 * w1 * w2 * cov, orp_sd=sd, orp_sharpe=(E - rf) / sd,
               sharpe1=x1 / s1, sharpe2=x2 / s2, sharpe_lo=sharpe(w1 - 0.001), sharpe_hi=sharpe(w1 + 0.001))
    mn, md = v2 - cov, v1 + v2 - 2 * cov
    m1 = mn / md
    Em, sm = port(m1)
    out.update(mvp_num=mn, mvp_den=md, mvp_w1=m1, mvp_w2=1 - m1, mvp_E=Em, mvp_sd=sm, mvp_sharpe=(Em - rf) / sm,
               mvp_sd_lo=port(m1 - 0.001)[1], mvp_sd_hi=port(m1 + 0.001)[1])
    # part e: E and σ of the MVP written out, and the efficient frontier
    m2 = 1 - m1
    out.update(mvp_a=m1 * m1 * v1, mvp_b=m2 * m2 * v2, mvp_c=2 * m1 * m2 * cov,
               mvp_var=m1 * m1 * v1 + m2 * m2 * v2 + 2 * m1 * m2 * cov)
    # σ² is a parabola in w1 with its vertex at the MVP, so w1 = 2 x w1(MVP) has the same σ as 100% SO (w1 = 0)
    out["same_w1"] = 2 * m1
    out["same_E"], out["same_sd"] = port(2 * m1)
    # chart points: efficient frontier from 100% MAR down to the MVP; inefficient part from 100% SO up to the MVP
    for k in range(N_IOS):
        for tag, w in (("fr", max(m1, round(1 - k * W_STEP, 10))), ("in", min(m1, round(k * W_STEP, 10)))):
            out[f"{tag}_w_{k}"] = w
            out[f"{tag}_E_{k}"], out[f"{tag}_sd_{k}"] = port(w)
    for i, (_, r) in enumerate(RF_SENS):
        r = rf if r == "used" else d if r == "quote" else r
        out[f"sens_rf_{i}"] = r
        out[f"sens_w1_{i}"] = _orp_w1(E1, E2, v1, v2, cov, r)
        out[f"sens_w2_{i}"] = 1 - out[f"sens_w1_{i}"]
    grid = []
    for i in range(N_IOS):
        w = round(i * W_STEP, 10)
        e, s = port(w)
        grid.append({"w1": w, "w2": 1 - w, "E": e, "sd": s, "sharpe": (e - rf) / s})
    out["grid"] = grid
    k_max = max(range(N_IOS), key=lambda k: grid[k]["sharpe"])
    k_min = min(range(N_IOS), key=lambda k: grid[k]["sd"])
    out.update(grid_max_sharpe=grid[k_max]["sharpe"], grid_max_sharpe_w1=grid[k_max]["w1"],
               grid_min_sd=grid[k_min]["sd"], grid_min_sd_w1=grid[k_min]["w1"])
    # independent routes
    sigma = np.cov(np.vstack([py["_r1"], py["_r2"]]), ddof=0) * MONTHS_PER_YEAR
    z = np.linalg.solve(sigma, np.array([E1, E2]) - rf)
    u = np.linalg.solve(sigma, np.ones(2))
    out["chk_orp_matrix"] = abs(z[0] / z.sum() - w1)
    out["chk_mvp_matrix"] = abs(u[0] / u.sum() - m1)
    out["chk_orp_search"] = abs(_golden_min(lambda w: -sharpe(w), 0.0, 1.5) - w1)
    out["chk_mvp_search"] = abs(_golden_min(lambda w: port(w)[1], 0.0, 1.5) - m1)
    return out


# ================================================================ 3. workbook
PR = "'Prices and Returns'"
FIRST, LAST = 5, 5 + N_PRICES - 1          # price rows 5..65; returns rows 6..65
R0 = FIRST + 1
SUM_ROW, N_ROW, MEAN_ROW = LAST + 2, LAST + 3, LAST + 4   # 67, 68, 69


def _set(ws, ref, value, font=F_BASE, fmt=None, fill=None, align=None, border=True):
    cell = ws[ref]
    cell.value = value
    cell.font = font
    if fmt:
        cell.number_format = fmt
    if fill:
        cell.fill = fill
    if align:
        cell.alignment = align
    if border:
        cell.border = BOX
    return cell


def sheet_prices(wb, mar: pd.DataFrame, so: pd.DataFrame, downloaded: str):
    ws = wb.create_sheet("Prices and Returns")
    ws["A1"] = "Monthly adjusted closing prices and monthly returns: MAR (Stock 1) and SO (Stock 2)"
    ws["A1"].font = F_TITLE
    ws["A2"] = (f"Source: Yahoo Finance historical data, Frequency = Monthly, column 'Adj Close' "
                f"(dividends and splits adjusted){PRICE_NOTE}. Downloaded {downloaded}. Each month = adjusted close on the "
                f"month's last trading day (Yahoo labels the bar with the 1st of the month).")
    ws["A3"] = ("Blue = input prices typed from Yahoo Finance; black = formulas. "
                "Return r(t) = P(t) / P(t-1) - 1. Deviations use the mean in row 69 (population formulas, n = 60).")
    for ref in ("A2", "A3"):
        ws[ref].font = F_NOTE

    heads = ["Obs", "Month", "MAR Adj Close ($)", "SO Adj Close ($)", "MAR return r1", "SO return r2",
             "r1 - mean r1", "r2 - mean r2", "(r1 - mean r1)^2", "(r2 - mean r2)^2",
             "(r1 - mean r1) x (r2 - mean r2)", "Both fell? (1 = yes)"]
    for j, h in enumerate(heads, start=1):
        _set(ws, f"{get_column_letter(j)}4", h, F_BOLD, fill=FILL_HEAD, align=CENTER)

    for i in range(N_PRICES):
        row = FIRST + i
        m = mar["month"].iloc[i]
        _set(ws, f"A{row}", i, fmt=FMT_INT)
        _set(ws, f"B{row}", datetime(m.year, m.month, 1), fmt="mmm yyyy")
        _set(ws, f"C{row}", float(mar["adj_close"].iloc[i]), F_INPUT, FMT_PRICE)
        _set(ws, f"D{row}", float(so["adj_close"].iloc[i]), F_INPUT, FMT_PRICE)
        if row == FIRST:
            for col in "EFGHIJKL":
                _set(ws, f"{col}{row}", "base month" if col == "E" else None, F_NOTE)
            continue
        _set(ws, f"E{row}", f"=C{row}/C{row-1}-1", fmt=FMT_RET)
        _set(ws, f"F{row}", f"=D{row}/D{row-1}-1", fmt=FMT_RET)
        _set(ws, f"G{row}", f"=E{row}-$E${MEAN_ROW}", fmt=FMT_RET)
        _set(ws, f"H{row}", f"=F{row}-$F${MEAN_ROW}", fmt=FMT_RET)
        _set(ws, f"I{row}", f"=G{row}^2", fmt=FMT_VAR)
        _set(ws, f"J{row}", f"=H{row}^2", fmt=FMT_VAR)
        _set(ws, f"K{row}", f"=G{row}*H{row}", fmt=FMT_VAR)
        _set(ws, f"L{row}", f"=IF(AND(E{row}<0,F{row}<0),1,0)", fmt=FMT_INT)

    rng = lambda c: f"{c}{R0}:{c}{LAST}"
    _set(ws, f"A{SUM_ROW}", "Sum over the 60 months (Σ)", F_BOLD, fill=FILL_KEY)
    _set(ws, f"A{N_ROW}", "n = number of monthly returns", F_BOLD, fill=FILL_KEY)
    _set(ws, f"A{MEAN_ROW}", "Mean = Σ / n", F_BOLD, fill=FILL_KEY)
    for r in (SUM_ROW, N_ROW, MEAN_ROW):
        ws.merge_cells(f"A{r}:D{r}")
    sum_fmt = {"E": FMT_6, "F": FMT_6, "G": FMT_VAR, "H": FMT_VAR,
               "I": FMT_VAR, "J": FMT_VAR, "K": FMT_VAR, "L": FMT_INT}
    for col, fmt in sum_fmt.items():
        _set(ws, f"{col}{SUM_ROW}", f"=SUM({rng(col)})", F_BOLD, fmt, FILL_KEY)
    _set(ws, f"E{N_ROW}", f"=COUNT({rng('E')})", F_BOLD, FMT_INT, FILL_KEY)
    _set(ws, f"F{N_ROW}", f"=COUNT({rng('F')})", F_BOLD, FMT_INT, FILL_KEY)
    _set(ws, f"E{MEAN_ROW}", f"=E{SUM_ROW}/E{N_ROW}", F_BOLD, FMT_RET, FILL_KEY)
    _set(ws, f"F{MEAN_ROW}", f"=F{SUM_ROW}/F{N_ROW}", F_BOLD, FMT_RET, FILL_KEY)
    ws[f"A{MEAN_ROW + 1}"] = ("Check: the deviations in columns G and H sum to zero (up to rounding), "
                              "as they must around the mean.")
    ws[f"A{MEAN_ROW + 1}"].font = F_NOTE

    widths = [6, 11, 15, 15, 13, 13, 13, 13, 15, 15, 19, 12]
    for j, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(j)].width = w
    ws.row_dimensions[4].height = 30
    ws.freeze_panes = "C5"
    return ws


def sheet_part_a(wb):
    ws = wb.create_sheet("Part a")
    ws["A1"] = "Part a: average monthly returns, standard deviations, annualised figures, covariance, correlation"
    ws["A1"].font = F_TITLE
    ws["A2"] = ("Stock 1 = Marriott International, Inc. (MAR, Nasdaq, hotels); Stock 2 = The Southern Company "
                "(SO, NYSE, electric utility). Population formulas (divide by n = 60), as taught in Lesson 8.")
    ws["A2"].font = F_NOTE

    _set(ws, "A4", None)
    _set(ws, "B4", "Months per year (annualisation factor)", F_BOLD)
    _set(ws, "C4", MONTHS_PER_YEAR, F_INPUT, FMT_INT, FILL_INPUT)
    _set(ws, "D4", "input", F_NOTE)
    _set(ws, "E4", "Annualise: mean x 12; standard deviation x √12; variance and covariance x 12; "
                   "correlation unchanged.", F_NOTE, align=WRAP)

    heads = ["Step", "Item", "MAR (Stock 1)", "SO (Stock 2)", "Excel formula / method"]
    for j, h in enumerate(heads, start=1):
        _set(ws, f"{get_column_letter(j)}6", h, F_BOLD, fill=FILL_HEAD, align=CENTER)

    pr = lambda c, a=R0, b=LAST: f"{PR}!{c}{a}:{c}{b}"
    tp = FMT_PRICE
    ex = (f'="MAR: "&TEXT({PR}!C{R0},"{tp}")&" / "&TEXT({PR}!C{FIRST},"{tp}")&" - 1 = "'
          f'&TEXT({PR}!E{R0},"0.0000%")&";   SO: "&TEXT({PR}!D{R0},"{tp}")&" / "'
          f'&TEXT({PR}!D{FIRST},"{tp}")&" - 1 = "&TEXT({PR}!F{R0},"0.0000%")')
    # (row, step, item, MAR formula, SO formula or None for a pair value, number format, method text, font)
    rows = [
        (7, "1", "Monthly adjusted closing prices: number of observations",
         f"=COUNT({pr('C', FIRST)})", f"=COUNT({pr('D', FIRST)})", FMT_INT, "COUNT; Nov 2021 to Nov 2026", F_BASE),
        (8, "", "First price (Nov 2021)", f"={PR}!C{FIRST}", f"={PR}!D{FIRST}", FMT_PRICE,
         "link to 'Prices and Returns'", F_LINK),
        (9, "", "Last price (Nov 2026)", f"={PR}!C{LAST}", f"={PR}!D{LAST}", FMT_PRICE,
         "link to 'Prices and Returns'", F_LINK),
        (10, "2", "Monthly returns: number of returns", f"=COUNT({pr('E')})", f"=COUNT({pr('F')})", FMT_INT,
         "r(t) = P(t) / P(t-1) - 1; Dec 2021 to Nov 2026", F_BASE),
        (11, "", "Worked example: Dec 2021 return", f"={PR}!E{R0}", f"={PR}!F{R0}", FMT_RET, ex, F_LINK),
        (12, "3", "Average monthly return", f"=AVERAGE({pr('E')})", f"=AVERAGE({pr('F')})", FMT_RET,
         "Excel: AVERAGE(returns)", F_BASE),
        (13, "4", "Monthly variance", f"=_xlfn.VAR.P({pr('E')})", f"=_xlfn.VAR.P({pr('F')})", FMT_VAR,
         "Excel: VAR.P(returns)  (population, divide by 60)", F_BASE),
        (14, "5", "Monthly standard deviation", f"=_xlfn.STDEV.P({pr('E')})", f"=_xlfn.STDEV.P({pr('F')})",
         FMT_RET, "Excel: STDEV.P(returns)", F_BASE),
        (15, "6", "Annualised mean return", "=C12*$C$4", "=D12*$C$4", FMT_ANN, "monthly mean x 12", F_BOLD),
        (16, "7", "Annualised standard deviation", "=C14*SQRT($C$4)", "=D14*SQRT($C$4)", FMT_ANN,
         "monthly SD x √12", F_BOLD),
        (17, "", "Annualised variance (used in parts b to f)", "=C13*$C$4", "=D13*$C$4", FMT_VAR,
         "monthly variance x 12 (= annualised SD squared)", F_BASE),
        (18, "8", "Covariance (monthly), one value for the pair",
         f"=_xlfn.COVARIANCE.P({pr('E')},{pr('F')})", None, FMT_VAR, "Excel: COVARIANCE.P(MAR returns, SO returns)",
         F_BASE),
        (19, "", "Covariance (annualised)", "=C18*$C$4", None, FMT_VAR, "monthly covariance x 12", F_BOLD),
        (20, "9", "Correlation coefficient ρ12, one value for the pair",
         f"=CORREL({pr('E')},{pr('F')})", None, FMT_RHO, "Excel: CORREL(MAR returns, SO returns); "
         "unchanged by annualisation", F_BOLD),
    ]
    for r, step, item, f1, f2, fmt, method, font in rows:
        _set(ws, f"A{r}", step, F_BOLD, align=CENTER)
        _set(ws, f"B{r}", item, F_BASE, align=WRAP)
        _set(ws, f"C{r}", f1, font, fmt, FILL_KEY if font is F_BOLD else None)
        if f2 is None:
            _set(ws, f"D{r}", None)
            ws.merge_cells(f"C{r}:D{r}")
            ws[f"C{r}"].alignment = Alignment(horizontal="center")
        else:
            _set(ws, f"D{r}", f2, font, fmt, FILL_KEY if font is F_BOLD else None)
        # row 11 holds a live text formula (the worked example); all other rows hold a plain note
        _set(ws, f"E{r}", method, F_BASE if r == 11 else F_NOTE, align=WRAP)

    _set(ws, "B21", "Data check", F_BOLD)
    _set(ws, "C21", '=IF(AND(C7=61,D7=61,C10=60,D10=60),"OK: 61 prices and 60 returns per stock",'
                    '"CHECK DATA")', F_BOLD)
    ws.merge_cells("C21:E21")

    # ---------------------------------------------------------- by-hand check
    ws["A23"] = "By-hand check: each statistic written out from the column sums, compared with Excel's function"
    ws["A23"].font = F_BOLD
    heads = ["", "Quantity (by-hand formula)", "MAR by hand", "SO by hand", "MAR Excel function",
             "SO Excel function", "Match?"]
    for j, h in enumerate(heads, start=1):
        _set(ws, f"{get_column_letter(j)}24", h or None, F_BOLD, fill=FILL_HEAD, align=CENTER)
    hand = [
        # row, label, MAR by hand, SO by hand (None = pair value), MAR function, SO function, fmt
        (25, "Σr (sum of the 60 monthly returns)", f"={PR}!E{SUM_ROW}", f"={PR}!F{SUM_ROW}", None, None, FMT_6),
        (26, "Mean = Σr / 60", f"=C25/{PR}!E{N_ROW}", f"=D25/{PR}!F{N_ROW}", "=C12", "=D12", FMT_RET),
        (27, "Σ(r - mean)²", f"={PR}!I{SUM_ROW}", f"={PR}!J{SUM_ROW}", None, None, FMT_VAR),
        (28, "Variance = Σ(r - mean)² / 60", f"=C27/{PR}!E{N_ROW}", f"=D27/{PR}!F{N_ROW}", "=C13", "=D13", FMT_VAR),
        (29, "SD = √variance", "=SQRT(C28)", "=SQRT(D28)", "=C14", "=D14", FMT_RET),
        (30, "Σ[(r1 - mean1)(r2 - mean2)]", f"={PR}!K{SUM_ROW}", None, None, None, FMT_VAR),
        (31, "Covariance = Σ[(r1 - mean1)(r2 - mean2)] / 60", f"=C30/{PR}!E{N_ROW}", None, "=C18", None, FMT_VAR),
        (32, "Correlation = annual covariance / (σ1 x σ2), annual figures", "=C19/(C16*D16)", None, "=C20", None,
         FMT_RHO),
        (33, "Correlation = monthly covariance / (σ1 x σ2), monthly figures", "=C31/(C29*D29)", None, "=C20", None,
         FMT_RHO),
    ]
    for r, label, h1, h2, f1, f2, fmt in hand:
        _set(ws, f"A{r}", None)
        _set(ws, f"B{r}", label, F_BASE, align=WRAP)
        _set(ws, f"C{r}", h1, F_LINK if h1.startswith(f"={PR}") else F_BASE, fmt)
        _set(ws, f"D{r}", h2, F_LINK if (h2 or "").startswith(f"={PR}") else F_BASE, fmt if h2 else None)
        _set(ws, f"E{r}", f1, F_BASE, fmt if f1 else None)
        _set(ws, f"F{r}", f2, F_BASE, fmt if f2 else None)
        if f1 is None:
            _set(ws, f"G{r}", "-", F_NOTE, align=CENTER)
        elif h2 is None:
            _set(ws, f"G{r}", f'=IF(ABS(C{r}-E{r})<1E-12,"Match","CHECK")', F_BOLD, align=CENTER)
        else:
            _set(ws, f"G{r}", f'=IF(AND(ABS(C{r}-E{r})<1E-12,ABS(D{r}-F{r})<1E-12),"Match","CHECK")',
                 F_BOLD, align=CENTER)
    _set(ws, "B34", "All by-hand results equal the Excel functions (difference < 1E-12)?", F_BOLD, align=WRAP)
    _set(ws, "C34", '=IF(COUNTIF(G25:G33,"CHECK")=0,"YES","NO")', F_BOLD, fill=FILL_KEY, align=CENTER)

    ws["A36"] = ("Number of months in which both stocks fell (used in part g): ")
    ws["A36"].font = F_BASE
    _set(ws, "E36", f"={PR}!L{SUM_ROW}", F_LINK_BOLD, FMT_INT)
    ws["F36"] = "out of"
    ws["F36"].font = F_BASE
    _set(ws, "G36", f"={PR}!E{N_ROW}", F_LINK, FMT_INT)

    for col, w in zip("ABCDEFG", [6, 46, 16, 16, 44, 16, 10]):
        ws.column_dimensions[col].width = w
    ws.row_dimensions[6].height = 28
    ws.row_dimensions[24].height = 28
    ws.row_dimensions[4].height = 28
    ws.row_dimensions[11].height = 40
    return ws


PA = "'Part a'"
PB_FIRST = 14
PB_LAST = PB_FIRST + N_GRID - 1             # rows 14..44
PB_ROW_100 = PB_FIRST + 20                  # w1 = 100% MAR
PB_ROW_50 = PB_FIRST + 10                   # w1 = 50% (worked example)


def sheet_part_b(wb):
    ws = wb.create_sheet("Part b IOS")
    ws["A1"] = "Part b: investment opportunity set of MAR and SO (w1 = 0% to 150% in 5% steps)"
    ws["A1"].font = F_TITLE
    ws["A2"] = ("Purpose: show every combination of expected return and risk available from splitting the fund between "
                "MAR (w1) and SO (w2 = 1 - w1). w1 above 100% means short-selling SO and investing the proceeds in MAR.")
    ws["A2"].font = F_NOTE

    _set(ws, "B3", "Inputs, annualised (from Part a)", F_BOLD, fill=FILL_HEAD)
    _set(ws, "C3", "Value", F_BOLD, fill=FILL_HEAD, align=CENTER)
    inputs = [
        (4, "E(r1): MAR expected return", f"={PA}!C15", FMT_ANN, F_LINK),
        (5, "E(r2): SO expected return", f"={PA}!D15", FMT_ANN, F_LINK),
        (6, "σ1: MAR standard deviation", f"={PA}!C16", FMT_ANN, F_LINK),
        (7, "σ2: SO standard deviation", f"={PA}!D16", FMT_ANN, F_LINK),
        (8, "ρ12: correlation", f"={PA}!C20", FMT_RHO, F_LINK),
        (9, "Cov12 = ρ12 x σ1 x σ2", "=C8*C6*C7", FMT_VAR, F_BASE),
        (10, "Weight step", W_STEP, "0%", F_INPUT),
    ]
    for r, label, val, fmt, font in inputs:
        _set(ws, f"B{r}", label)
        _set(ws, f"C{r}", val, font, fmt, FILL_INPUT if r == 10 else None)
    _set(ws, "E4", "E(rp) = w1 x E(r1) + w2 x E(r2)", F_BOLD, border=False)
    _set(ws, "E5", "σp = [w1² σ1² + w2² σ2² + 2 w1 w2 ρ12 σ1 σ2]^0.5", F_BOLD, border=False)
    _set(ws, "E6", "w2 = 1 - w1", F_BOLD, border=False)
    _set(ws, "E8", "Check: ρ12 x σ1 x σ2 equals the annual covariance in Part a?", F_NOTE, border=False)
    _set(ws, "I8", f'=IF(ABS(C9-{PA}!C19)<1E-12,"Match","CHECK")', F_BOLD, align=CENTER)

    heads = ["Portfolio", "w1 (MAR)", "w2 (SO) = 1 - w1", "E(rp)", "w1² σ1²", "w2² σ2²",
             "2 w1 w2 ρ12 σ1 σ2", "σp² (sum of the three terms)", "σp = √σp²", "Note"]
    for j, h in enumerate(heads, start=1):
        _set(ws, f"{get_column_letter(j)}13", h, F_BOLD, fill=FILL_HEAD, align=CENTER)
    for i in range(N_GRID):
        r = PB_FIRST + i
        key = r in (PB_ROW_50,)
        fill = FILL_KEY if key else None
        _set(ws, f"A{r}", i + 1, fmt=FMT_INT, align=CENTER, fill=fill)
        _set(ws, f"B{r}", f"=ROUND((A{r}-1)*$C$10,10)", fmt="0%", fill=fill)
        _set(ws, f"C{r}", f"=1-B{r}", fmt="0%", fill=fill)
        _set(ws, f"D{r}", f"=B{r}*$C$4+C{r}*$C$5", F_BOLD, FMT_ANN, fill)
        _set(ws, f"E{r}", f"=B{r}^2*$C$6^2", fmt=FMT_6, fill=fill)
        _set(ws, f"F{r}", f"=C{r}^2*$C$7^2", fmt=FMT_6, fill=fill)
        _set(ws, f"G{r}", f"=2*B{r}*C{r}*$C$8*$C$6*$C$7", fmt=FMT_6, fill=fill)
        _set(ws, f"H{r}", f"=E{r}+F{r}+G{r}", fmt=FMT_6, fill=fill)
        _set(ws, f"I{r}", f"=SQRT(H{r})", F_BOLD, FMT_ANN, fill)
        _set(ws, f"J{r}", (f'=IF(B{r}=0,"100% SO",IF(B{r}=1,"100% MAR",IF(C{r}<0,"short-sells SO","")))'
                           f'&IF(I{r}=MIN($I${PB_FIRST}:$I${PB_LAST}),"  <- lowest σ in grid","")'
                           f'&IF(B{r}=0.5,"  (worked example)","")'), F_NOTE, fill=fill)

    g = lambda c: f"${c}${PB_FIRST}:${c}${PB_LAST}"
    _set(ws, f"B{PB_LAST + 2}", "Lowest σp in the grid", F_BOLD)
    _set(ws, f"C{PB_LAST + 2}", f"=MIN({g('I')})", F_BOLD, FMT_ANN, FILL_KEY)
    _set(ws, f"D{PB_LAST + 2}", "at w1 =", align=Alignment(horizontal="right"))
    _set(ws, f"E{PB_LAST + 2}", f"=INDEX({g('B')},MATCH(C{PB_LAST + 2},{g('I')},0))", F_BOLD, "0%", FILL_KEY)
    _set(ws, f"F{PB_LAST + 2}", "E(rp) there =", align=Alignment(horizontal="right"))
    _set(ws, f"G{PB_LAST + 2}", f"=INDEX({g('D')},MATCH(C{PB_LAST + 2},{g('I')},0))", F_BOLD, FMT_ANN, FILL_KEY)
    ws[f"H{PB_LAST + 2}"] = "(the exact minimum-variance weight is found by formula in part d)"
    ws[f"H{PB_LAST + 2}"].font = F_NOTE

    r50 = PB_ROW_50
    ex_r = PB_LAST + 4
    ws[f"A{ex_r}"] = "Worked example: 50% MAR / 50% SO"
    ws[f"A{ex_r}"].font = F_BOLD
    ws[f"A{ex_r + 1}"] = (f'="E(rp) = "&TEXT(B{r50},"0.00")&" x "&TEXT($C$4,"0.00%")&" + "&TEXT(C{r50},"0.00")'
                          f'&" x "&TEXT($C$5,"0.00%")&" = "&TEXT(D{r50},"0.00%")')
    # covariance term written as 2 w1 w2 Cov12 (Cov12 = ρ12 σ1 σ2, cell C9) and 8 dp, so the line re-adds by hand
    ws[f"A{ex_r + 2}"] = (f'="σp² = "&TEXT(B{r50},"0.00")&"² x "&TEXT($C$6^2,"0.0000000000")&" + "&TEXT(C{r50},"0.00")'
                          f'&"² x "&TEXT($C$7^2,"0.0000000000")&" + 2 x "&TEXT(B{r50},"0.00")&" x "&TEXT(C{r50},"0.00")'
                          f'&" x "&TEXT($C$9,"0.0000000000")&" = "&TEXT(E{r50},"0.00000000")&" + "'
                          f'&TEXT(F{r50},"0.00000000")&" + "&TEXT(G{r50},"0.00000000")&" = "&TEXT(H{r50},"0.00000000")')
    ws[f"A{ex_r + 3}"] = f'="σp = √"&TEXT(H{r50},"0.00000000")&" = "&TEXT(I{r50},"0.00%")'
    for k in range(1, 4):
        ws[f"A{ex_r + k}"].font = F_BASE

    # ------------------------------------------------------------------ chart
    from openpyxl.chart import Reference, ScatterChart, Series
    from openpyxl.chart.marker import Marker

    ch = ScatterChart()
    ch.title = "Investment Opportunity Set"
    ch.style = 13
    ch.x_axis.title = "Standard Deviation"
    ch.y_axis.title = "Expected Return"
    ch.x_axis.number_format = "0%"
    ch.y_axis.number_format = "0%"
    ch.x_axis.scaling.min, ch.x_axis.scaling.max, ch.x_axis.majorUnit = 0.10, 0.40, 0.05
    ch.y_axis.scaling.min, ch.y_axis.scaling.max, ch.y_axis.majorUnit = 0.10, 0.35, 0.05
    ch.x_axis.delete = False
    ch.y_axis.delete = False
    ch.roundedCorners = False
    ch.legend.position = "b"
    ch.legend.overlay = False
    ch.height, ch.width = 11, 18

    def add(name, r1, r2, color, dash=None, marker="circle", size=4, line=True):
        s = Series(Reference(ws, min_col=4, min_row=r1, max_row=r2),
                   Reference(ws, min_col=9, min_row=r1, max_row=r2), title=name)
        s.marker = Marker(symbol=marker, size=size)
        s.marker.graphicalProperties.solidFill = color
        s.marker.graphicalProperties.line.solidFill = color
        if line:
            s.graphicalProperties.line.solidFill = color
            s.graphicalProperties.line.width = 22000
            if dash:
                s.graphicalProperties.line.dashStyle = dash
        else:
            s.graphicalProperties.line.noFill = True
        s.smooth = False
        ch.series.append(s)

    add("Long-only portfolios (0% to 100% MAR)", PB_FIRST, PB_ROW_100, "257DE0")
    add("Short-selling SO (100% to 150% MAR)", PB_ROW_100, PB_LAST, "257DE0", dash="dash")
    add("SO (100% SO)", PB_FIRST, PB_FIRST, "00B894", marker="diamond", size=9, line=False)
    add("MAR (100% MAR)", PB_ROW_100, PB_ROW_100, "F47230", marker="diamond", size=9, line=False)
    ch.title.overlay = False
    ch.x_axis.title.overlay = False
    ch.y_axis.title.overlay = False
    ws.add_chart(ch, "L3")

    for col, w in zip("ABCDEFGHIJ", [10, 32, 16, 11, 12, 12, 17, 17, 11, 30]):
        ws.column_dimensions[col].width = w
    ws.row_dimensions[13].height = 30
    ws.freeze_panes = "A14"
    return ws


P10, P8 = "0.0000000000", "0.00000000"          # TEXT() formats used in the written-out working


def tx(*parts) -> str:
    """Build a text formula: plain strings are literal text, (cell, fmt) pairs become TEXT(cell, fmt)."""
    out = []
    for p in parts:
        if isinstance(p, tuple):
            out.append(f'TEXT({p[0]},"{p[1]}")')
        else:
            out.append('"' + p.replace('"', '""') + '"')
    return "=" + "&".join(out)


def sheet_part_cd(wb, title: str, inputs: dict, linked: bool) -> dict:
    """Parts c, d and e on one sheet, all live formulas.

    inputs: E1, E2, s1, s2, rho, cov_a -> a link formula (linked=True, green) or a typed value (blue).
    Returns {key: cell} for the Excel-vs-Python comparison (keys match compute_part_cd)."""
    ws = wb.create_sheet(title)
    ref = {}
    ws["A1"] = ("Parts c to e: optimal risky portfolio (ORP), minimum-variance portfolio (MVP) and efficient "
                "frontier of MAR and SO")
    ws["A1"].font = F_TITLE
    ws["A2"] = ("Stock 1 = MAR, stock 2 = SO. Column C holds live formulas; column D writes each step out with the "
                "numbers, ready for the report. Yellow cells are inputs you may change.")
    ws["A2"].font = F_NOTE

    def head(r, text):
        _set(ws, f"B{r}", text, F_BOLD, fill=FILL_HEAD)
        _set(ws, f"C{r}", "Value", F_BOLD, fill=FILL_HEAD, align=CENTER)
        _set(ws, f"D{r}", "Working with the numbers", F_BOLD, fill=FILL_HEAD, border=False)

    def line(r, key, label, value, fmt=None, work=None, font=F_BASE, fill=None):
        _set(ws, f"B{r}", label)
        _set(ws, f"C{r}", value, font, fmt, fill)
        if work is not None:
            _set(ws, f"D{r}", work, F_BASE, border=False)
        if key:
            ref[key] = f"C{r}"
        return f"C{r}"

    in_font = F_LINK if linked else F_INPUT
    src = "Part a" if linked else "Part A (group table), typed"

    # ---------------------------------------------------------------- inputs
    head(4, "Inputs (annualised, from Part a)")
    E1 = line(5, None, "E(r1): MAR expected return", inputs["E1"], "0.00000000%", f"{src}: average monthly return x 12",
              in_font)
    E2 = line(6, None, "E(r2): SO expected return", inputs["E2"], "0.00000000%", f"{src}: average monthly return x 12",
              in_font)
    s1 = line(7, None, "σ1: MAR standard deviation", inputs["s1"], "0.00000000%", f"{src}: monthly SD x √12", in_font)
    s2 = line(8, None, "σ2: SO standard deviation", inputs["s2"], "0.00000000%", f"{src}: monthly SD x √12", in_font)
    rho = line(9, None, "ρ12: correlation", inputs["rho"], "0.000000000000", f"{src}: CORREL", in_font)
    v1 = line(10, "v1", "σ1² = σ1 x σ1", f"={s1}^2", P10, tx("= ", (s1, P10), "² = ", ("C10", P10)))
    v2 = line(11, "v2", "σ2² = σ2 x σ2", f"={s2}^2", P10, tx("= ", (s2, P10), "² = ", ("C11", P10)))
    cov = line(12, "cov", "ρ12σ1σ2 = ρ12 x σ1 x σ2 (the annual covariance)", f"={rho}*{s1}*{s2}", P10,
               tx("= ", (rho, "0.000000000000"), " x ", (s1, P10), " x ", (s2, P10), " = ", ("C12", P10)))
    line(13, "cov_a", "Check: annual covariance in Part a", inputs["cov_a"], P10,
         '=IF(ABS(C12-C13)<1E-12,"Match: same covariance","CHECK")', in_font)
    ref["flag_cov"] = "D13"

    # ---------------------------------------------------------------- part c step 1: rf
    a_ = RF_AUCTION
    head(15, "Part c, step 1: risk-free rate (13-week US Treasury bill, daily secondary-market rate)")
    line(16, None, "Source", RF_DAILY["name"], None, None, F_INPUT)
    line(17, None, "Date of the rate (end of the sample: the date of the last monthly price in part a)",
         RF_DAILY["date"], "d mmm yyyy", None, F_INPUT)
    days = line(18, "days", "Maturity: 13 weeks, t = days to maturity", RF_DAILY["days"], FMT_INT, None, F_INPUT)
    dq = line(19, None, "Quoted rate d (a discount rate: % of face value, 360-day year)", inputs["rf_d"], "0.000%",
              "<- typed from the ^IRX daily close; converted below into an annual yield on the price paid",
              F_INPUT, FILL_INPUT)
    pr = line(20, "rf_price", "Price per $100 implied by the quote: P = 100 x (1 − d x t / 360)",
              f"=100*(1-{dq}*{days}/360)", "0.000000",
              tx("= 100 x (1 − ", (dq, "0.00000"), " x ", (days, "0"), " / 360) = ", ("C20", "0.000000")))
    line(21, "rf_exact", "Annual yield on the price paid = (100 − P) / P x 365 / t", f"=(100-{pr})/{pr}*365/{days}",
         "0.0000%", tx("= (100 − ", (pr, "0.000000"), ") / ", (pr, "0.000000"), " x 365 / ", (days, "0"), " = ",
                       ("C21", "0.0000%")))
    _set(ws, "B22", f"Check of the conversion with the official 13-week auction of {a_['auction']:%-d %b %Y} "
                    f"(TreasuryDirect, CUSIP {a_['cusip']}):", F_NOTE, border=False)
    hq = line(23, None, "Auction high rate (a discount rate), as published", a_["high_rate"], "0.000%", None, F_INPUT)
    line(24, "auction_check", "Same conversion: 365 x d / (360 − d x t)", f"=365*{hq}/(360-{hq}*{days})", "0.0000%",
         tx("= 365 x ", (hq, "0.00000"), " / (360 − ", (hq, "0.00000"), " x ", (days, "0"), ") = ",
            ("C24", "0.000%")))
    line(25, None, "Investment rate published for that auction", a_["investment_rate"], "0.000%", None, F_INPUT)
    _set(ws, "B26", "Conversion reproduces the published investment rate?")
    _set(ws, "C26", '=IF(ABS(C24-C25)<0.000005,"Yes","CHECK")', F_BOLD, align=CENTER)
    ref["flag_rates"] = "C26"
    rf = line(27, "rf", "rf used in parts c to f = the yield rounded to 3 dp (the precision of the quote)",
              "=ROUND(C21,5)", "0.000%", None, F_BOLD, FILL_KEY)
    ws["B28"] = (f"Sources: Yahoo Finance (2026) 13 Week Treasury Bill (^IRX), {RF_DAILY['url']}; conversion check: "
                 f"U.S. Department of the Treasury, Bureau of the Fiscal Service (2026) Treasury auction results, "
                 f"{a_['url']}")
    ws["B28"].font = F_NOTE

    # ---------------------------------------------------------------- part c step 2: ORP weights
    head(30, "Part c, step 2: weights of the optimal risky portfolio (ORP), the combination with the highest Sharpe ratio")
    _set(ws, "B31", "Formula (study guide), stock 1 = MAR, stock 2 = SO:   w1 = {[E(r1) − rf] x σ2² − [E(r2) − rf] x "
                    "ρ12σ1σ2} / {[E(r1) − rf] x σ2² + [E(r2) − rf] x σ1² − [E(r1) − rf + E(r2) − rf]ρ12σ1σ2},   "
                    "w2 = 1 − w1", F_BOLD, border=False)
    x1 = line(32, "x1", "E(r1) − rf: MAR excess return", f"={E1}-{rf}", "0.00000000%",
              tx("= ", (E1, "0.00000000%"), " − ", (rf, "0.000%"), " = ", ("C32", "0.00000000%")))
    x2 = line(33, "x2", "E(r2) − rf: SO excess return", f"={E2}-{rf}", "0.00000000%",
              tx("= ", (E2, "0.00000000%"), " − ", (rf, "0.000%"), " = ", ("C33", "0.00000000%")))
    t1 = line(34, "t1", "Term 1 = [E(r1) − rf] x σ2²", f"={x1}*{v2}", P8,
              tx("= ", (x1, P10), " x ", (v2, P10), " = ", ("C34", P8)))
    t2 = line(35, "t2", "Term 2 = [E(r2) − rf] x ρ12σ1σ2", f"={x2}*{cov}", P8,
              tx("= ", (x2, P10), " x ", (cov, P10), " = ", ("C35", P8)))
    num = line(36, "orp_num", "Numerator = Term 1 − Term 2", f"={t1}-{t2}", P8,
               tx("= ", (t1, P8), " − ", (t2, P8), " = ", ("C36", P8)), F_BOLD)
    t3 = line(37, "t3", "Term 3 = [E(r2) − rf] x σ1²", f"={x2}*{v1}", P8,
              tx("= ", (x2, P10), " x ", (v1, P10), " = ", ("C37", P8)))
    t4 = line(38, "t4", "Term 4 = [E(r1) − rf + E(r2) − rf] x ρ12σ1σ2", f"=({x1}+{x2})*{cov}", P8,
              tx("= (", (x1, P10), " + ", (x2, P10), ") x ", (cov, P10), " = ", ("C38", P8)))
    den = line(39, "orp_den", "Denominator = Term 1 + Term 3 − Term 4", f"={t1}+{t3}-{t4}", P8,
               tx("= ", (t1, P8), " + ", (t3, P8), " − ", (t4, P8), " = ", ("C39", P8)), F_BOLD)
    w1 = line(40, "orp_w1", "w1 (MAR) = Numerator / Denominator", f"={num}/{den}", "0.0000%",
              tx("= ", (num, P8), " / ", (den, P8), " = ", ("C40", "0.0000%")), F_BOLD, FILL_KEY)
    w2 = line(41, "orp_w2", "w2 (SO) = 1 − w1", f"=1-{w1}", "0.0000%",
              tx("= 1 − ", (w1, "0.0000%"), " = ", ("C41", "0.0000%")), F_BOLD, FILL_KEY)
    line(42, "orp_wsum", "Check: w1 + w2", f"={w1}+{w2}", "0.0000%")

    # ---------------------------------------------------------------- part c step 3: E, σ, Sharpe of the ORP
    head(44, "Part c, step 3: E(rORP), σORP and Sharpe ratio of the ORP")
    E = line(45, "orp_E", "E(rORP) = w1 x E(r1) + w2 x E(r2)", f"={w1}*{E1}+{w2}*{E2}", "0.0000%",
             tx("= ", (w1, P8), " x ", (E1, "0.00000000%"), " + ", (w2, P8), " x ", (E2, "0.00000000%"), " = ",
                ("C45", "0.0000%")), F_BOLD, FILL_KEY)
    a = line(46, "orp_a", "w1² σ1²", f"={w1}^2*{v1}", P8, tx("= ", (w1, P8), "² x ", (v1, P10), " = ", ("C46", P8)))
    bb = line(47, "orp_b", "w2² σ2²", f"={w2}^2*{v2}", P8, tx("= ", (w2, P8), "² x ", (v2, P10), " = ", ("C47", P8)))
    c = line(48, "orp_c", "2 w1 w2 ρ12σ1σ2", f"=2*{w1}*{w2}*{cov}", P8,
             tx("= 2 x ", (w1, P8), " x ", (w2, P8), " x ", (cov, P10), " = ", ("C48", P8)))
    var = line(49, "orp_var", "σ²ORP = w1²σ1² + w2²σ2² + 2w1w2ρ12σ1σ2", f"={a}+{bb}+{c}", P8,
               tx("= ", (a, P8), " + ", (bb, P8), " + ", (c, P8), " = ", ("C49", P8)))
    sd = line(50, "orp_sd", "σORP = √σ²ORP", f"=SQRT({var})", "0.0000%",
              tx("= √", (var, P8), " = ", ("C50", "0.0000%")), F_BOLD, FILL_KEY)
    sh = line(51, "orp_sharpe", "Sharpe ratio of the ORP = [E(rORP) − rf] / σORP", f"=({E}-{rf})/{sd}", "0.0000",
              tx("= (", (E, "0.0000%"), " − ", (rf, "0.000%"), ") / ", (sd, "0.0000%"), " = ", ("C51", "0.0000")),
              F_BOLD, FILL_KEY)
    line(52, "sharpe1", "Sharpe ratio of MAR alone = [E(r1) − rf] / σ1", f"={x1}/{s1}", "0.0000",
         tx("= ", (x1, "0.0000%"), " / ", (s1, "0.0000%"), " = ", ("C52", "0.0000")))
    line(53, "sharpe2", "Sharpe ratio of SO alone = [E(r2) − rf] / σ2", f"={x2}/{s2}", "0.0000",
         tx("= ", (x2, "0.0000%"), " / ", (s2, "0.0000%"), " = ", ("C53", "0.0000")))

    def sharpe_at(w):
        return (f"=(({w})*{E1}+(1-({w}))*{E2}-{rf})/SQRT(({w})^2*{v1}+(1-({w}))^2*{v2}"
                f"+2*({w})*(1-({w}))*{cov})")
    line(54, "sharpe_lo", "Check: Sharpe ratio if w1 is 0.1 percentage point lower", sharpe_at(f"{w1}-0.001"), P8,
         tx("below the ORP's ", (sh, P8)))
    line(55, "sharpe_hi", "Check: Sharpe ratio if w1 is 0.1 percentage point higher", sharpe_at(f"{w1}+0.001"), P8,
         tx("below the ORP's ", (sh, P8)))
    _set(ws, "B56", "ORP Sharpe ratio above both stocks and both neighbours (it is the maximum)?")
    _set(ws, "C56", f'=IF(AND({sh}>C52,{sh}>C53,{sh}>C54,{sh}>C55),"Yes","CHECK")', F_BOLD, align=CENTER)
    ref["flag_orp"] = "C56"

    # ---------------------------------------------------------------- part d: MVP weights
    head(58, "Part d: weights of the minimum-variance portfolio (MVP), the combination with the lowest variance")
    _set(ws, "B59", "Formula (study guide), stock 1 = MAR, stock 2 = SO:   w1 = (σ2² − ρ12σ1σ2) / (σ1² + σ2² − "
                    "2ρ12σ1σ2),   w2 = 1 − w1", F_BOLD, border=False)
    mn = line(60, "mvp_num", "Numerator = σ2² − ρ12σ1σ2", f"={v2}-{cov}", P8,
              tx("= ", (v2, P10), " − ", (cov, P10), " = ", ("C60", P8)), F_BOLD)
    md = line(61, "mvp_den", "Denominator = σ1² + σ2² − 2ρ12σ1σ2", f"={v1}+{v2}-2*{cov}", P8,
              tx("= ", (v1, P10), " + ", (v2, P10), " − 2 x ", (cov, P10), " = ", ("C61", P8)), F_BOLD)
    m1 = line(62, "mvp_w1", "w1 (MAR) = Numerator / Denominator", f"={mn}/{md}", "0.0000%",
              tx("= ", (mn, P8), " / ", (md, P8), " = ", ("C62", "0.0000%")), F_BOLD, FILL_KEY)
    m2 = line(63, "mvp_w2", "w2 (SO) = 1 − w1", f"=1-{m1}", "0.0000%",
              tx("= 1 − ", (m1, "0.0000%"), " = ", ("C63", "0.0000%")), F_BOLD, FILL_KEY)
    A_ = lambda c: f"${c[0]}${c[1:]}"      # absolute reference

    # ---------------------------------------------------------------- part e step 1: E and σ of the MVP
    head(65, "Part e, step 1: E(rMVP) and σMVP of the minimum-variance portfolio")
    mE = line(66, "mvp_E", "E(rMVP) = w1 x E(r1) + w2 x E(r2)", f"={m1}*{E1}+{m2}*{E2}", "0.0000%",
              tx("= ", (m1, P8), " x ", (E1, "0.00000000%"), " + ", (m2, P8), " x ", (E2, "0.00000000%"), " = ",
                 ("C66", "0.0000%")), F_BOLD, FILL_KEY)
    ma = line(67, "mvp_a", "w1² σ1²", f"={m1}^2*{v1}", P8, tx("= ", (m1, P8), "² x ", (v1, P10), " = ", ("C67", P8)))
    mb = line(68, "mvp_b", "w2² σ2²", f"={m2}^2*{v2}", P8, tx("= ", (m2, P8), "² x ", (v2, P10), " = ", ("C68", P8)))
    mc = line(69, "mvp_c", "2 w1 w2 ρ12σ1σ2", f"=2*{m1}*{m2}*{cov}", P8,
              tx("= 2 x ", (m1, P8), " x ", (m2, P8), " x ", (cov, P10), " = ", ("C69", P8)))
    mv = line(70, "mvp_var", "σ²MVP = w1²σ1² + w2²σ2² + 2w1w2ρ12σ1σ2", f"={ma}+{mb}+{mc}", P8,
              tx("= ", (ma, P8), " + ", (mb, P8), " + ", (mc, P8), " = ", ("C70", P8)))
    msd = line(71, "mvp_sd", "σMVP = √σ²MVP", f"=SQRT({mv})", "0.0000%",
               tx("= √", (mv, P8), " = ", ("C71", "0.0000%")), F_BOLD, FILL_KEY)
    line(72, "mvp_sharpe", "Sharpe ratio of the MVP = [E(rMVP) − rf] / σMVP (to set against the ORP's)",
         f"=({mE}-{rf})/{msd}", "0.0000",
         tx("= (", (mE, "0.0000%"), " − ", (rf, "0.000%"), ") / ", (msd, "0.0000%"), " = ", ("C72", "0.0000"),
            ", below the ORP's ", (sh, "0.0000")))

    def sd_at(w):
        return f"=SQRT(({w})^2*{v1}+(1-({w}))^2*{v2}+2*({w})*(1-({w}))*{cov})"
    line(73, "mvp_sd_lo", "Check: σ if w1 is 0.1 percentage point lower", sd_at(f"{m1}-0.001"), "0.000000%",
         tx("above the MVP's ", (msd, "0.000000%")))
    line(74, "mvp_sd_hi", "Check: σ if w1 is 0.1 percentage point higher", sd_at(f"{m1}+0.001"), "0.000000%",
         tx("above the MVP's ", (msd, "0.000000%")))
    _set(ws, "B75", "MVP σ below both neighbours and below both stocks (it is the minimum)?")
    _set(ws, "C75", f'=IF(AND({msd}<C73,{msd}<C74,{msd}<{s1},{msd}<{s2}),"Yes","CHECK")', F_BOLD, align=CENTER)
    ref["flag_mvp"] = "C75"

    # ---------------------------------------------------------------- part e step 2: the efficient frontier
    head(77, "Part e, step 2: the efficient frontier")
    _set(ws, "B78", "Long-only opportunity set (no short selling, w1 from 0% to 100%, as in part b). "
                    "Efficient frontier = the upper part of the opportunity set, from the MVP up to 100% MAR: the "
                    "highest expected return for each level of risk. Portfolios with w1 below the MVP weight, down to "
                    "100% SO, are inefficient (solid and dashed lines on the chart).", F_NOTE, border=False)
    line(79, None, "The efficient frontier starts at the MVP, w1 (MAR) =", f"={m1}", "0.00%",
         tx("efficient: w1 from ", (m1, "0.00%"), " to 100% MAR; inefficient: w1 from 0% to ", (m1, "0.00%")))
    sw = line(80, "same_w1", "Frontier portfolio with the same σ as 100% SO: w1 = 2 x w1(MVP)", f"=2*{m1}",
              "0.0000%", tx("= 2 x ", (m1, P8), " = ", ("C80", P8),
                            "   (σ² is symmetric about the MVP weight)"))
    sE = line(81, "same_E", "Its expected return = w1 x E(r1) + (1 − w1) x E(r2)", f"={sw}*{E1}+(1-{sw})*{E2}",
              "0.0000%", tx("= ", (sw, P8), " x ", (E1, "0.00000000%"), " + ", (f"1-{sw}", P8), " x ",
                            (E2, "0.00000000%"), " = ", ("C81", "0.0000%"), ", against ", (E2, "0.0000%"),
                            " for 100% SO"))
    sS = line(82, "same_sd", "Its σ = √(w1²σ1² + w2²σ2² + 2w1w2ρ12σ1σ2)", sd_at(sw), "0.0000%",
              tx("= ", ("C82", "0.0000%"), ", the same as σ2 = ", (s2, "0.0000%"), " for 100% SO"))
    _set(ws, "B83", "Same σ as 100% SO but a higher expected return (so 100% SO is inefficient)?")
    _set(ws, "C83", f'=IF(AND(ABS({sS}-{s2})<0.0000000001,{sE}>{E2}),"Yes","CHECK")', F_BOLD, align=CENTER)
    ref["flag_same"] = "C83"

    # ---------------------------------------------------------------- appendix: rf sensitivity
    S0 = 85
    _set(ws, f"B{S0}", "Appendix: ORP weight at other risk-free rates", F_BOLD, fill=FILL_HEAD)
    for col, h in zip("CDE", ["rf", "w1 (MAR)", "w2 (SO)"]):
        _set(ws, f"{col}{S0}", h, F_BOLD, fill=FILL_HEAD, align=CENTER)
    for i, (lab, r_) in enumerate(RF_SENS):
        r = S0 + 1 + i
        _set(ws, f"B{r}", lab)
        if r_ in ("used", "quote"):
            _set(ws, f"C{r}", f"={rf if r_ == 'used' else dq}", fmt="0.000%")
        else:
            _set(ws, f"C{r}", r_, F_INPUT, "0.000%", FILL_INPUT)
        y1, y2 = f"({E1}-C{r})", f"({E2}-C{r})"
        _set(ws, f"D{r}", f"=({y1}*{v2}-{y2}*{cov})/({y1}*{v2}+{y2}*{v1}-({y1}+{y2})*{cov})", fmt="0.00%")
        _set(ws, f"E{r}", f"=1-D{r}", fmt="0.00%")
        ref[f"sens_rf_{i}"], ref[f"sens_w1_{i}"], ref[f"sens_w2_{i}"] = f"C{r}", f"D{r}", f"E{r}"

    # ---------------------------------------------------------------- IOS table with ORP and MVP
    TT = S0 + len(RF_SENS) + 2              # title row
    STEP = f"$F${TT + 1}"
    T0 = TT + 3
    T1 = T0 + N_IOS - 1
    _set(ws, f"A{TT}", "Investment opportunity set with the ORP, MVP and efficient frontier (0% to 100% MAR in 5% "
                       "steps, as in Part b)", F_BOLD, border=False)
    _set(ws, f"E{TT + 1}", "Weight step", align=Alignment(horizontal="right"))
    _set(ws, f"F{TT + 1}", W_STEP, F_INPUT, "0%", FILL_INPUT)
    heads = ["Portfolio", "w1 (MAR)", "w2 (SO)", "E(rp)", "σp", "Sharpe = [E(rp) − rf] / σp", "Note",
             "Efficient frontier?"]
    for j, h in enumerate(heads, start=1):
        _set(ws, f"{get_column_letter(j)}{TT + 2}", h, F_BOLD, fill=FILL_HEAD, align=CENTER)
    rng = lambda col: f"${col}${T0}:${col}${T1}"
    for i in range(N_IOS):
        r = T0 + i
        _set(ws, f"A{r}", i + 1, fmt=FMT_INT, align=CENTER)
        _set(ws, f"B{r}", f"=ROUND((A{r}-1)*{STEP},10)", fmt="0%", align=CENTER)
        _set(ws, f"C{r}", f"=1-B{r}", fmt="0%", align=CENTER)
        _set(ws, f"D{r}", f"=B{r}*{A_(E1)}+C{r}*{A_(E2)}", fmt=FMT_ANN)
        _set(ws, f"E{r}", f"=SQRT(B{r}^2*{A_(v1)}+C{r}^2*{A_(v2)}+2*B{r}*C{r}*{A_(cov)})", fmt=FMT_ANN)
        _set(ws, f"F{r}", f"=(D{r}-{A_(rf)})/E{r}", fmt="0.0000")
        _set(ws, f"G{r}", (f'=IF(B{r}=0,"100% SO",IF(B{r}=1,"100% MAR",""))'
                           f'&IF(F{r}=MAX({rng("F")}),"highest Sharpe in grid (ORP is near)","")'
                           f'&IF(E{r}=MIN({rng("E")}),"lowest σ in grid (MVP is near)","")'), F_NOTE)
        _set(ws, f"H{r}", f'=IF(B{r}>={A_(m1)},"Yes","No: below the MVP")', align=CENTER)
        ref[f"tab_E_{i}"], ref[f"tab_sd_{i}"], ref[f"tab_sh_{i}"] = f"D{r}", f"E{r}", f"F{r}"
    rO, rM = T1 + 2, T1 + 3                 # the two portfolios, for the chart
    full = {"ORP": "Optimal risky portfolio (ORP)", "MVP": "Minimum-variance portfolio (MVP)"}
    for r, name, ww1, ww2, ee, ss in ((rO, "ORP", w1, w2, E, sd), (rM, "MVP", m1, m2, mE, msd)):
        _set(ws, f"A{r}", name, F_BOLD, align=CENTER, fill=FILL_KEY)
        _set(ws, f"B{r}", f"={ww1}", F_BOLD, "0.00%", FILL_KEY, CENTER)
        _set(ws, f"C{r}", f"={ww2}", F_BOLD, "0.00%", FILL_KEY, CENTER)
        _set(ws, f"D{r}", f"={ee}", F_BOLD, FMT_ANN, FILL_KEY)
        _set(ws, f"E{r}", f"={ss}", F_BOLD, FMT_ANN, FILL_KEY)
        _set(ws, f"F{r}", f"=(D{r}-{A_(rf)})/E{r}", F_BOLD, "0.0000", FILL_KEY)
        _set(ws, f"G{r}", f'="{full[name]}: "&TEXT(B{r},"0.00%")&" MAR / "&TEXT(C{r},"0.00%")&" SO"', F_NOTE)
        _set(ws, f"H{r}", "Yes" if name == "ORP" else "Yes: its lowest point", F_BOLD, align=CENTER)
    ref["tab_mvp_sharpe"] = f"F{rM}"

    r = rM + 2                              # grid vs formula
    for col, h in zip("BCDEF", ["Grid (above) vs formula", "Best grid w1", "Formula w1", "Within one 5% step?",
                                "Grid value"]):
        _set(ws, f"{col}{r}", h, F_BOLD, fill=FILL_HEAD, align=CENTER)
    _set(ws, f"B{r + 1}", "Highest Sharpe ratio in the grid vs ORP")
    _set(ws, f"C{r + 1}", f"=INDEX({rng('B')},MATCH(MAX({rng('F')}),{rng('F')},0))", fmt="0%")
    _set(ws, f"D{r + 1}", f"={w1}", fmt="0.00%")
    _set(ws, f"E{r + 1}", f'=IF(ABS(C{r + 1}-D{r + 1})<={STEP},"Yes","CHECK")', F_BOLD, align=CENTER)
    _set(ws, f"F{r + 1}", f"=MAX({rng('F')})", fmt="0.0000")
    _set(ws, f"B{r + 2}", "Lowest σ in the grid vs MVP")
    _set(ws, f"C{r + 2}", f"=INDEX({rng('B')},MATCH(MIN({rng('E')}),{rng('E')},0))", fmt="0%")
    _set(ws, f"D{r + 2}", f"={m1}", fmt="0.00%")
    _set(ws, f"E{r + 2}", f'=IF(ABS(C{r + 2}-D{r + 2})<={STEP},"Yes","CHECK")', F_BOLD, align=CENTER)
    _set(ws, f"F{r + 2}", f"=MIN({rng('E')})", fmt=FMT_ANN)
    ref.update(grid_max_sharpe_w1=f"C{r + 1}", grid_max_sharpe=f"F{r + 1}",
               grid_min_sd_w1=f"C{r + 2}", grid_min_sd=f"F{r + 2}",
               flag_grid_orp=f"E{r + 1}", flag_grid_mvp=f"E{r + 2}")

    # ---------------------------------------------------------------- chart data: the two parts of the curve
    CT = r + 4
    C0, C1 = CT + 2, CT + 2 + N_IOS - 1
    _set(ws, f"A{CT}", "Chart data: the efficient frontier (100% MAR down to the MVP) and the inefficient part "
                       "(100% SO up to the MVP). Repeated MVP rows add no new point.", F_BOLD, border=False)
    for col, h in zip("ABCDEFG", ["k", "Frontier w1 (MAR)", "E(rp)", "σp", "Below-MVP w1", "E(rp)", "σp"]):
        _set(ws, f"{col}{CT + 1}", h, F_BOLD, fill=FILL_HEAD, align=CENTER)
    for k in range(N_IOS):
        r = C0 + k
        _set(ws, f"A{r}", k, fmt=FMT_INT, align=CENTER)
        _set(ws, f"B{r}", f"=MAX({A_(m1)},ROUND(1-A{r}*{STEP},10))", fmt="0.00%", align=CENTER)
        _set(ws, f"E{r}", f"=MIN({A_(m1)},ROUND(A{r}*{STEP},10))", fmt="0.00%", align=CENTER)
        for wc, ec, sc, tag in (("B", "C", "D", "fr"), ("E", "F", "G", "in")):
            _set(ws, f"{ec}{r}", f"={wc}{r}*{A_(E1)}+(1-{wc}{r})*{A_(E2)}", fmt=FMT_ANN)
            _set(ws, f"{sc}{r}", f"=SQRT({wc}{r}^2*{A_(v1)}+(1-{wc}{r})^2*{A_(v2)}+2*{wc}{r}*(1-{wc}{r})*{A_(cov)})",
                 fmt=FMT_ANN)
            ref[f"{tag}_w_{k}"], ref[f"{tag}_E_{k}"], ref[f"{tag}_sd_{k}"] = f"{wc}{r}", f"{ec}{r}", f"{sc}{r}"

    # ---------------------------------------------------------------- chart
    from openpyxl.chart import Reference, ScatterChart, Series
    from openpyxl.chart.data_source import StrRef
    from openpyxl.chart.marker import Marker
    from openpyxl.chart.series import SeriesLabel

    ch = ScatterChart()
    ch.title = "Investment Opportunity Set of MAR and SO: Efficient Frontier, ORP and MVP"
    ch.style = 13
    ch.x_axis.title = "Annualised Portfolio Standard Deviation (Risk)"
    ch.y_axis.title = "Annualised Expected Portfolio Return"
    ch.x_axis.number_format = ch.y_axis.number_format = "0%"
    ch.x_axis.scaling.min, ch.x_axis.scaling.max, ch.x_axis.majorUnit = 0.14, 0.28, 0.02
    ch.y_axis.scaling.min, ch.y_axis.scaling.max, ch.y_axis.majorUnit = 0.12, 0.28, 0.02
    ch.x_axis.delete = ch.y_axis.delete = False
    ch.roundedCorners = False
    ch.legend.position = "b"
    ch.legend.overlay = False
    ch.height, ch.width = 18, 21
    q = "'" + title + "'"

    def add(r1, r2, color, label, marker="circle", size=5, line=True, ycol=4, xcol=5, dash=None, width=22000):
        s = Series(Reference(ws, min_col=ycol, min_row=r1, max_row=r2),
                   Reference(ws, min_col=xcol, min_row=r1, max_row=r2))
        s.tx = SeriesLabel(strRef=StrRef(label)) if label.startswith("'") else SeriesLabel(v=label)
        if marker:
            s.marker = Marker(symbol=marker, size=size)
            s.marker.graphicalProperties.solidFill = color
            s.marker.graphicalProperties.line.solidFill = color
        else:
            s.marker = Marker(symbol="none")
        if line:
            s.graphicalProperties.line.solidFill = color
            s.graphicalProperties.line.width = width
            if dash:
                s.graphicalProperties.line.dashStyle = dash
        else:
            s.graphicalProperties.line.noFill = True
        s.smooth = False
        ch.series.append(s)

    add(C0, C1, "5F7FA3", "Efficient frontier (MVP to 100% MAR)", marker=None, ycol=3, xcol=4, width=32000)
    add(C0, C1, "9FB3C8", "Inefficient portfolios (100% SO to MVP)", marker=None, ycol=6, xcol=7, dash="dash")
    add(T0, T1, "5F7FA3", "Portfolios at 5% intervals", size=4, line=False)
    add(rO, rO, "D07A12", f"{q}!$G${rO}", marker="star", size=12, line=False)
    add(rM, rM, "13806A", f"{q}!$G${rM}", marker="triangle", size=10, line=False)
    add(T1, T1, "B33A46", "100% MAR", marker="diamond", size=8, line=False)
    add(T0, T0, "6B4FA3", "100% SO", marker="diamond", size=8, line=False)
    ws.add_chart(ch, f"J{TT}")

    for col, w in zip("ABCDEFGH", [9, 62, 17, 14, 14, 14, 34, 22]):
        ws.column_dimensions[col].width = w
    ws.row_dimensions[TT + 2].height = 30
    return ref


def sheet_sources(wb, downloaded_long: str):
    ws = wb.create_sheet("Sources")
    ws["A1"] = "Sources, assumptions and notes"
    ws["A1"].font = F_TITLE
    lines = [
        ("Data sources (Harvard style)", True),
        (f"Yahoo Finance (2026) Marriott International, Inc. (MAR) historical prices, monthly. Available at: "
         f"https://finance.yahoo.com/quote/MAR/history/ (Accessed: {downloaded_long}).", False),
        (f"Yahoo Finance (2026) The Southern Company (SO) historical prices, monthly. Available at: "
         f"https://finance.yahoo.com/quote/SO/history/ (Accessed: {downloaded_long}).", False),
        (f"Yahoo Finance (2026) 13 Week Treasury Bill (^IRX): historical data, daily. Available at: "
         f"{RF_DAILY['url']} (Accessed: {downloaded_long}). Used for the risk-free rate in parts c and f.", False),
        ("U.S. Department of the Treasury, Bureau of the Fiscal Service (2026) Treasury auction results: 13-week bill, "
         "CUSIP 912797WK9, 7 December 2026. Available at: https://www.treasurydirect.gov/instit/annceresult/"
         f"press/preanre/2026/R_20261207_1.pdf (Accessed: {downloaded_long}). Used to check the rate conversion.",
         False),
        ("", False),
        ("Note on the adjusted close", True),
        (("Price precision: the adjusted closes are used to 2 decimal places, exactly as displayed on the Yahoo "
          "Finance Historical Data page, so that anyone copying the page reproduces every figure. Using Yahoo's "
          "unrounded values changes the results only from about the 5th significant figure (e.g. SO monthly mean "
          "1.1726% instead of 1.1724%).") if PRICE_DP == 2 else
         "Price precision: Yahoo's unrounded adjusted closes are used.", False),
        ("Yahoo's 'Adj Close' adjusts past prices for dividends (as if reinvested on the ex-dividend date) and for "
         "splits, so P(t)/P(t-1) - 1 is the total monthly return. The plain 'Close' column is not used. The prices "
         f"were retrieved on {downloaded_long} from Yahoo Finance's chart service, which serves the same Adj Close "
         "series as the Historical Data page; the raw responses are kept with the workbook (data/raw). Neither "
         "company split its shares in the period. Yahoo rescales all adjusted prices after each new dividend, so a "
         "later download shows slightly different price levels but identical returns.", False),
        ("", False),
        ("Assumptions", True),
        ("1. Population formulas (divide by n = 60): AVERAGE, VAR.P, STDEV.P, COVARIANCE.P, CORREL, as taught in "
         "Lesson 8.", False),
        ("2. Period: 61 month-end adjusted closes, Nov 2021 to Nov 2026, giving 60 monthly returns (Dec 2021 to "
         "Nov 2026).", False),
        ("3. Annualisation: mean x 12, standard deviation x √12, variance and covariance x 12; correlation is "
         "unchanged. This assumes monthly returns are independent from month to month.", False),
        ("4. Historical averages are used as estimates of expected returns, standard deviations and correlation.",
         False),
        ("5. Portfolio weights are rebalanced monthly; weights above 100% in MAR mean short-selling SO "
         "(parts b to f).", False),
        (f"6. Risk-free rate (parts c and f): the daily secondary-market rate on the 13-week US Treasury bill at the "
         f"end of the sample period (Yahoo Finance ^IRX close, {RF_DAILY['date']:%-d %B %Y}, the date of the last "
         f"monthly price used), quoted as a discount rate and converted into "
         f"an annual yield on the price paid, 365 x d / (360 − d x 91), rounded to 3 decimal places; the quote is "
         f"kept in one input cell.", False),
        ("", False),
        ("Colour code", True),
        ("Blue text = typed input data; black = formulas; green = links to another sheet; "
         "yellow fill = input cell you may change; light yellow = key result.", False),
    ]
    for i, (text, bold) in enumerate(lines, start=3):
        cell = ws.cell(row=i, column=1, value=text)
        cell.font = F_BOLD if bold else F_BASE
        cell.alignment = WRAP
    ws.column_dimensions["A"].width = 130
    return ws


PCD_MAIN = "Part c-e"
PCD_LINKS = {"E1": f"={PA}!C15", "E2": f"={PA}!D15", "s1": f"={PA}!C16", "s2": f"={PA}!D16",
             "rho": f"={PA}!C20", "cov_a": f"={PA}!C19"}


def _print_setup(wb):
    for ws in wb.worksheets:              # print each sheet landscape, one page wide
        ws.page_setup.orientation = "landscape"
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True


def build_workbook(mar, so, downloaded_long, rf_d: float) -> dict:
    wb = Workbook()
    wb.remove(wb.active)
    sheet_prices(wb, mar, so, downloaded_long)
    sheet_part_a(wb)
    sheet_part_b(wb)
    ref_cd = sheet_part_cd(wb, PCD_MAIN, {**PCD_LINKS, "rf_d": rf_d}, linked=True)
    sheet_sources(wb, downloaded_long)
    _print_setup(wb)
    wb.active = 1
    wb.save(WORKBOOK)
    return ref_cd


PCD_ALONE_SHEET = "Part C, D and E"


def build_part_cd_workbook(py: dict, path: Path, downloaded_long: str, rf_d: float) -> dict:
    """Stand-alone file for parts c to e: the Part A results typed in (blue), everything else formulas."""
    wb = Workbook()
    wb.remove(wb.active)
    typed = {"E1": py["ann_mean1"], "E2": py["ann_mean2"], "s1": py["ann_sd1"], "s2": py["ann_sd2"],
             "rho": py["rho"], "cov_a": py["cov_a"], "rf_d": rf_d}
    ref = sheet_part_cd(wb, PCD_ALONE_SHEET, typed, linked=False)
    sheet_sources(wb, downloaded_long)
    _print_setup(wb)
    wb.active = 0
    wb.save(path)
    return ref


# Cells read back for the Excel-vs-Python comparison: key -> (sheet, cell)
CHECK_CELLS = {
    "n_prices1": ("Part a", "C7"), "n_prices2": ("Part a", "D7"), "n_returns": ("Part a", "C10"),
    "first_p1": ("Part a", "C8"), "first_p2": ("Part a", "D8"), "last_p1": ("Part a", "C9"),
    "last_p2": ("Part a", "D9"), "r1_first": ("Part a", "C11"), "r2_first": ("Part a", "D11"),
    "sum_r1": ("Part a", "C25"), "sum_r2": ("Part a", "D25"),
    "mean1": ("Part a", "C12"), "mean2": ("Part a", "D12"),
    "sumsq1": ("Part a", "C27"), "sumsq2": ("Part a", "D27"),
    "var1": ("Part a", "C13"), "var2": ("Part a", "D13"), "sd1": ("Part a", "C14"), "sd2": ("Part a", "D14"),
    "ann_mean1": ("Part a", "C15"), "ann_mean2": ("Part a", "D15"),
    "ann_sd1": ("Part a", "C16"), "ann_sd2": ("Part a", "D16"),
    "ann_var1": ("Part a", "C17"), "ann_var2": ("Part a", "D17"),
    "sumprod": ("Part a", "C30"), "cov_m": ("Part a", "C18"), "cov_a": ("Part a", "C19"),
    "rho": ("Part a", "C20"), "both_fell": ("Part a", "E36"),
    "hand_mean1": ("Part a", "C26"), "hand_var1": ("Part a", "C28"), "hand_sd1": ("Part a", "C29"),
    "hand_cov": ("Part a", "C31"), "hand_rho_annual": ("Part a", "C32"), "hand_rho_monthly": ("Part a", "C33"),
}
HAND_TO_PY = {"hand_mean1": "mean1", "hand_var1": "var1", "hand_sd1": "sd1", "hand_cov": "cov_m",
              "hand_rho_annual": "rho", "hand_rho_monthly": "rho"}


# ================================================================ 4. recalc + compare
def recalc(recalc_script: Path, path: Path | None = None) -> dict:
    res = subprocess.run([sys.executable, str(recalc_script), str(path or WORKBOOK), "90"],
                         capture_output=True, text=True)
    try:
        return json.loads(res.stdout)
    except json.JSONDecodeError:
        raise SystemExit(f"recalc failed:\n{res.stdout}\n{res.stderr}")


def compare_excel_python(py: dict) -> tuple[list, float, dict]:
    wb = load_workbook(WORKBOOK, data_only=True)
    rows, worst = [], 0.0
    for key, (sheet, ref) in CHECK_CELLS.items():
        xl = wb[sheet][ref].value
        ref_key = HAND_TO_PY.get(key, key)
        diff = abs(float(xl) - float(py[ref_key]))
        worst = max(worst, diff)
        rows.append((key, sheet, ref, xl, py[ref_key], diff))
    flags = {"data_check": wb["Part a"]["C21"].value, "hand_all_match": wb["Part a"]["C34"].value,
             "dev_sum_mar": wb["Prices and Returns"][f"G{SUM_ROW}"].value,
             "dev_sum_so": wb["Prices and Returns"][f"H{SUM_ROW}"].value}
    return rows, worst, flags


def compare_part_b(pb: dict) -> tuple[float, int, dict]:
    ws = load_workbook(WORKBOOK, data_only=True)["Part b IOS"]
    worst, n = 0.0, 0
    for k, g in enumerate(pb["grid"]):
        r = PB_FIRST + k
        for col, key in (("B", "w1"), ("C", "w2"), ("D", "E"), ("E", "a"), ("F", "b"), ("G", "c"),
                         ("H", "var"), ("I", "sd")):
            worst = max(worst, abs(float(ws[f"{col}{r}"].value) - g[key]))
            n += 1
    for ref, val in ((f"C{PB_LAST + 2}", pb["min_sd"]), (f"E{PB_LAST + 2}", pb["min_w1"]),
                     (f"G{PB_LAST + 2}", pb["min_E"])):
        worst = max(worst, abs(float(ws[ref].value) - val))
        n += 1
    flags = {"cov_check": ws["I8"].value, "min_note_row": next(
        (PB_FIRST + k for k in range(N_GRID) if "lowest" in str(ws[f"J{PB_FIRST + k}"].value)), None),
        "worked_example": [ws[f"A{PB_LAST + 4 + i}"].value for i in range(1, 4)]}
    return worst, n, flags


def compare_part_cd(cd: dict, path: Path, sheet: str, ref: dict) -> tuple[float, int, dict]:
    """Every numeric cell of the parts c-d sheet against compute_part_cd; text cells are returned as flags."""
    ws = load_workbook(path, data_only=True)[sheet]
    worst, n, flags = 0.0, 0, {}
    for key, cell in ref.items():
        xl = ws[cell].value
        if key.startswith("flag_"):
            flags[key] = xl
            continue
        if key.startswith("tab_"):
            if key == "tab_mvp_sharpe":
                pv = cd["mvp_sharpe"]
            else:
                _, what, i = key.split("_")
                pv = cd["grid"][int(i)][{"E": "E", "sd": "sd", "sh": "sharpe"}[what]]
        else:
            pv = cd[key]
        worst = max(worst, abs(float(xl) - float(pv)))
        n += 1
    return worst, n, flags


BRIEF_TOLERANCE = 1e-4   # brief section 7: "tolerance ±0.0001 on decimals"


def compare_expected(py: dict, expected: dict = EXPECTED_A) -> list:
    out = []
    for key, (ref, dp) in expected.items():
        diff = py[key] - ref
        out.append((key, py[key], ref, diff, "OK" if abs(diff) <= BRIEF_TOLERANCE else "DIFFERENT"))
    return out


# ================================================================ 5. report text
def pct(x, dp=4):
    return f"{x * 100:.{dp}f}%"


def pp(x):
    """price as used in the calculation"""
    return f"{x:.{PRICE_DP if PRICE_DP is not None else 6}f}"


def working_lines_part_a(py: dict, mar: pd.DataFrame, so: pd.DataFrame, downloaded_long: str) -> str:
    n = py["n_returns"]
    k = MONTHS_PER_YEAR
    s12 = math.sqrt(k)
    L = []
    L.append("PART A - WORKING")
    L.append("=" * 70)
    L.append(f"Data: {py['n_prices1']} monthly adjusted closing prices per stock, November 2021 to November 2026 "
             f"(Yahoo Finance, Frequency = Monthly, Adj Close{PRICE_NOTE}; accessed {downloaded_long}), giving {n} monthly "
             f"returns from December 2021 to November 2026.")
    L.append("")
    L.append("Step 1 - Monthly adjusted closing prices")
    L.append(f"MAR: Nov 2021 = ${pp(py['first_p1'])}; Dec 2021 = ${pp(py['p1_dec21'])}; Nov 2026 = ${pp(py['last_p1'])}.")
    L.append(f"SO:  Nov 2021 = ${pp(py['first_p2'])}; Dec 2021 = ${pp(py['p2_dec21'])}; Nov 2026 = ${pp(py['last_p2'])}.")
    L.append("(Full table of 61 prices per stock in the Appendix.)")
    L.append("")
    L.append("Step 2 - Monthly returns: r(t) = P(t) / P(t-1) - 1")
    L.append(f"Worked example, December 2021:")
    L.append(f"MAR: r = {pp(py['p1_dec21'])} / {pp(py['first_p1'])} - 1 = {pct(py['r1_first'])}")
    L.append(f"SO:  r = {pp(py['p2_dec21'])} / {pp(py['first_p2'])} - 1 = {pct(py['r2_first'])}")
    L.append(f"The same calculation gives {n} monthly returns for each stock.")
    L.append("")
    L.append(f"Step 3 - Average monthly return = Σr / {n}")
    L.append(f"MAR: {py['sum_r1']:.6f} / {n} = {pct(py['mean1'])}")
    L.append(f"SO:  {py['sum_r2']:.6f} / {n} = {pct(py['mean2'])}")
    L.append("")
    L.append(f"Step 4 - Monthly variance σ² = Σ(r - r̄)² / {n}   (population formula, Excel VAR.P)")
    L.append(f"MAR: {py['sumsq1']:.8f} / {n} = {py['var1']:.8f}")
    L.append(f"SO:  {py['sumsq2']:.8f} / {n} = {py['var2']:.8f}")
    L.append("")
    L.append("Step 5 - Monthly standard deviation σ = √σ²   (Excel STDEV.P)")
    L.append(f"MAR: √{py['var1']:.8f} = {pct(py['sd1'])}")
    L.append(f"SO:  √{py['var2']:.8f} = {pct(py['sd2'])}")
    L.append("")
    L.append("Step 6 - Annualised mean return = monthly mean x 12")
    L.append(f"MAR: {pct(py['mean1'])} x 12 = {pct(py['ann_mean1'], 2)}")
    L.append(f"SO:  {pct(py['mean2'])} x 12 = {pct(py['ann_mean2'], 2)}")
    L.append("")
    L.append(f"Step 7 - Annualised standard deviation = monthly SD x √12 (√12 = {s12:.4f})")
    L.append(f"MAR: {pct(py['sd1'])} x {s12:.4f} = {pct(py['ann_sd1'], 2)}")
    L.append(f"SO:  {pct(py['sd2'])} x {s12:.4f} = {pct(py['ann_sd2'], 2)}")
    L.append(f"(Annualised variances, used later: MAR {py['ann_var1']:.6f}; SO {py['ann_var2']:.6f}.)")
    L.append("")
    L.append(f"Step 8 - Covariance = Σ[(r1 - r̄1)(r2 - r̄2)] / {n}   (Excel COVARIANCE.P)")
    L.append(f"Monthly: {py['sumprod']:.8f} / {n} = {py['cov_m']:.8f}")
    L.append(f"Annualised: {py['cov_m']:.10f} x 12 = {py['cov_a']:.8f}")
    L.append("")
    L.append("Step 9 - Correlation ρ12 = Cov(r1, r2) / (σ1 x σ2)   (Excel CORREL)")
    L.append(f"ρ12 = {py['cov_a']:.8f} / ({py['ann_sd1']:.6f} x {py['ann_sd2']:.6f}) = {py['rho']:.4f}")
    L.append(f"(Using monthly figures gives the same value: {py['cov_m']:.8f} / ({py['sd1']:.6f} x {py['sd2']:.6f}) "
             f"= {py['cov_m'] / (py['sd1'] * py['sd2']):.4f}; correlation does not change when annualised.)")
    L.append("")
    L.append("Summary table for the report")
    L.append(f"{'':34s}{'MAR (Stock 1)':>16s}{'SO (Stock 2)':>16s}")
    for label, a, b in [
        ("Average monthly return", pct(py["mean1"]), pct(py["mean2"])),
        ("Monthly variance", f"{py['var1']:.8f}", f"{py['var2']:.8f}"),
        ("Monthly standard deviation", pct(py["sd1"]), pct(py["sd2"])),
        ("Annualised mean return", pct(py["ann_mean1"], 2), pct(py["ann_mean2"], 2)),
        ("Annualised standard deviation", pct(py["ann_sd1"], 2), pct(py["ann_sd2"], 2)),
    ]:
        L.append(f"{label:34s}{a:>16s}{b:>16s}")
    L.append(f"{'Covariance (monthly / annual)':34s}{py['cov_m']:>16.8f}{py['cov_a']:>16.8f}")
    L.append(f"{'Correlation ρ12':34s}{py['rho']:>16.4f}")
    L.append("")
    L.append(f"Extra fact for part g: both stocks fell in the same month {py['both_fell']} times out of {n}.")
    return "\n".join(L) + "\n"


def figure_part_b(py: dict, pb: dict, path: Path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.ticker import PercentFormatter

    INK, INK2, GRID_C = "#191919", "#666666", "#e6e6e6"
    BLUE, ORANGE, AQUA = "#257de0", "#f47230", "#00b894"
    g = pb["grid"]
    x = np.array([p["sd"] for p in g])
    y = np.array([p["E"] for p in g])
    k100 = 20

    # smooth curve between the 5% grid points, for drawing only (same formula, finer weights)
    def curve(w_lo, w_hi):
        w = np.linspace(w_lo, w_hi, 200)
        s1, s2, rho = py["ann_sd1"], py["ann_sd2"], py["rho"]
        sd = np.sqrt(w ** 2 * s1 ** 2 + (1 - w) ** 2 * s2 ** 2 + 2 * w * (1 - w) * rho * s1 * s2)
        return sd, w * py["ann_mean1"] + (1 - w) * py["ann_mean2"]

    plt.rcParams.update({"font.size": 9, "axes.edgecolor": INK2, "axes.labelcolor": INK, "xtick.color": INK2,
                         "ytick.color": INK2, "text.color": INK})
    fig, ax = plt.subplots(figsize=(7.2, 4.8), dpi=300)
    ax.grid(True, color=GRID_C, linewidth=0.6)
    ax.set_axisbelow(True)
    sx, sy = curve(0, 1)
    ax.plot(sx, sy, color=BLUE, lw=2, label="Long-only portfolios (0% to 100% MAR)")
    sx, sy = curve(1, 1.5)
    ax.plot(sx, sy, color=BLUE, lw=2, ls=(0, (5, 3)), label="Short-selling SO (above 100% MAR)")
    ax.scatter(x, y, s=10, color=BLUE, zorder=3, edgecolors="white", linewidths=0.5,
               label="Grid portfolios, 5% steps in w1")
    ax.scatter([x[0]], [y[0]], s=70, marker="D", color=AQUA, zorder=4, edgecolors="white", linewidths=1.2)
    ax.scatter([x[k100]], [y[k100]], s=70, marker="D", color=ORANGE, zorder=4, edgecolors="white", linewidths=1.2)

    def note(k, text, dx, dy, ha="left"):
        ax.annotate(text, (x[k], y[k]), xytext=(dx, dy), textcoords="offset points", ha=ha, va="center",
                    fontsize=8, color=INK, arrowprops=dict(arrowstyle="-", color=INK2, lw=0.6))
    note(0, f"100% SO\nσ {x[0]:.2%}, E {y[0]:.2%}", 14, -14)
    note(k100, f"100% MAR\nσ {x[k100]:.2%}, E {y[k100]:.2%}", 16, -10)
    note(10, f"50% MAR / 50% SO\nσ {x[10]:.2%}, E {y[10]:.2%}", 22, 4)
    note(pb["k_min"], f"Lowest σ in grid: {pb['min_w1']:.0%} MAR\nσ {pb['min_sd']:.2%}, E {pb['min_E']:.2%}", 26, -16)
    note(30, f"150% MAR / -50% SO\nσ {x[30]:.2%}, E {y[30]:.2%}", -12, 6, ha="right")

    ax.set_title("Investment Opportunity Set: MAR and SO", fontsize=11, fontweight="bold", loc="left", color=INK)
    ax.set_xlabel("Standard Deviation (annualised)")
    ax.set_ylabel("Expected Return (annualised)")
    ax.xaxis.set_major_formatter(PercentFormatter(1.0, decimals=0))
    ax.yaxis.set_major_formatter(PercentFormatter(1.0, decimals=0))
    ax.set_xlim(0.10, 0.42)
    ax.set_ylim(0.10, 0.34)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    ax.legend(loc="upper left", frameon=False, fontsize=8)
    fig.text(0.01, 0.01, f"Source: Yahoo Finance monthly adjusted closes (2 dp), Nov 2021 to Nov 2026 (60 returns); "
                         "w1 = weight in MAR, w2 = 1 - w1.", fontsize=7, color=INK2)
    fig.tight_layout(rect=(0, 0.03, 1, 1))
    fig.savefig(path, dpi=300)
    plt.close(fig)


def working_lines_part_b(py: dict, pb: dict) -> str:
    E1, E2, s1, s2, rho = py["ann_mean1"], py["ann_mean2"], py["ann_sd1"], py["ann_sd2"], py["rho"]
    g50 = pb["grid"][10]
    g150 = pb["grid"][30]
    L = ["", "PART B - WORKING", "=" * 70]
    L.append("Purpose: the investment opportunity set (IOS) shows every combination of expected return and risk "
             "that can be obtained by dividing the fund between MAR (weight w1) and SO (weight w2 = 1 - w1). "
             "w1 runs from 0% to 150% in 5% steps; w1 above 100% means short-selling SO and putting the "
             "proceeds into MAR.")
    L.append("")
    L.append("Inputs (annualised, from part a):")
    L.append(f"E(r1) = {pct(E1, 2)}, σ1 = {pct(s1, 2)} (MAR);  E(r2) = {pct(E2, 2)}, σ2 = {pct(s2, 2)} (SO);  "
             f"ρ12 = {rho:.4f}")
    L.append("")
    L.append("Formulas:")
    L.append("E(rp) = w1 x E(r1) + w2 x E(r2)")
    L.append("σp = [w1² σ1² + w2² σ2² + 2 w1 w2 ρ12 σ1 σ2]^0.5")
    L.append("")
    L.append(f"The covariance term uses ρ12 σ1 σ2 = Cov12 = {py['cov_a']:.10f} (the annual covariance from part a). "
             f"Variances: σ1² = {py['ann_var1']:.10f}, σ2² = {py['ann_var2']:.10f}.")
    L.append("")

    def example(title, g):
        """Write one worked example; every printed figure must re-add from the printed inputs."""
        w1, w2 = g["w1"], g["w2"]
        f8 = lambda v: f"{v:.8f}"
        f10 = lambda v: f"{v:.10f}"          # inputs to 10 dp so the 8-dp results re-add exactly
        v1, v2, cov = (float(f10(py["ann_var1"])), float(f10(py["ann_var2"])), float(f10(py["cov_a"])))
        a, b, c, var = f8(g["a"]), f8(g["b"]), f8(g["c"]), f8(g["var"])
        e1, e2 = round(E1 * 100, 4), round(E2 * 100, 4)
        checks = [(f8(w1 * w1 * v1), a), (f8(w2 * w2 * v2), b), (f8(2 * w1 * w2 * cov), c),
                  (f8(float(a) + float(b) + float(c)), var), (pct(math.sqrt(float(var)), 2), pct(g["sd"], 2)),
                  (f"{w1 * e1 + w2 * e2:.2f}%", pct(g["E"], 2))]
        for shown, expect in checks:
            assert shown == expect, f"worked example {title}: hand check gives {shown}, printed {expect}"
        sw2 = f"({w2:.2f})" if w2 < 0 else f"{w2:.2f}"
        L.append(title)
        L.append(f"E(rp) = {w1:.2f} x {e1:.4f}% + {sw2} x {e2:.4f}% = {pct(g['E'], 2)}")
        L.append(f"σp² = {w1:.2f}² x {f10(v1)} + {sw2}² x {f10(v2)} + 2 x {w1:.2f} x {sw2} x {f10(cov)}")
        cs = f"({c})" if g["c"] < 0 else c
        L.append(f"    = {a} + {b} + {cs} = {var}")
        L.append(f"σp = √{var} = {pct(g['sd'], 2)}")
        L.append("")

    example("Worked example 1: w1 = 50% MAR, w2 = 50% SO", g50)
    example("Worked example 2 (short-selling): w1 = 150% MAR, w2 = 1 - 1.50 = -50% SO", g150)
    L.append("Table: investment opportunity set")
    L.append(f"{'w1 (MAR)':>9s}{'w2 (SO)':>9s}{'E(rp)':>9s}{'σp':>9s}")
    for p in pb["grid"]:
        flag = ""
        if p["n"] == 1:
            flag = "  100% SO"
        elif round(p["w1"], 2) == 1:
            flag = "  100% MAR"
        if p["n"] - 1 == pb["k_min"]:
            flag += "  lowest σ in grid"
        L.append(f"{p['w1']:>9.0%}{p['w2']:>9.0%}{pct(p['E'], 2):>9s}{pct(p['sd'], 2):>9s}{flag}")
    L.append("")
    L.append("Comment on the set:")
    L.append(f"- Expected return rises in a straight line with w1, from {pct(E2, 2)} (100% SO) to {pct(E1, 2)} (100% MAR) "
             f"and {pct(g150['E'], 2)} at 150% MAR.")
    L.append(f"- Risk does not: because ρ12 = {rho:.4f} is well below +1, the curve bends to the left. The lowest σ in "
             f"the grid is {pct(pb['min_sd'], 2)} at {pb['min_w1']:.0%} MAR, below the {pct(s2, 2)} of SO on its own, "
             f"while earning {pct(pb['min_E'], 2)} rather than {pct(E2, 2)}.")
    L.append(f"- 50/50 portfolio: σ = {pct(g50['sd'], 2)}, against {pct(pb['sd_50_rho1'], 2)} if the stocks were "
             f"perfectly correlated (0.5 x {pct(s1, 2)} + 0.5 x {pct(s2, 2)}); the "
             f"{(pb['sd_50_rho1'] - g50['sd']) * 100:.2f} percentage-point difference is the diversification benefit "
             f"(used again in part g).")
    L.append(f"- Above 100% MAR (short-selling SO) risk grows faster than return: at 150% MAR, E = {pct(g150['E'], 2)} "
             f"but σ = {pct(g150['sd'], 2)}.")
    L.append("- Portfolios below the lowest-risk point (more SO than about 30%) are inefficient: another mix offers a "
             "higher return for the same risk. The exact minimum-variance and optimal risky portfolios are found "
             "by formula in parts c to e.")
    return "\n".join(L) + "\n"


def figure_part_cd(py: dict, cd: dict, path: Path):
    """IOS (0% to 100% MAR, as in the group's Part B figure) with the ORP, MVP and efficient frontier labelled."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.ticker import MultipleLocator, PercentFormatter

    # colours follow the group's Part B figure
    LINE, MAR_C, SO_C, ORP_C, MVP_C = "#5f7fa3", "#b33a46", "#6b4fa3", "#d07a12", "#13806a"
    INK, INK2 = "#1a1a1a", "#555555"
    s1, s2, rho = py["ann_sd1"], py["ann_sd2"], py["rho"]
    E1, E2 = py["ann_mean1"], py["ann_mean2"]
    w = np.linspace(0, 1, 401)
    sx = np.sqrt(w ** 2 * s1 ** 2 + (1 - w) ** 2 * s2 ** 2 + 2 * w * (1 - w) * rho * s1 * s2)
    sy = w * E1 + (1 - w) * E2
    g = cd["grid"]

    plt.rcParams.update({"font.size": 9, "axes.edgecolor": INK, "axes.labelcolor": INK, "xtick.color": INK,
                         "ytick.color": INK, "text.color": INK})
    fig, ax = plt.subplots(figsize=(7.1, 4.8), dpi=300)
    ax.grid(True, color="#ebebeb", linewidth=0.6)
    ax.set_axisbelow(True)
    eff = w >= cd["mvp_w1"]
    ax.plot(sx[eff], sy[eff], color=LINE, lw=2.4, zorder=2, label="Efficient frontier (MVP to 100% MAR)")
    ax.plot(sx[~eff], sy[~eff], color=LINE, lw=1.4, ls=(0, (4, 2.5)), alpha=0.85, zorder=2,
            label="Inefficient portfolios (below the MVP)")
    ax.plot([p["sd"] for p in g], [p["E"] for p in g], "o", color=LINE, ms=3.2, zorder=3,
            label="Portfolios at 5% intervals")

    def point(x, y, color, marker, size, label=None):
        ax.scatter([x], [y], s=size, marker=marker, color=color, zorder=5, edgecolors="white", linewidths=0.8,
                   label=label)

    def note(x, y, text, color, dx, dy, ha="left", weight="normal", at=None):
        """label offset by (dx, dy) points, or placed at data position `at`"""
        pos, coords = (at, "data") if at else ((dx, dy), "offset points")
        ax.annotate(text, (x, y), xytext=pos, textcoords=coords, ha=ha, va="center", fontsize=8,
                    color=color, fontweight=weight, arrowprops=dict(arrowstyle="-", color=color, lw=0.7,
                                                                    shrinkB=6))

    point(s1, E1, MAR_C, "o", 45)
    point(s2, E2, SO_C, "o", 45)
    note(s1, E1, f"100% MAR\n({s1:.2%}, {E1:.2%})", MAR_C, -14, 14, ha="right")
    note(s2, E2, f"100% SO\n({s2:.2%}, {E2:.2%})", SO_C, 16, -6)
    point(cd["orp_sd"], cd["orp_E"], ORP_C, "*", 230, "Optimal risky portfolio (ORP)")
    note(cd["orp_sd"], cd["orp_E"],
         f"Optimal risky portfolio (ORP)\n{cd['orp_w1']:.2%} MAR / {cd['orp_w2']:.2%} SO\n"
         f"({cd['orp_sd']:.2%}, {cd['orp_E']:.2%})", ORP_C, 0, 0, weight="bold", at=(0.152, 0.236))
    # curve labels and the example of an inefficient portfolio: same σ as 100% SO, higher E on the frontier
    k = int(np.argmin(np.abs(w - 0.80)))
    ax.text(sx[k] - 0.002, sy[k] + 0.006, "Efficient frontier", color=LINE, fontsize=8.5, fontweight="bold",
            rotation=17, rotation_mode="anchor", ha="center", va="bottom")
    k = int(np.argmin(np.abs(w - 0.15)))
    ax.text(sx[k] - 0.004, sy[k] - 0.003, "Inefficient portfolios\n(below the MVP)", color=LINE, fontsize=7.5,
            ha="right", va="top")
    ax.plot([s2, s2], [E2 + 0.003, cd["same_E"] - 0.003], ls=":", color=INK2, lw=0.9, zorder=1)
    ax.annotate("", (s2, cd["same_E"] - 0.002), xytext=(s2, cd["same_E"] - 0.012),
                arrowprops=dict(arrowstyle="-|>", color=INK2, lw=0.9, mutation_scale=8))
    ax.text(s2 + 0.0015, 0.199,
            f"Same risk as 100% SO, higher return:\n{cd['same_w1']:.2%} MAR ({cd['same_sd']:.2%}, {cd['same_E']:.2%})",
            fontsize=7, color=INK2, ha="left", va="center")
    ax.scatter([cd["same_sd"]], [cd["same_E"]], s=22, color="white", edgecolors=INK2, linewidths=0.9, zorder=4)
    point(cd["mvp_sd"], cd["mvp_E"], MVP_C, "^", 90, "Minimum-variance portfolio (MVP)")
    note(cd["mvp_sd"], cd["mvp_E"],
         f"Minimum-variance portfolio (MVP)\n{cd['mvp_w1']:.2%} MAR / {cd['mvp_w2']:.2%} SO\n"
         f"({cd['mvp_sd']:.2%}, {cd['mvp_E']:.2%})",
         MVP_C, 0, 0, weight="bold", at=(0.1925, 0.1745))

    ax.set_title("Investment Opportunity Set of MAR and SO: Efficient Frontier, ORP and MVP", fontsize=11,
                 fontweight="bold")
    ax.set_xlabel("Annualised Portfolio Standard Deviation (Risk)")
    ax.set_ylabel("Annualised Expected Portfolio Return")
    ax.xaxis.set_major_formatter(PercentFormatter(1.0, decimals=0))
    ax.yaxis.set_major_formatter(PercentFormatter(1.0, decimals=0))
    ax.xaxis.set_major_locator(MultipleLocator(0.02))
    ax.yaxis.set_major_locator(MultipleLocator(0.02))
    ax.set_xlim(0.147, 0.276)
    ax.set_ylim(0.13, 0.28)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    fig.text(0.01, 0.01, "Solid line: efficient frontier; dashed line: inefficient portfolios; dots: portfolios at 5% "
                         "intervals of w1. Points are labelled (standard deviation, expected return).\n"
                         "Long-only opportunity set (no short selling): w1 = weight in MAR, from 0% to 100%; "
                         "w2 = 1 − w1.\n"
                         f"rf = {cd['rf']:.3%} (13-week US "
                         f"T-bill, daily rate {RF_DAILY['date']:%-d %b %Y}, Yahoo Finance ^IRX, converted to a yield)."
                         "\nData: Yahoo Finance monthly Adj Close (2 dp), Nov 2021 to Nov 2026, 60 monthly returns.",
             fontsize=6.5, color=INK2)
    fig.tight_layout(rect=(0, 0.098, 1, 1))
    fig.savefig(path, dpi=300)
    plt.close(fig)


def working_lines_part_cd(py: dict, cd: dict, downloaded_long: str) -> str:
    """Parts c and d written out. Every printed result is re-computed from the printed inputs (decimal
    arithmetic) and must round to the same digits, so a reader can check each line by hand."""
    from decimal import ROUND_HALF_EVEN, Decimal as Dm

    def f(x, dp):
        return f"{x:.{dp}f}"

    def same(expr, dp, shown, what):
        got = str(Dm(expr).quantize(Dm(1).scaleb(-dp), rounding=ROUND_HALF_EVEN))
        assert got == shown, f"part c/d working '{what}': hand check gives {got}, printed {shown}"
        return shown

    E1, E2, s1, s2, rho = py["ann_mean1"], py["ann_mean2"], py["ann_sd1"], py["ann_sd2"], py["rho"]
    rf = cd["rf"]
    rfp = f(rf * 100, 3)                                           # rf in % to 3 dp
    e1p, e2p = f(E1 * 100, 8), f(E2 * 100, 8)                      # % with 8 dp, as in the Part A table
    v1, v2, cov = f(cd["v1"], 10), f(cd["v2"], 10), f(cd["cov"], 10)
    rho_s, s1_s, s2_s = f(rho, 12), f(s1, 10), f(s2, 10)
    same(Dm(rho_s) * Dm(s1_s) * Dm(s2_s), 10, cov, "cov = rho s1 s2")
    same(Dm(s1_s) ** 2, 10, v1, "s1^2")
    same(Dm(s2_s) ** 2, 10, v2, "s2^2")
    x1p = same(Dm(e1p) - Dm(rfp), 8, f(cd["x1"] * 100, 8), "x1")
    x2p = same(Dm(e2p) - Dm(rfp), 8, f(cd["x2"] * 100, 8), "x2")
    x1, x2 = f(cd["x1"], 10), f(cd["x2"], 10)
    t1 = same(Dm(x1) * Dm(v2), 8, f(cd["t1"], 8), "t1")
    t2 = same(Dm(x2) * Dm(cov), 8, f(cd["t2"], 8), "t2")
    num = same(Dm(t1) - Dm(t2), 8, f(cd["orp_num"], 8), "num")
    t3 = same(Dm(x2) * Dm(v1), 8, f(cd["t3"], 8), "t3")
    xs = str(Dm(x1) + Dm(x2))         # exact sum of the two printed figures (what a reader adds by hand)
    t4 = same(Dm(xs) * Dm(cov), 8, f(cd["t4"], 8), "t4")
    den = same(Dm(t1) + Dm(t3) - Dm(t4), 8, f(cd["orp_den"], 8), "den")
    w1 = same(Dm(num) / Dm(den), 4, f(cd["orp_w1"], 4), "w1")       # 4 dp = the 2-dp percentage reported
    w2 = same(1 - Dm(w1), 4, f(cd["orp_w2"], 4), "w2")
    W1, W2 = f(cd["orp_w1"], 8), f(cd["orp_w2"], 8)
    p1 = same(Dm(W1) * Dm(e1p), 6, f(cd["orp_w1"] * E1 * 100, 6), "w1 E1")   # 6 dp so the sum re-adds
    p2 = same(Dm(W2) * Dm(e2p), 6, f(cd["orp_w2"] * E2 * 100, 6), "w2 E2")
    Ep = same(Dm(p1) + Dm(p2), 4, f(cd["orp_E"] * 100, 4), "E(ORP)")
    a = same(Dm(W1) ** 2 * Dm(v1), 8, f(cd["orp_a"], 8), "a")
    bb = same(Dm(W2) ** 2 * Dm(v2), 8, f(cd["orp_b"], 8), "b")
    c = same(2 * Dm(W1) * Dm(W2) * Dm(cov), 8, f(cd["orp_c"], 8), "c")
    var = same(Dm(a) + Dm(bb) + Dm(c), 8, f(cd["orp_var"], 8), "var")
    sdp = same(Dm(var).sqrt() * 100, 4, f(cd["orp_sd"] * 100, 4), "sd")
    exc = same(Dm(Ep) - Dm(rfp), 4, f((cd["orp_E"] - rf) * 100, 4), "E - rf")
    sh = same(Dm(exc) / Dm(sdp), 4, f(cd["orp_sharpe"], 4), "Sharpe")
    sd1p, sd2p = f(s1 * 100, 4), f(s2 * 100, 4)
    x1s, x2s = f(cd["x1"] * 100, 4), f(cd["x2"] * 100, 4)
    sh1 = same(Dm(x1s) / Dm(sd1p), 4, f(cd["sharpe1"], 4), "Sharpe MAR")
    sh2 = same(Dm(x2s) / Dm(sd2p), 4, f(cd["sharpe2"], 4), "Sharpe SO")
    days = cd["days"]
    dq, dd = f(cd["rf_d"] * 100, 3), f(cd["rf_d"], 5)             # quote in % and as a decimal
    Pq = same(100 * (1 - Dm(dd) * days / 360), 6, f(cd["rf_price"], 6), "price from quote")
    rf4 = same((100 - Dm(Pq)) / Dm(Pq) * 365 / days * 100, 4, f(cd["rf_exact"] * 100, 4), "yield from price")
    same(Dm(rf4), 3, rfp, "rf rounded to 3 dp")
    hp = f(RF_AUCTION["high_rate"], 5)
    chk = same(365 * Dm(hp) / (360 - Dm(hp) * days) * 100, 3, f(RF_AUCTION["investment_rate"] * 100, 3),
               "auction conversion check")
    mn = same(Dm(v2) - Dm(cov), 8, f(cd["mvp_num"], 8), "mvp num")
    md = same(Dm(v1) + Dm(v2) - 2 * Dm(cov), 8, f(cd["mvp_den"], 8), "mvp den")
    m1 = same(Dm(mn) / Dm(md), 4, f(cd["mvp_w1"], 4), "mvp w1")
    m2 = same(1 - Dm(m1), 4, f(cd["mvp_w2"], 4), "mvp w2")
    pc = lambda x: f"{x:.2%}"
    # part e: E and σ of the MVP with the 8-dp weights, as for the ORP
    M1, M2 = f(cd["mvp_w1"], 8), f(cd["mvp_w2"], 8)
    q1 = same(Dm(M1) * Dm(e1p), 6, f(cd["mvp_w1"] * E1 * 100, 6), "mvp w1 E1")
    q2 = same(Dm(M2) * Dm(e2p), 6, f(cd["mvp_w2"] * E2 * 100, 6), "mvp w2 E2")
    mEp = same(Dm(q1) + Dm(q2), 4, f(cd["mvp_E"] * 100, 4), "E(MVP)")
    ma = same(Dm(M1) ** 2 * Dm(v1), 8, f(cd["mvp_a"], 8), "mvp a")
    mb = same(Dm(M2) ** 2 * Dm(v2), 8, f(cd["mvp_b"], 8), "mvp b")
    mc = same(2 * Dm(M1) * Dm(M2) * Dm(cov), 8, f(cd["mvp_c"], 8), "mvp c")
    mvar = same(Dm(ma) + Dm(mb) + Dm(mc), 8, f(cd["mvp_var"], 8), "mvp var")
    msdp = same(Dm(mvar).sqrt() * 100, 4, f(cd["mvp_sd"] * 100, 4), "mvp sd")
    # the frontier portfolio with the same σ as 100% SO (w1 = 2 x the MVP weight), written with 4-dp weights
    sw = same(2 * Dm(m1), 4, f(cd["same_w1"], 4), "2 x mvp w1")
    sw2 = str(1 - Dm(sw))
    e1s, e2s = f(E1 * 100, 2), f(E2 * 100, 2)
    sEs = same(Dm(sw) * Dm(e1s) + Dm(sw2) * Dm(e2s), 2, f(cd["same_E"] * 100, 2), "E at 2 x mvp w1")
    assert abs(cd["same_sd"] - s2) < 1e-12, "the 2 x MVP portfolio must have the same σ as SO"
    SW8, SW28 = f(cd["same_w1"], 8), f(1 - cd["same_w1"], 8)
    same_sd_chk = same((Dm(SW8) ** 2 * Dm(v1) + Dm(SW28) ** 2 * Dm(v2) + 2 * Dm(SW8) * Dm(SW28) * Dm(cov)).sqrt()
                       * 100, 4, f(s2 * 100, 4), "σ at 2 x mvp w1")

    ORP_F = ("w1 = {[E(r1) − rf] x σ2² − [E(r2) − rf] x ρ12σ1σ2} / {[E(r1) − rf] x σ2² + [E(r2) − rf] x σ1² − "
             "[E(r1) − rf + E(r2) − rf]ρ12σ1σ2},   w2 = 1 − w1")
    MVP_F = "w1 = (σ2² − ρ12σ1σ2) / (σ1² + σ2² − 2ρ12σ1σ2),   w2 = 1 − w1"
    cite = "Yahoo Finance, 2026"

    # ---------------------------------------------------------------- report text (counts towards the word limit)
    L = ["", "PART C - WORKING (report text)", "=" * 70]
    L.append("Risk-free rate")
    L.append(f"Both stocks are listed in the United States, so the risk-free rate is proxied by the daily "
             f"secondary-market rate on the 13-week (91-day) US Treasury bill, a short-term government security with "
             f"negligible default risk. The latest yield available at the end of the part a estimation period is used, "
             f"so that the risk-free rate is aligned with the end of the five years of historical returns: on "
             f"{RF_DAILY['date']:%-d %B %Y}, the date of the last monthly price, the 13-week bill was quoted at "
             f"{dq}% ({cite}). This quote is a discount rate (a percentage of "
             f"face value on a 360-day year), so it is converted into an annual yield on the price paid, on a "
             f"365-day basis, to make it comparable with the annualised returns in part a:")
    L.append(f"P = 100 x (1 − d x t / 360) = 100 x (1 − {dd} x {days} / 360) = {Pq} per $100")
    L.append(f"rf = (100 − P) / P x 365 / t = (100 − {Pq}) / {Pq} x 365 / {days} = {rf4}% ≈ {rfp}%")
    L.append("")
    L.append("Weights of the optimal risky portfolio (ORP), stock 1 = MAR, stock 2 = SO")
    L.append("The ORP is the combination of the two stocks that maximises the expected excess return per unit of "
             "total risk, as measured by the Sharpe ratio.")
    L.append(ORP_F)
    L.append(f"Inputs from part a: E(r1) = {e1p}%, E(r2) = {e2p}%, σ1² = {v1}, σ2² = {v2}, "
             f"ρ12σ1σ2 = {rho_s} x {s1_s} x {s2_s} = {cov}; rf = {rfp}%.")
    L.append(f"E(r1) − rf = {e1p}% − {rfp}% = {x1p}%;   E(r2) − rf = {e2p}% − {rfp}% = {x2p}%")
    L.append(f"w1 = [{x1} x {v2} − {x2} x {cov}] / [{x1} x {v2} + {x2} x {v1} − ({x1} + {x2}) x {cov}]")
    L.append(f"   = ({t1} − {t2}) / ({t1} + {t3} − {t4})")
    L.append(f"   = {num} / {den} = {w1} = {pc(cd['orp_w1'])}")
    L.append(f"w2 = 1 − {w1} = {w2} = {pc(cd['orp_w2'])}")
    L.append("")
    L.append("Comment:")
    L.append(f"Both weights are positive, so the ORP needs no short selling. It gives the greater weight to MAR, which "
             f"has the higher estimated Sharpe ratio ({sh1} against {sh2} for SO), but keeps {pc(cd['orp_w2'])} in "
             f"SO to benefit from the low correlation (ρ12 = {rho:.4f}): SO reduces portfolio risk proportionally "
             f"more than it reduces expected excess return.")
    L.append("")
    L.append("Calculation of the expected return and standard deviation of this optimal risky portfolio (ORP)")
    L.append(f"Using the weights above, kept to 8 decimal places (w1 = {W1}, w2 = {W2}):")
    L.append(f"E(rORP) = w1 x E(r1) + w2 x E(r2) = {W1} x {e1p}% + {W2} x {e2p}% = {p1}% + {p2}% = {Ep}%")
    L.append(f"σ²ORP = w1²σ1² + w2²σ2² + 2w1w2ρ12σ1σ2 = {W1}² x {v1} + {W2}² x {v2} + 2 x {W1} x {W2} x {cov}")
    L.append(f"      = {a} + {bb} + {c} = {var}")
    L.append(f"σORP = √{var} = {sdp}%")
    L.append(f"Sharpe ratio = [E(rORP) − rf] / σORP = ({Ep}% − {rfp}%) / {sdp}% = {sh}")
    L.append("")
    L.append("Comment:")
    L.append(f"The ORP has an estimated expected return of {pc(cd['orp_E'])} a year and a standard deviation of "
             f"{pc(cd['orp_sd'])}. Its Sharpe ratio of "
             f"{sh} is the highest attainable from the two stocks and above that of MAR ({sh1}) or SO ({sh2}) alone. "
             f"It lies on the upper part of the opportunity set, between the 55% and 60% MAR points, where a line "
             f"drawn from rf is tangent to the curve; it is marked and labelled on the graph (Figure X).")

    L.append("")
    L.append("PART D - WORKING (report text)")
    L.append("=" * 70)
    L.append("Weights of the minimum-variance portfolio (MVP), stock 1 = MAR, stock 2 = SO")
    L.append("The MVP is the combination of the two stocks that minimises portfolio variance (and so standard "
             "deviation).")
    L.append(MVP_F)
    L.append(f"w1 = ({v2} − {cov}) / ({v1} + {v2} − 2 x {cov})")
    L.append(f"   = {mn} / {md} = {m1} = {pc(cd['mvp_w1'])}")
    L.append(f"w2 = 1 − {m1} = {m2} = {pc(cd['mvp_w2'])}")
    L.append("")
    L.append("Comment:")
    L.append(f"The MVP holds about two-thirds in SO, the less volatile stock (σ {pc(s2)} against {pc(s1)} for MAR), but not "
             f"100%: with ρ12 = {rho:.4f}, adding some MAR lowers risk below that of SO alone. The formula uses only "
             f"the variances and the covariance, not expected returns or rf. The result is consistent with part b, "
             f"where the lowest-risk 5% row is {cd['grid_min_sd_w1']:.0%} MAR (σ {pc(cd['grid_min_sd'])}).")

    L.append("")
    L.append("PART E - WORKING (report text)")
    L.append("=" * 70)
    L.append("Expected return and standard deviation of the minimum-variance portfolio (MVP), stock 1 = MAR, "
             "stock 2 = SO")
    L.append(f"Using the weights from part d, kept to 8 decimal places (w1 = {M1}, w2 = {M2}):")
    L.append(f"E(rMVP) = w1 x E(r1) + w2 x E(r2) = {M1} x {e1p}% + {M2} x {e2p}% = {q1}% + {q2}% = {mEp}%")
    L.append(f"σ²MVP = w1²σ1² + w2²σ2² + 2w1w2ρ12σ1σ2 = {M1}² x {v1} + {M2}² x {v2} + 2 x {M1} x {M2} x {cov}")
    L.append(f"      = {ma} + {mb} + {mc} = {mvar}")
    L.append(f"σMVP = √{mvar} = {msdp}%")
    L.append("")
    L.append("Comment:")
    L.append(f"The low positive correlation (ρ12 = {rho:.4f}) means that the two stocks do not move perfectly "
             f"together, so diversification reduces the MVP's standard deviation ({pc(cd['mvp_sd'])}) below that of "
             f"either stock (SO {pc(s2)}, MAR {pc(s1)}). Its expected return ({pc(cd['mvp_E'])}) is above SO's "
             f"({pc(E2)}) because it holds {pc(cd['mvp_w1'])} in MAR.")
    L.append("")
    L.append("Graph:")
    L.append(f"The ORP and the MVP are marked and labelled on the long-only investment opportunity set (no short "
             f"selling: w1 from 0% to 100%, as in part b; Figure X). The MVP, the left-most point of the curve, "
             f"splits it in two. The upper part, from the MVP to 100% MAR (solid line), is the efficient frontier: "
             f"it gives the highest expected return for each level of risk, and the ORP lies on it. The lower part, from 100% SO up to the MVP (dashed line), is inefficient: each "
             f"portfolio there is beaten by a frontier portfolio with the same risk and a higher expected return. "
             f"For example, w1 = 2 x {m1} = {sw} has the same σ as SO alone ({pc(s2)}, as variance is symmetric "
             f"about the MVP weight) but an expected return of {sw} x {e1s}% + {sw2} x {e2s}% = {sEs}%, against "
             f"{e2s}%.")
    n_words = len(re.findall(r"\S+", "\n".join(L)))

    # ---------------------------------------------------------------- appendix / supporting checks
    A = ["", "APPENDIX FOR PARTS C TO E (optional, supporting checks)", "=" * 70]
    A.append("Reference list entries (Harvard):")
    A.append(f"  Yahoo Finance (2026) 13 Week Treasury Bill (^IRX): historical data, daily. Available at: "
             f"{RF_DAILY['url']} (Accessed: {downloaded_long}).")
    A.append(f"  U.S. Department of the Treasury, Bureau of the Fiscal Service (2026) Treasury auction results: "
             f"13-week bill, CUSIP {RF_AUCTION['cusip']}, 7 December 2026. Available at: {RF_AUCTION['url']} "
             f"(Accessed: {downloaded_long}).")
    A.append(f"In-text citation: ({cite}). If the reference list holds several Yahoo Finance 2026 entries (MAR, SO, "
             f"^IRX), label them 2026a, 2026b and 2026c, in the order cited.")
    A.append(f"Check of the conversion: the 13-week auction of 7 December 2026 (CUSIP {RF_AUCTION['cusip']}) had a high "
             f"(discount) rate of {f(RF_AUCTION['high_rate'] * 100, 3)}%; the same conversion, 365 x {hp} / (360 − {hp} "
             f"x {days}) = {chk}%, gives exactly the investment rate published by the Treasury (U.S. Department of "
             f"the Treasury, Bureau of the Fiscal Service, 2026). This checks the formula only: the auction is a week "
             f"after the end of the sample, and bill rates rose over that week.")
    A.append(f"Stand-alone Sharpe ratios: MAR = {x1s}% / {sd1p}% = {sh1};  SO = {x2s}% / {sd2p}% = {sh2}.")
    A.append(f"Grid check (part b table): highest Sharpe ratio of the 5% rows is at {cd['grid_max_sharpe_w1']:.0%} MAR "
             f"({cd['grid_max_sharpe']:.4f}), next to the ORP ({pc(cd['orp_w1'])}); lowest σ is at "
             f"{cd['grid_min_sd_w1']:.0%} MAR, next to the MVP ({pc(cd['mvp_w1'])}).")
    sens = "; ".join(f"{lab.split(' (')[0]} {cd[f'sens_rf_{i}']:.3%}: w1 = {cd[f'sens_w1_{i}']:.2%}"
                     for i, (lab, _) in enumerate(RF_SENS))
    A.append(f"Sensitivity of the ORP weight to rf: {sens}.")
    A.append(f"Check of the same-risk portfolio (part e): σ at w1 = {SW8}: √({SW8}² x {v1} + {SW28}² x {v2} + 2 x "
             f"{SW8} x {SW28} x {cov}) = {same_sd_chk}%, equal to σ2 = {sd2p}%. Algebra: σ²(w1) − σ2² = w1 x "
             f"[w1(σ1² + σ2² − 2ρ12σ1σ2) − 2(σ2² − ρ12σ1σ2)], which is zero at w1 = 0 and at w1 = 2 x w1(MVP).")
    ratio = same(Dm(sd2p) / Dm(sd1p), 4, f(s2 / s1, 4), "s2 / s1")
    assert rho < s2 / s1 and cd["mvp_num"] > 0
    A.append(f"Why the MVP is less risky than SO alone although the correlation is positive: starting from 100% SO, "
             f"adding MAR lowers σ whenever σ2² − ρ12σ1σ2 > 0 (the numerator of the MVP weight, {mn} here), that "
             f"is, whenever ρ12 < σ2 / σ1 = {sd2p}% / {sd1p}% = {ratio}. Here ρ12 = {rho:.4f}, so a negative "
             f"correlation is not needed.")
    msh = same((Dm(mEp) - Dm(rfp)) / Dm(msdp), 4, f(cd["mvp_sharpe"], 4), "Sharpe MVP")
    A.append(f"Sharpe ratio of the MVP (for part g): ({mEp}% − {rfp}%) / {msdp}% = {msh}, below the ORP's {sh}.")
    A.append(f"Word count of the report text above (parts c to e, including the numbers): {n_words}.")
    return "\n".join(L + A) + "\n"


# ================================================================ main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mar", type=Path, default=HERE / "data" / "MAR.csv")
    ap.add_argument("--so", type=Path, default=HERE / "data" / "SO.csv")
    ap.add_argument("--downloaded", default=date.today().isoformat(), help="date the prices were downloaded, YYYY-MM-DD")
    ap.add_argument("--recalc-script", type=Path, default=RECALC_DEFAULT)
    ap.add_argument("--out-dir", type=Path, default=HERE, help="folder for the workbook and text outputs")
    ap.add_argument("--price-decimals", default="2",
                    help="round Adj Close to this many decimals (2 = as shown on the Yahoo page) or 'full'")
    args = ap.parse_args()
    global WORKBOOK, PRICE_DP, FMT_PRICE, PRICE_NOTE
    PRICE_DP = None if args.price_decimals == "full" else int(args.price_decimals)
    FMT_PRICE = "0.000000" if PRICE_DP is None else ("0." + "0" * PRICE_DP if PRICE_DP > 0 else "0")
    PRICE_NOTE = "" if PRICE_DP is None else f", to {PRICE_DP} decimal places as displayed on the Historical Data page"
    out = args.out_dir
    out.mkdir(parents=True, exist_ok=True)
    WORKBOOK = out / WORKBOOK.name

    downloaded_long = datetime.strptime(args.downloaded, "%Y-%m-%d").strftime("%-d %B %Y")
    mar = load_adj_close(args.mar, "MAR")
    so = load_adj_close(args.so, "SO")
    if not (mar["month"].values == so["month"].values).all():
        raise SystemExit("MAR and SO months do not line up")

    print("DATA CHECK")
    print(f"  MAR: {len(mar)} prices {mar['month'].iloc[0]} .. {mar['month'].iloc[-1]}; "
          f"SO: {len(so)} prices {so['month'].iloc[0]} .. {so['month'].iloc[-1]}")
    for line in validate_prices("MAR", mar) + validate_prices("SO", so):
        print("  " + line)

    py = compute_part_a(mar["adj_close"].to_numpy(float), so["adj_close"].to_numpy(float))
    print(f"  numpy vs pandas/np.cov cross-check, max difference: {py['_lib_max_diff']:.2e}")

    rf_d = load_rf_quote(RF_DAILY["raw"], RF_DAILY["date"])
    print(f"  risk-free quote: ^IRX close {RF_DAILY['date']} = {rf_d:.3%} (discount basis)")
    ref_cd = build_workbook(mar, so, downloaded_long, rf_d)
    rc = recalc(args.recalc_script)
    print("\nRECALC", json.dumps(rc))
    if rc.get("status") != "success" or rc.get("total_errors", 1) != 0 or rc.get("not_computed"):
        raise SystemExit("workbook has formula errors or uncomputed formulas")

    rows, worst, flags = compare_excel_python(py)
    print("\nEXCEL vs PYTHON (independent)")
    for key, sheet, ref, xl, pv, diff in rows:
        print(f"  {key:18s} {sheet}!{ref:5s} excel={xl!s:>22.22s} python={pv!s:>22.22s} diff={diff:.1e}")
    print(f"  largest difference: {worst:.2e}  ({'PASS' if worst < 1e-10 else 'FAIL'} vs 1e-10)")
    print(f"  workbook flags: {flags}")

    exp = compare_expected(py)
    print("\nPART A vs BRIEF SECTION 7")
    for key, val, ref, diff, status in exp:
        print(f"  {key:10s} computed={val:.8f} brief={ref:.8f} diff={diff:+.2e} {status}")

    if PRICE_DP == 2:
        worst_g = max(abs(py[k] - v) for k, v in GROUP_A.items())
        print(f"\nPART A vs GROUP TABLE (2-dp prices): largest difference {worst_g:.1e} "
              f"({'MATCH' if worst_g < 1e-9 else 'DIFFERENT'})")
    else:
        worst_g = None
    pb = compute_part_b(py)
    worst_b, n_b, flags_b = compare_part_b(pb)
    print("\nPART B: EXCEL vs PYTHON")
    print(f"  {n_b} cells compared, largest difference {worst_b:.2e} ({'PASS' if worst_b < 1e-10 else 'FAIL'}); "
          f"formula vs matrix w'Σw route: {pb['matrix_max_diff']:.2e}")
    print(f"  flags: {flags_b}")
    exp_b = compare_expected(pb, EXPECTED_B)
    print("PART B vs BRIEF SECTION 7")
    for key, val, ref, diff, status in exp_b:
        print(f"  {key:10s} computed={val:.6f} brief={ref:.6f} diff={diff:+.2e} {status}")
    figure_part_b(py, pb, out / "figure_part_b_ios.png")

    # ------------------------------------------------------------ parts c and d
    cd = compute_part_cd(py, rf_d)
    cd_brief = compute_part_cd(py, rf_d, rf_override=RF_BRIEF)    # same formulas at the brief's rf
    worst_cd, n_cd, flags_cd = compare_part_cd(cd, WORKBOOK, PCD_MAIN, ref_cd)
    alone = out / "Part_C_D_E_ORP_MVP.xlsx"
    ref_alone = build_part_cd_workbook(py, alone, downloaded_long, rf_d)
    rc_alone = recalc(args.recalc_script, alone)
    if rc_alone.get("status") != "success" or rc_alone.get("total_errors", 1) != 0 or rc_alone.get("not_computed"):
        raise SystemExit(f"{alone.name} has formula errors or uncomputed formulas: {rc_alone}")
    worst_al, n_al, flags_al = compare_part_cd(cd, alone, PCD_ALONE_SHEET, ref_alone)
    print("\nPARTS C-E: EXCEL vs PYTHON")
    print(f"  {WORKBOOK.name} '{PCD_MAIN}': {n_cd} cells, largest difference {worst_cd:.2e} "
          f"({'PASS' if worst_cd < 1e-10 else 'FAIL'})")
    print(f"  {alone.name} '{PCD_ALONE_SHEET}': {n_al} cells, largest difference {worst_al:.2e} "
          f"({'PASS' if worst_al < 1e-10 else 'FAIL'}); recalc {json.dumps(rc_alone)}")
    print(f"  flags (main): {flags_cd}")
    print(f"  flags (stand-alone): {flags_al}")
    print(f"  independent routes: ORP matrix Σ⁻¹(μ−rf) {cd['chk_orp_matrix']:.1e}, numerical max-Sharpe search "
          f"{cd['chk_orp_search']:.1e}; MVP matrix Σ⁻¹1 {cd['chk_mvp_matrix']:.1e}, numerical min-σ search "
          f"{cd['chk_mvp_search']:.1e}")
    bad = [k for k, v in {**flags_cd, **flags_al}.items() if not str(v).startswith(("Yes", "Match"))]
    if bad or max(worst_cd, worst_al) >= 1e-10 or max(cd["chk_orp_matrix"], cd["chk_mvp_matrix"]) >= 1e-10 \
            or max(cd["chk_orp_search"], cd["chk_mvp_search"]) >= 1e-6:
        raise SystemExit(f"parts c-e checks failed: {bad}")
    exp_cd = compare_expected(cd_brief, EXPECTED_CD)
    print(f"PARTS C-E vs BRIEF SECTION 7 (recomputed at the brief's rf {RF_BRIEF:.3%}; this build uses "
          f"rf {cd['rf']:.3%})")
    for key, val, ref, diff, status in exp_cd:
        print(f"  {key:18s} computed={val:.6f} brief={ref:.6f} diff={diff:+.2e} {status}")
    figure_part_cd(py, cd, out / "figure_part_c_d_e.png")
    text_cd = working_lines_part_cd(py, cd, downloaded_long)
    (out / "working_lines_part_c_d_e.txt").write_text(text_cd.lstrip("\n"), encoding="utf-8")

    text = working_lines_part_a(py, mar, so, downloaded_long) + working_lines_part_b(py, pb) + text_cd
    (out / "working_lines.txt").write_text(text, encoding="utf-8")

    summary = ["# Results summary vs brief section 7", "",
               f"Data: Yahoo Finance monthly Adj Close (chart API, the series shown on the Historical Data page), "
               f"downloaded {downloaded_long}; raw responses kept in data/raw/. Prices used"
               f"{PRICE_NOTE or ' at full precision'}. Tolerance per brief: ±0.0001.", "",
               (f"Group's own Part A table (shared 9 Dec 2026): reproduced, largest difference {worst_g:.1e}."
                if worst_g is not None else "Group's Part A table: not compared (prices not rounded to 2 dp)."), "",
               "## Part a", "",
               "| Item | Computed | Brief | Difference | Status |", "|---|---|---|---|---|"]
    for key, val, ref, diff, status in exp:
        summary.append(f"| {key} | {val:.8f} | {ref:.8f} | {diff:+.2e} | {status} |")
    summary += ["", f"Largest Excel-vs-Python difference across {len(rows)} cells: {worst:.2e} "
                    f"({'pass' if worst < 1e-10 else 'FAIL'}, limit 1e-10).",
                f"Recalculation: {rc.get('total_formulas')} formulas, {rc.get('total_errors')} errors.",
                f"Workbook checks: {flags['data_check']}; by-hand = Excel functions: {flags['hand_all_match']}.", "",
                "## Part b", "",
                "| Item | Computed | Brief | Difference | Status |", "|---|---|---|---|---|"]
    for key, val, ref, diff, status in exp_b:
        summary.append(f"| {key} | {val:.6f} | {ref:.6f} | {diff:+.2e} | {status} |")
    summary += ["", f"Excel vs Python, {n_b} cells of the 31-row table: largest difference {worst_b:.2e}. "
                    f"Two-asset formula vs matrix form w'Σw: {pb['matrix_max_diff']:.2e}.", "",
                "## Parts c to e", "",
                f"rf = {cd['rf']:.3%}: the 13-week T-bill daily secondary-market rate at the end of the sample "
                f"(Yahoo ^IRX close {RF_DAILY['date']}, the date of the last monthly price; {cd['rf_d']:.3%} on a "
                f"discount basis), converted to an annual yield "
                f"({cd['rf_exact']:.4%}) and rounded to 3 dp. The same conversion turns the 7 Dec 2026 auction's "
                f"high rate of 4.255% into {cd['auction_check']:.4%}, the published investment rate 4.361%.", "",
                f"The brief's section 7 figures use rf = {RF_BRIEF:.3%} (the auction rate), so the table below "
                f"recomputes parts c-d at that rf to check the formulas against the brief. Results at the rf "
                f"actually used: ORP w1 {cd['orp_w1']:.2%}, E {cd['orp_E']:.2%}, σ {cd['orp_sd']:.2%}, Sharpe "
                f"{cd['orp_sharpe']:.4f}; MVP w1 {cd['mvp_w1']:.2%}, E {cd['mvp_E']:.2%}, σ {cd['mvp_sd']:.2%} (independent of "
                f"rf), Sharpe {cd['mvp_sharpe']:.4f}. Efficient frontier (long-only, no short selling): w1 from {cd['mvp_w1']:.2%} to 100% MAR; "
                f"w1 = {cd['same_w1']:.2%} has the same σ as 100% SO ({cd['same_sd']:.2%}) with E {cd['same_E']:.2%}.",
                "",
                "| Item | Computed | Brief | Difference | Status |", "|---|---|---|---|---|"]
    for key, val, ref, diff, status in exp_cd:
        summary.append(f"| {key} | {val:.6f} | {ref:.6f} | {diff:+.2e} | {status} |")
    summary += ["", "The brief's figures come from unrounded prices; this build uses the 2-dp prices of the group's "
                    "Part A, which moves the weights by about 0.01 percentage point.", "",
                f"Excel vs Python: {n_cd} cells on '{PCD_MAIN}' (largest difference {worst_cd:.2e}) and {n_al} cells "
                f"in {alone.name} (largest difference {worst_al:.2e}); {rc_alone.get('total_formulas')} formulas, "
                f"{rc_alone.get('total_errors')} errors in the stand-alone file.",
                f"Independent routes for the weights: matrix solutions Σ⁻¹(μ − rf) and Σ⁻¹1 agree to "
                f"{max(cd['chk_orp_matrix'], cd['chk_mvp_matrix']):.1e}; a numerical search for the highest Sharpe "
                f"ratio and lowest σ agrees to {max(cd['chk_orp_search'], cd['chk_mvp_search']):.1e}.",
                f"Workbook checks: {', '.join(f'{k} = {v}' for k, v in flags_cd.items())}.", ""]
    (out / "results_summary.md").write_text("\n".join(summary), encoding="utf-8")
    print(f"\nWrote {WORKBOOK.name}, {alone.name}, working_lines.txt, working_lines_part_c_d_e.txt, "
          f"results_summary.md, figure_part_b_ios.png, figure_part_c_d_e.png")


if __name__ == "__main__":
    main()
