import { DS } from './engine.js';

export const RENT_DESCENT_CONVERGED_RATIO = 1.005;
export const RENT_DESCENT_DIVERGENCE_RMSE = 1e6;
export const RENT_VALIDATE_MAX_RATIO = 1.05;
export const CAMERA_OUTCOME_MIN_RECALL = 0.78;
export const CAMERA_BEST_MIN_RECALL = 0.8;
export const CAMERA_BEST_PRECISION_SHARE = 0.9;
const formatGBP = (v) => `£${Math.round(v).toLocaleString('en-GB')}`;

export function simulateRentDescent({ xs, ys, lr, a, b, steps = 200 }) {
  const best = DS.ols(xs, ys);
  const bestRmse = Math.sqrt(DS.mse(best.a, best.b, xs, ys));
  const history = [];
  let divergedAt = 0;
  for (let i = 0; i < steps; i++) {
    [a, b] = DS.gdStep(a, b, xs, ys, lr);
    const rmse = Math.sqrt(DS.mse(a, b, xs, ys));
    history.push({ a, b, rmse });
    if (!Number.isFinite(rmse) || rmse > RENT_DESCENT_DIVERGENCE_RMSE) {
      divergedAt = i + 1;
      break;
    }
  }
  return {
    a,
    b,
    bestRmse,
    divergedAt,
    history,
    rmse: history.at(-1)?.rmse ?? Math.sqrt(DS.mse(a, b, xs, ys)),
  };
}

const money = (v) => (v < 0 ? '−£' : '£') + Math.abs(Math.round(v)).toLocaleString('en-GB');

export function classifyRentDescent(result) {
  return result.divergedAt ? 2 : result.rmse < result.bestRmse * RENT_DESCENT_CONVERGED_RATIO ? 0 : 1;
}

export function rentDescentPrediction({ xs, ys, lr, startA, startB }) {
  const result = simulateRentDescent({ xs, ys, lr, a: startA, b: startB, steps: 200 });
  const answer = classifyRentDescent(result);
  const options = [
    'Reaches the best-fit line (error within 0.5% of it)',
    'Ends short of the best-fit line without blowing up',
    'Blows up: the error passes £1,000,000',
  ];
  const explanation = result.divergedAt
    ? `The error crossed £${RENT_DESCENT_DIVERGENCE_RMSE.toLocaleString('en-GB')} at step ${result.divergedAt}; repeated updates made the fit worse.`
    : `After ${result.history.length} steps, the error was £${result.rmse.toFixed(2)} against £${result.bestRmse.toFixed(2)} for the best-fit line. The widget calls it converged only when the error is under 0.5% above that line.`;
  return {
    answer,
    explanation,
    options,
    result,
    question: `With learning rate ${lr.toFixed(3)}, starting at a = ${money(startA)} and b = ${money(startB)} per km, what happens after 200 gradient steps?`,
  };
}

export function classifyRentValidation(testRmse, bestTestRmse) {
  return testRmse < bestTestRmse * RENT_VALIDATE_MAX_RATIO ? 0 : 1;
}

export function rentValidationPrediction({ xs, ys, vx, vy, tx, ty, degree, lambda, lambdas }) {
  const model = DS.polyRidge(xs, ys, degree, lambda);
  const validationRmse = DS.rmse(model.f, vx, vy);
  const testRmse = DS.rmse(model.f, tx, ty);
  let bestTestRmse = Infinity;
  for (let k = 1; k <= 10; k++) {
    for (const candidate of lambdas) {
      bestTestRmse = Math.min(bestTestRmse, DS.rmse(DS.polyRidge(xs, ys, k, candidate).f, tx, ty));
    }
  }
  const answer = classifyRentValidation(testRmse, bestTestRmse);
  const options = [
    'Within 5% of the best possible choice',
    'More than 5% worse',
  ];
  const ratio = testRmse / bestTestRmse;
  return {
    answer,
    explanation: `On the 300 held-out listings, this model's RMSE was £${testRmse.toFixed(2)}; the best choice was £${bestTestRmse.toFixed(2)} (${ratio.toFixed(4)}×). The widget's cutoff is 1.05× the best RMSE.`,
    options,
    testRmse,
    bestTestRmse,
    validationRmse,
    question: `Degree ${degree}, ridge penalty ${lambda === 0 ? 'none' : lambda}, validation RMSE ${formatGBP(validationRmse)}. On the 300 listings this model has not seen:`,
  };
}

export function classifyCameraThreshold(test, bestPrecision) {
  return test.rec < CAMERA_OUTCOME_MIN_RECALL ? 2 : test.prec >= bestPrecision * CAMERA_BEST_PRECISION_SHARE ? 0 : 1;
}

export function bestCameraPrecision(scores, labels) {
  let bestPrecision = 0;
  for (let threshold = 0.01; threshold < 1; threshold += 0.005) {
    const candidate = DS.confusion(scores, labels, threshold);
    if (candidate.rec >= CAMERA_BEST_MIN_RECALL) bestPrecision = Math.max(bestPrecision, candidate.prec);
  }
  return bestPrecision;
}

export function cameraThresholdPrediction({ threshold, validationScores, validationLabels, testScores, testLabels, bestPrecision }) {
  const validation = DS.confusion(validationScores, validationLabels, threshold);
  const test = DS.confusion(testScores, testLabels, threshold);
  bestPrecision ??= bestCameraPrecision(testScores, testLabels);
  const answer = classifyCameraThreshold(test, bestPrecision);
  const options = [
    'Test recall is at least 78%, and precision is at least 90% of the best achievable',
    'Test recall is at least 78%, but precision is below 90% of the best achievable',
    'Test recall is below 78%',
  ];
  return {
    answer,
    explanation: `The test month produced ${Fpercent(test.rec)} recall and ${Fpercent(test.prec)} precision. The best tested precision at 80% recall or higher was ${Fpercent(bestPrecision)}. The same 78% recall line used for scoring separates the last option from the first two.`,
    options,
    bestPrecision,
    test,
    validation,
    question: `At threshold ${threshold.toFixed(3)}, validation recall is ${Fpercent(validation.rec)} and precision is ${Fpercent(validation.prec)}. On the untouched test month:`,
  };
}

function Fpercent(v) {
  return `${(v * 100).toFixed(1)}%`;
}
