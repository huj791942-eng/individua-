"""
FIN2002S Principles of Finance - group assignment
Two-stock portfolio analysis: Stock 1 = Marriott International (MAR), Stock 2 = The Southern Company (SO).

Part a pipeline (later parts are added to this same script):

    python pof_analysis.py --mar data/MAR.csv --so data/SO.csv --downloaded 2026-12-09

Steps it runs:
  1. Reads the two price files (Yahoo Finance monthly history; uses the Adj Close column only).
  2. Checks the data: exactly 61 consecutive months, Nov 2021 - Nov 2026, no gaps, no duplicates,
     and compares three prices per stock with the validation values in the brief.
  3. Computes every Part a statistic independently in Python (numpy, population formulas, /60).
  4. Writes POF_MAR_SO_calculations.xlsx with live Excel formulas (no typed results).
  5. Recalculates the workbook with LibreOffice and compares every Excel result with Python.
  6. Writes working_lines.txt (report-ready working) and results_summary.md.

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

FMT_PRICE = "0.000000"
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
    return df[["month", "label", "adj_close"]]


def validate_prices(ticker: str, df: pd.DataFrame) -> list[str]:
    notes = []
    by_month = dict(zip(df["month"].astype(str), df["adj_close"]))
    for month, ref in VALIDATION_PRICES[ticker].items():
        got = by_month[month]
        diff = got - ref
        status = "OK" if abs(diff) <= 5e-5 else "DIFFERENT"
        notes.append(f"{ticker} {month}: file {got:.6f} vs brief {ref:.4f} (diff {diff:+.6f}) {status}")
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
                f"(dividends and splits adjusted). Downloaded {downloaded}. Each month = adjusted close on the "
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
    sum_fmt = {"E": FMT_PRICE, "F": FMT_PRICE, "G": FMT_VAR, "H": FMT_VAR,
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
    ex = (f'="MAR: "&TEXT({PR}!C{R0},"0.000000")&" / "&TEXT({PR}!C{FIRST},"0.000000")&" - 1 = "'
          f'&TEXT({PR}!E{R0},"0.0000%")&";   SO: "&TEXT({PR}!D{R0},"0.000000")&" / "'
          f'&TEXT({PR}!D{FIRST},"0.000000")&" - 1 = "&TEXT({PR}!F{R0},"0.0000%")')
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
        (25, "Σr (sum of the 60 monthly returns)", f"={PR}!E{SUM_ROW}", f"={PR}!F{SUM_ROW}", None, None, FMT_PRICE),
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
        ("U.S. Department of the Treasury, Bureau of the Fiscal Service (2026) Treasury auction results: 13-week bill, "
         "CUSIP 912797WK9, auctioned 7 December 2026. Available at: https://www.treasurydirect.gov/instit/annceresult/"
         "press/preanre/2026/R_20261207_1.pdf (used for the risk-free rate in parts c and f).", False),
        ("", False),
        ("Note on the adjusted close", True),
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
        ("6. Risk-free rate (parts c and f): 13-week T-bill investment rate 4.361% (bond-equivalent yield), kept in "
         "one input cell.", False),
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


def build_workbook(mar, so, downloaded_long):
    wb = Workbook()
    wb.remove(wb.active)
    sheet_prices(wb, mar, so, downloaded_long)
    sheet_part_a(wb)
    sheet_sources(wb, downloaded_long)
    for ws in wb.worksheets:              # print each sheet landscape, one page wide
        ws.page_setup.orientation = "landscape"
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True
    wb.active = 1
    wb.save(WORKBOOK)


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
def recalc(recalc_script: Path) -> dict:
    res = subprocess.run([sys.executable, str(recalc_script), str(WORKBOOK), "90"],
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


BRIEF_TOLERANCE = 1e-4   # brief section 7: "tolerance ±0.0001 on decimals"


def compare_expected(py: dict) -> list:
    out = []
    for key, (ref, dp) in EXPECTED_A.items():
        diff = py[key] - ref
        out.append((key, py[key], ref, diff, "OK" if abs(diff) <= BRIEF_TOLERANCE else "DIFFERENT"))
    return out


# ================================================================ 5. report text
def pct(x, dp=4):
    return f"{x * 100:.{dp}f}%"


def working_lines_part_a(py: dict, mar: pd.DataFrame, so: pd.DataFrame, downloaded_long: str) -> str:
    n = py["n_returns"]
    k = MONTHS_PER_YEAR
    s12 = math.sqrt(k)
    L = []
    L.append("PART A - WORKING")
    L.append("=" * 70)
    L.append(f"Data: {py['n_prices1']} monthly adjusted closing prices per stock, November 2021 to November 2026 "
             f"(Yahoo Finance, Frequency = Monthly, Adj Close; accessed {downloaded_long}), giving {n} monthly "
             f"returns from December 2021 to November 2026.")
    L.append("")
    L.append("Step 1 - Monthly adjusted closing prices")
    L.append(f"MAR: Nov 2021 = ${py['first_p1']:.6f}; Dec 2021 = ${py['p1_dec21']:.6f}; Nov 2026 = ${py['last_p1']:.6f}.")
    L.append(f"SO:  Nov 2021 = ${py['first_p2']:.6f}; Dec 2021 = ${py['p2_dec21']:.6f}; Nov 2026 = ${py['last_p2']:.6f}.")
    L.append("(Full table of 61 prices per stock in the Appendix.)")
    L.append("")
    L.append("Step 2 - Monthly returns: r(t) = P(t) / P(t-1) - 1")
    L.append(f"Worked example, December 2021:")
    L.append(f"MAR: r = {py['p1_dec21']:.6f} / {py['first_p1']:.6f} - 1 = {pct(py['r1_first'])}")
    L.append(f"SO:  r = {py['p2_dec21']:.6f} / {py['first_p2']:.6f} - 1 = {pct(py['r2_first'])}")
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


# ================================================================ main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mar", type=Path, default=HERE / "data" / "MAR.csv")
    ap.add_argument("--so", type=Path, default=HERE / "data" / "SO.csv")
    ap.add_argument("--downloaded", default=date.today().isoformat(), help="date the prices were downloaded, YYYY-MM-DD")
    ap.add_argument("--recalc-script", type=Path, default=RECALC_DEFAULT)
    ap.add_argument("--out-dir", type=Path, default=HERE, help="folder for the workbook and text outputs")
    args = ap.parse_args()
    global WORKBOOK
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

    build_workbook(mar, so, downloaded_long)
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

    text = working_lines_part_a(py, mar, so, downloaded_long)
    (out / "working_lines.txt").write_text(text, encoding="utf-8")

    summary = ["# Results summary vs brief section 7", "",
               f"Data: Yahoo Finance monthly Adj Close (chart API, the series shown on the Historical Data page), "
               f"downloaded {downloaded_long}; raw responses kept in data/raw/. Tolerance per brief: ±0.0001.", "",
               "## Part a", "",
               "| Item | Computed | Brief | Difference | Status |", "|---|---|---|---|---|"]
    for key, val, ref, diff, status in exp:
        summary.append(f"| {key} | {val:.8f} | {ref:.8f} | {diff:+.2e} | {status} |")
    summary += ["", f"Largest Excel-vs-Python difference across {len(rows)} cells: {worst:.2e} "
                    f"({'pass' if worst < 1e-10 else 'FAIL'}, limit 1e-10).",
                f"Recalculation: {rc.get('total_formulas')} formulas, {rc.get('total_errors')} errors.",
                f"Workbook checks: {flags['data_check']}; by-hand = Excel functions: {flags['hand_all_match']}.", ""]
    (out / "results_summary.md").write_text("\n".join(summary), encoding="utf-8")
    print(f"\nWrote {WORKBOOK.name}, working_lines.txt, results_summary.md")


if __name__ == "__main__":
    main()
