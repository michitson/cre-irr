/**
 * IRR calculator — port of calculate_irr_analysis + calculate_irr_manual from
 * the original reference Python implementation.
 *
 * The IRR is solved by bisection and locked to a golden fixture
 * (test/fixtures/irr_reference_values.json). Inputs are validated and the solver
 * throws rather than returning a silently-wrong number when a deal is out of
 * the solvable range. See test/irr.test.ts.
 */

export interface IrrInputs {
  purchasePrice: number;
  netOperatingIncome: number;
  /** Percentage, e.g. 3.5 for 3.5% */
  noiGrowthRate: number;
  /** Years */
  holdPeriod: number;
  /** Percentage, e.g. 6.5 for 6.5% */
  exitCapRate: number;
}

export interface IrrResult {
  irrPercentage: number;
  totalReturnPercentage: number;
  annualCashFlowYear1: number;
  exitValue: number;
  /** Year 0 (purchase) plus one entry per held year; final year includes exit value. */
  cashFlows: number[];
}

/** Bisection search bracket. An IRR outside this range cannot be solved. */
const IRR_LOW = -0.99;
const IRR_HIGH = 10.0;

/**
 * Bisection-method IRR solver. 100 iterations over [-0.99, 10.0], early-out when
 * |NPV| < 1e-6.
 *
 * The root must be *bracketed* — NPV has to change sign across the search range.
 * If it doesn't (both ends share a sign, or NPV is non-finite), the IRR lies
 * outside [-99%, 1000%] and plain bisection would walk to a boundary and return
 * a confidently-wrong number. We detect that and throw instead.
 */
function calculateIrrBisection(cashFlows: number[]): number {
  const npv = (rate: number): number =>
    cashFlows.reduce((sum, cf, i) => sum + cf / Math.pow(1 + rate, i), 0);

  let low = IRR_LOW;
  let high = IRR_HIGH;

  const npvLow = npv(low);
  const npvHigh = npv(high);
  if (
    !Number.isFinite(npvLow) ||
    !Number.isFinite(npvHigh) ||
    npvLow * npvHigh > 0
  ) {
    throw new RangeError(
      `IRR is outside the solvable range (${IRR_LOW * 100}% … ${IRR_HIGH * 100}%); ` +
        `the deal's return is too extreme to solve.`,
    );
  }

  let mid = 0;
  for (let i = 0; i < 100; i++) {
    mid = (low + high) / 2;
    const v = npv(mid);
    if (Math.abs(v) < 1e-6) return mid;
    if (v > 0) low = mid;
    else high = mid;
  }
  return mid;
}

export function calculateIrr(inputs: IrrInputs): IrrResult {
  const { purchasePrice, netOperatingIncome: noiY1, holdPeriod } = inputs;

  // Validate up front — fail loudly rather than return a silently-wrong number.
  const allFinite = [
    purchasePrice,
    noiY1,
    inputs.noiGrowthRate,
    holdPeriod,
    inputs.exitCapRate,
  ].every(Number.isFinite);
  if (!allFinite) {
    throw new TypeError('calculateIrr: all inputs must be finite numbers.');
  }
  if (purchasePrice <= 0) {
    throw new RangeError('calculateIrr: purchasePrice must be > 0.');
  }
  if (inputs.exitCapRate <= 0) {
    throw new RangeError(
      'calculateIrr: exitCapRate must be > 0 (it divides forward NOI to set the exit value).',
    );
  }
  if (holdPeriod < 1) {
    throw new RangeError('calculateIrr: holdPeriod must be >= 1 year.');
  }

  const growth = inputs.noiGrowthRate / 100;
  const exitCap = inputs.exitCapRate / 100;

  const cashFlows: number[] = [-purchasePrice];
  for (let year = 1; year <= holdPeriod; year++) {
    cashFlows.push(noiY1 * Math.pow(1 + growth, year - 1));
  }

  // Exit value: forward NOI (year holdPeriod+1) capitalized at exit cap rate,
  // added to the final held year's cash flow. Same convention as the Python
  // version — exit cap applied to forward NOI, not last-year NOI.
  const forwardNoi = noiY1 * Math.pow(1 + growth, holdPeriod);
  const exitValue = forwardNoi / exitCap;
  cashFlows[cashFlows.length - 1] += exitValue;

  const irr = calculateIrrBisection(cashFlows);
  const totalInflow = cashFlows.slice(1).reduce((a, b) => a + b, 0);
  const totalReturn = (totalInflow / purchasePrice - 1) * 100;

  return {
    irrPercentage: irr * 100,
    totalReturnPercentage: totalReturn,
    annualCashFlowYear1: noiY1,
    exitValue,
    cashFlows,
  };
}
