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
Recalculation: 1249 formulas, 0 errors.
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

## Parts c to e

rf = 4.249%: the 13-week T-bill daily secondary-market rate at the end of the sample (Yahoo ^IRX close 2026-11-30, the date of the last monthly price; 4.147% on a discount basis), converted to an annual yield (4.2491%) and rounded to 3 dp. The same conversion turns the 7 Dec 2026 auction's high rate of 4.255% into 4.3610%, the published investment rate 4.361%.

The brief's section 7 figures use rf = 4.361% (the auction rate), so the table below recomputes parts c-d at that rf to check the formulas against the brief. Results at the rf actually used: ORP w1 56.35%, E 20.44%, σ 17.59%, Sharpe 0.9202; MVP w1 31.77%, E 17.66%, σ 16.01% (independent of rf), Sharpe 0.8375. Efficient frontier (long-only, no short selling): w1 from 31.77% to 100% MAR; w1 = 63.54% has the same σ as 100% SO (18.58%) with E 21.25%.

| Item | Computed | Brief | Difference | Status |
|---|---|---|---|---|
| orp_w1 | 0.565605 | 0.565700 | -9.47e-05 | OK |
| orp_E | 0.204611 | 0.204600 | +1.12e-05 | OK |
| orp_sd | 0.176176 | 0.176200 | -2.39e-05 | OK |
| orp_sharpe | 0.913865 | 0.913800 | +6.52e-05 | OK |
| sharpe1 | 0.814400 | 0.814400 | +3.94e-07 | OK |
| sharpe2 | 0.522583 | 0.522600 | -1.69e-05 | OK |
| mvp_w1 | 0.317703 | 0.317800 | -9.66e-05 | OK |
| mvp_E | 0.176593 | 0.176600 | -6.61e-06 | OK |
| mvp_sd | 0.160115 | 0.160100 | +1.47e-05 | OK |
| mvp_sharpe | 0.830551 | 0.830500 | +5.10e-05 | OK |
| grid_max_sharpe_w1 | 0.550000 | 0.550000 | +0.00e+00 | OK |
| grid_max_sharpe | 0.913599 | 0.913500 | +9.92e-05 | OK |

The brief's figures come from unrounded prices; this build uses the 2-dp prices of the group's Part A, which moves the weights by about 0.01 percentage point.

Excel vs Python: 256 cells on 'Part c-e' (largest difference 4.26e-14) and 256 cells in Part_C_D_E_ORP_MVP.xlsx (largest difference 4.26e-14); 400 formulas, 0 errors in the stand-alone file.
Independent routes for the weights: matrix solutions Σ⁻¹(μ − rf) and Σ⁻¹1 agree to 0.0e+00; a numerical search for the highest Sharpe ratio and lowest σ agrees to 1.0e-08.
Workbook checks: flag_cov = Match: same covariance, flag_rates = Yes, flag_orp = Yes, flag_mvp = Yes, flag_same = Yes, flag_grid_orp = Yes, flag_grid_mvp = Yes.
