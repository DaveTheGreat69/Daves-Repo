# Compound Interest Calculator

A beginner-friendly, black-and-white compound interest calculator that runs entirely in the browser.
Built with Vite, vanilla JavaScript and Chart.js. There's no backend.

## Run it

```bash
npm install
npm run dev      # local dev server
npm test         # unit tests for the math, validation and formatting
npm run build    # production build in dist/
npm run preview  # serve the production build
```

## Modes

- **Grow my money**: what your savings grow to.
- **Reach a goal**: the monthly saving needed for a target, or the time it takes.
- **Compare**: scenario A vs. B on one chart.
- **Retirement**: save up, then withdraw monthly and see when the money runs out.
- **Simple vs compound**: shows how much interest on interest adds.

## How the math works (`src/math.js`)

- Contributions happen once per contribution period (weekly to yearly), at the start or end of the period.
- Interest compounds at the chosen frequency. Between compounding dates the balance grows at the
  equivalent rate, so weekly deposits with monthly compounding work.
- The yearly contribution increase applies from year 2 onward.
- Tax on gains is taken from each year's interest at year end (like a taxable savings account).
- "Today's money" divides each value by `(1 + inflation)^t` at the time it happens.
- Retirement withdrawals come out at the start of each month. They can optionally rise with inflation each year.
- Goal solving is exact. The balance grows in a straight line with the contribution, so two runs
  give the answer. For time, the balance never shrinks, so a binary search over months finds it.

Values are only rounded for display. Inputs are saved in `localStorage`.

## Layout

- Mobile-first, with `viewport-fit=cover` and safe-area insets.
- Touch targets are at least 44px and input text is 17px, so iOS doesn't zoom.
- From 900px wide it switches to two equal columns with a 48px centre gap. On a 1080px unfolded
  dual-screen device the hinge falls in that gap.
- Devices that report their hinge (`horizontal-viewport-segments: 2`) get one column per screen.

_Disclaimer: for educational purposes, not financial advice._
