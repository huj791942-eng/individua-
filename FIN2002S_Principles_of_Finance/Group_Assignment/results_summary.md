# Results summary vs brief section 7

Data: Yahoo Finance monthly Adj Close (chart API, the series shown on the Historical Data page), downloaded 9 December 2026; raw responses kept in data/raw/. Tolerance per brief: ±0.0001.

## Part a

| Item | Computed | Brief | Difference | Status |
|---|---|---|---|---|
| sum_r1 | 1.26851673 | 1.26851600 | +7.34e-07 | OK |
| sum_r2 | 0.70355122 | 0.70355100 | +2.20e-07 | OK |
| mean1 | 0.02114195 | 0.02114200 | -5.44e-08 | OK |
| mean2 | 0.01172585 | 0.01172600 | -1.46e-07 | OK |
| var1 | 0.00554613 | 0.00554613 | -3.90e-09 | OK |
| var2 | 0.00287670 | 0.00287670 | -3.33e-09 | OK |
| sd1 | 0.07447232 | 0.07447200 | +3.18e-07 | OK |
| sd2 | 0.05363485 | 0.05363500 | -1.54e-07 | OK |
| ann_mean1 | 0.25370335 | 0.25370300 | +3.47e-07 | OK |
| ann_mean2 | 0.14071024 | 0.14071000 | +2.44e-07 | OK |
| ann_sd1 | 0.25797968 | 0.25798000 | -3.24e-07 | OK |
| ann_sd2 | 0.18579656 | 0.18579700 | -4.44e-07 | OK |
| cov_m | 0.00054942 | 0.00054942 | +1.31e-09 | OK |
| cov_a | 0.00659306 | 0.00659301 | +4.57e-08 | OK |
| rho | 0.13755095 | 0.13755000 | +9.50e-07 | OK |
| both_fell | 8.00000000 | 8.00000000 | +0.00e+00 | OK |

Largest Excel-vs-Python difference across 36 cells: 4.26e-13 (pass, limit 1e-10).
Recalculation: 843 formulas, 0 errors.
Workbook checks: OK: 61 prices and 60 returns per stock; by-hand = Excel functions: YES.

## Part b

| Item | Computed | Brief | Difference | Status |
|---|---|---|---|---|
| E_50 | 0.197207 | 0.197200 | +6.80e-06 | OK |
| sd_50 | 0.169012 | 0.169000 | +1.18e-05 | OK |
| E_150 | 0.310200 | 0.310200 | -1.02e-07 | OK |
| sd_150 | 0.385339 | 0.385300 | +3.87e-05 | OK |
| min_w1 | 0.300000 | 0.300000 | +0.00e+00 | OK |
| min_sd | 0.160231 | 0.160200 | +3.07e-05 | OK |
| sd_50_rho1 | 0.221888 | 0.221900 | -1.19e-05 | OK |

Excel vs Python, 251 cells of the 31-row table: largest difference 8.88e-16. Two-asset formula vs matrix form w'Σw: 5.55e-17.
