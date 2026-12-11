"""Reads the recalculated sheet of Part_C_D_E_ORP_MVP.xlsx and prints its calculation steps as JSON, for
make_word_calculations.js (the Word 'calculation process' document). Values are formatted with each cell's own
Excel number format, so the Word file shows exactly what the workbook shows.

    python3 calc_to_json.py | node make_word_calculations.js
"""
import datetime as dt
import json
import re
from pathlib import Path

from openpyxl import load_workbook

HERE = Path(__file__).resolve().parent
ws = load_workbook(HERE / "Part_C_D_E_ORP_MVP.xlsx", data_only=True)["Part C, D and E"]


def fmt(cell):
    v, f = cell.value, cell.number_format
    if v is None:
        return ""
    if isinstance(v, (dt.datetime, dt.date)):
        return f"{v:%-d %b %Y}"
    if isinstance(v, str):
        return v
    m = re.fullmatch(r"0(?:\.(0+))?(%?)", f)
    if not m:
        return str(v)
    dp = len(m.group(1) or "")
    return f"{v * 100:.{dp}f}%" if m.group(2) else f"{v:.{dp}f}"


def fill(cell):
    c = cell.fill.fgColor.rgb if cell.fill and cell.fill.fill_type == "solid" else None
    return str(c)[-6:] if c else None


blocks, table = [], None


def flush():
    global table
    if table:
        blocks.append(table)
    table = None


for r in range(4, 84):
    b, c, d = ws[f"B{r}"], ws[f"C{r}"], ws[f"D{r}"]
    if b.value is None:
        continue
    if c.value == "Value" and d.value == "Working with the numbers":          # section heading
        flush()
        blocks.append({"type": "heading", "text": b.value})
        table = {"type": "steps", "rows": []}
        continue
    if c.value is None and d.value is None:                                  # formula or note line
        flush()
        kind = "formula" if b.value.startswith("Formula") else "note"
        blocks.append({"type": kind, "text": b.value})
        table = {"type": "steps", "rows": []}
        continue
    table["rows"].append({"step": b.value, "value": fmt(c), "work": fmt(d), "key": fill(c) == "FFF2CC"})
flush()

# appendix: ORP weight at other risk-free rates
blocks.append({"type": "heading", "text": ws["B85"].value})
blocks.append({"type": "grid", "head": ["Risk-free rate used", "rf", "w1 (MAR)", "w2 (SO)"],
               "rows": [[ws[f"B{r}"].value] + [fmt(ws[f"{col}{r}"]) for col in "CDE"] for r in range(86, 91)]})

# investment opportunity set with the ORP, MVP and efficient frontier
blocks.append({"type": "heading", "text": ws["A92"].value})
head = [ws.cell(94, col).value for col in range(1, 9)]
rows = [[fmt(ws.cell(r, col)) for col in range(1, 9)] for r in list(range(95, 116)) + [117, 118]]
blocks.append({"type": "grid", "head": head, "rows": rows, "bold_last": 2})
blocks.append({"type": "grid", "head": [ws.cell(120, col).value for col in range(2, 7)],
               "rows": [[fmt(ws.cell(r, col)) for col in range(2, 7)] for r in (121, 122)]})
blocks.append({"type": "figure"})
print(json.dumps(blocks, ensure_ascii=False))
