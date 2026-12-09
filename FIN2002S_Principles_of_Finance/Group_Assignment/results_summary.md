# Results summary vs brief section 7

Data: Yahoo Finance monthly Adj Close (chart API, the series shown on the Historical Data page), downloaded 9 December 2026; raw responses kept in data/raw/. Prices used, to 2 decimal places as displayed on the Historical Data page. Tolerance per brief: ±0.0001.

Group's own Part A table (shared 9 Dec 2026): reproduced, largest difference 4.8e-11.

## Part a

| Item | Computed | Brief | Difference | Status |
|---|---|---|---|---|
| sum_r1 | 1.26853189 | 1.26851600 | +1.59e-05 | OK |
| sum_r2 | 0.70343320 | 0.70355100 | -1.18e-04 | DIFFERENT |
| mean1 | 0.02114220 | 0.02114200 | +1.98e-07 | OK |
| mean2 | 0.01172389 | 0.01172600 | -2.11e-06 | OK |
| var1 | 0.00554600 | 0.00554613 | -1.29e-07 | OK |
| var2 | 0.00287566 | 0.00287670 | -1.04e-06 | OK |
| sd1 | 0.07447148 | 0.07447200 | -5.23e-07 | OK |
| sd2 | 0.05362518 | 0.05363500 | -9.82e-06 | OK |
| ann_mean1 | 0.25370638 | 0.25370300 | +3.38e-06 | OK |
| ann_mean2 | 0.14068664 | 0.14071000 | -2.34e-05 | OK |
| ann_sd1 | 0.25797676 | 0.25798000 | -3.24e-06 | OK |
| ann_sd2 | 0.18576308 | 0.18579700 | -3.39e-05 | OK |
| cov_m | 0.00054875 | 0.00054942 | -6.72e-07 | OK |
| cov_a | 0.00658498 | 0.00659301 | -8.03e-06 | OK |
| rho | 0.13740875 | 0.13755000 | -1.41e-04 | DIFFERENT |
| both_fell | 8.00000000 | 8.00000000 | +0.00e+00 | OK |

Largest Excel-vs-Python difference across 36 cells: 3.77e-15 (pass, limit 1e-10).
Recalculation: 843 formulas, 0 errors.
Workbook checks: OK: 61 prices and 60 returns per stock; by-hand = Excel functions: YES.

## Part b

| Item | Computed | Brief | Difference | Status |
|---|---|---|---|---|
| E_50 | 0.197197 | 0.197200 | -3.49e-06 | OK |
| sd_50 | 0.168990 | 0.169000 | -1.04e-05 | OK |
| E_150 | 0.310216 | 0.310200 | +1.62e-05 | OK |
| sd_150 | 0.385346 | 0.385300 | +4.60e-05 | OK |
| min_w1 | 0.300000 | 0.300000 | +0.00e+00 | OK |
| min_sd | 0.160201 | 0.160200 | +6.65e-07 | OK |
| sd_50_rho1 | 0.221870 | 0.221900 | -3.01e-05 | OK |

Excel vs Python, 251 cells of the 31-row table: largest difference 5.00e-16. Two-asset formula vs matrix form w'Σw: 1.67e-16.
