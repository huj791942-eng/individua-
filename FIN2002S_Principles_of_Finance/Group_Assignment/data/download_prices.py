# Download the 61 monthly prices for MAR and SO from Yahoo Finance.
# Run this where there is internet access: your own computer, or Google Colab
# (colab.research.google.com -> New notebook -> paste this -> Run). If yfinance is missing: pip install yfinance
# It writes MAR.csv and SO.csv; put both files in this data/ folder (or send them in the chat).

from datetime import date

import yfinance as yf

for ticker in ["MAR", "SO"]:
    df = yf.Ticker(ticker).history(start="2021-11-01", end="2026-12-01", interval="1mo",
                                   auto_adjust=False, actions=True)
    df.to_csv(f"{ticker}.csv")
    print(f"{ticker}: {len(df)} rows, {df.index[0].date()} to {df.index[-1].date()}, "
          f"last Adj Close {df['Adj Close'].iloc[-1]:.4f}")

print("Downloaded on", date.today().isoformat(), "- tell Claude this date (it goes in the Sources sheet).")
