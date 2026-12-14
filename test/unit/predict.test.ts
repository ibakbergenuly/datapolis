import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as casesModule from '../../src/legacy/cases.js';
import { DS } from '../../src/legacy/engine.js';
import {
  CAMERA_BEST_MIN_RECALL,
  CAMERA_BEST_PRECISION_SHARE,
  CAMERA_OUTCOME_MIN_RECALL,
  RENT_DESCENT_CONVERGED_RATIO,
  RENT_DESCENT_DIVERGENCE_RMSE,
  RENT_VALIDATE_MAX_RATIO,
  bestCameraPrecision,
  cameraThresholdPrediction,
  classifyCameraThreshold,
  classifyRentDescent,
  classifyRentValidation,
  rentDescentPrediction,
  rentValidationPrediction,
} from '../../src/legacy/predict.js';
import { Teach } from '../../src/legacy/teach.js';

type Point = [number, number];
type GeneratedCase<T> = { id: string; gen: (rng: ReturnType<typeof DS.rng>) => T };
type RentScenario = { train: Point[]; val: Point[]; test: Point[]; oi: number };
type CameraSplit = { sc: number[]; lb: number[] };
type CameraScenario = { val: CameraSplit; test: CameraSplit };
const cases = (casesModule as unknown as { CASES: Array<GeneratedCase<any>> }).CASES;
const rent = cases.find((c) => c.id === 'rent')! as GeneratedCase<RentScenario>;
const camera = cases.find((c) => c.id === 'camera')! as GeneratedCase<CameraScenario>;
const rentData = (seed: number) => {
  const s = rent.gen(DS.rng(seed));
  const points = s.train.filter((_, i) => i !== s.oi);
  return {
    s,
    xs: points.map((p) => p[0]),
    ys: points.map((p) => p[1]),
    vx: s.val.map((p) => p[0]),
    vy: s.val.map((p) => p[1]),
    tx: s.test.map((p) => p[0]),
    ty: s.test.map((p) => p[1]),
  };
};

test('rent descent bands match an independent raw-simulation grid', (t) => {
  const counts = [0, 0, 0];
  const rates = [0.004, 0.01, 0.03, 0.06, 0.1, 0.15, 0.2, 0.3, 0.45];
  for (let seed = 1; seed <= 20; seed++) {
    const { xs, ys } = rentData(seed);
    const best = DS.ols(xs, ys);
    const bestRmse = Math.sqrt(DS.mse(best.a, best.b, xs, ys));
    for (const lr of rates) {
      let a = 0, b = 0, expectedSteps = 0, expectedDiverged = false;
      for (let i = 0; i < 200; i++) {
        [a, b] = DS.gdStep(a, b, xs, ys, lr);
        expectedSteps++;
        const error = Math.sqrt(DS.mse(a, b, xs, ys));
        if (!Number.isFinite(error) || error > RENT_DESCENT_DIVERGENCE_RMSE) {
          expectedDiverged = true;
          break;
        }
      }
      const expected = expectedDiverged ? 2 : Math.sqrt(DS.mse(a, b, xs, ys)) < bestRmse * RENT_DESCENT_CONVERGED_RATIO ? 0 : 1;
      const prediction = rentDescentPrediction({ xs, ys, lr, startA: 0, startB: 0 });
      const result = prediction.result;
      assert.equal(result.history.length, expectedSteps);
      assert.equal(result.a, a);
      assert.equal(result.b, b);
      assert.equal(prediction.answer, expected);
      counts[expected]++;
    }
  }
  assert.ok(counts.filter(Boolean).length >= 2);
  t.diagnostic(`Rent descent grid (180 runs; within 0.5% / short without blowing up / passes £1,000,000): ${counts.join(' / ')}`);
});

test('rent descent quotes the current start and uses the strict convergence boundary', () => {
  const prediction = rentDescentPrediction({
    xs: [0, 1], ys: [0, 1],
    lr: 0.158, startA: 1543.48293, startB: -173.48293,
  });
  assert.deepEqual(prediction.options, [
    'Reaches the best-fit line (error within 0.5% of it)',
    'Ends short of the best-fit line without blowing up',
    'Blows up: the error passes £1,000,000',
  ]);
  assert.match(prediction.question, /learning rate 0\.158, starting at a = £1,543 and b = −£173 per km/);
  assert.doesNotMatch(prediction.question.split('starting at ')[1], /\d+\.\d{3,}/);
  assert.equal(classifyRentDescent({ divergedAt: 0, rmse: 100.49, bestRmse: 100 }), 0);
  assert.equal(classifyRentDescent({ divergedAt: 0, rmse: 100.5, bestRmse: 100 }), 1);
});

test('rent validation bands match an independent held-out simulation grid', (t) => {
  const counts = [0, 0];
  const degrees = [1, 3, 6, 10], lambdas = [0, 0.001, 0.1, 1];
  const allLambdas = [0, 1e-4, 1e-3, 1e-2, 0.1, 1];
  for (let seed = 101; seed < 126; seed++) {
    const { xs, ys, vx, vy, tx, ty } = rentData(seed);
    let best = Infinity;
    for (let degree = 1; degree <= 10; degree++) {
      for (const lambda of allLambdas) {
        best = Math.min(best, DS.rmse(DS.polyRidge(xs, ys, degree, lambda).f, tx, ty));
      }
    }
    for (const degree of degrees) {
      for (const lambda of lambdas) {
        const val = DS.rmse(DS.polyRidge(xs, ys, degree, lambda).f, vx, vy);
        const mine = DS.rmse(DS.polyRidge(xs, ys, degree, lambda).f, tx, ty);
        const expected = mine < best * RENT_VALIDATE_MAX_RATIO ? 0 : 1;
        const prediction = rentValidationPrediction({
          xs, ys, vx, vy, tx, ty, degree, lambda, lambdas: allLambdas,
        });
        assert.equal(prediction.validationRmse, val);
        assert.equal(prediction.testRmse, mine);
        assert.equal(prediction.bestTestRmse, best);
        assert.equal(prediction.answer, expected);
        assert.match(prediction.question, new RegExp(`Degree ${degree}, ridge penalty`));
        counts[expected]++;
      }
    }
  }
  assert.ok(counts.filter(Boolean).length >= 2);
  t.diagnostic(`Rent validation grid (400 runs; within 5% / more than 5% worse): ${counts.join(' / ')}`);
});

test('rent validation uses the widget’s strict 5% boundary', () => {
  assert.equal(classifyRentValidation(104.99, 100), 0);
  assert.equal(classifyRentValidation(105, 100), 1);
});

test('camera threshold bands match an independent raw confusion-matrix grid', (t) => {
  const counts = [0, 0, 0];
  const thresholds = [0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.7];
  const params = {
    validationScores: [] as number[], validationLabels: [] as number[],
    testScores: [] as number[], testLabels: [] as number[],
    bestPrecision: undefined as number | undefined,
    threshold: 0,
  };
  for (let seed = 201; seed < 231; seed++) {
    const s = camera.gen(DS.rng(seed));
    let bestPrecision = 0;
    for (let i = 0; i < 198; i++) {
      const threshold = 0.01 + i * 0.005;
      const raw = DS.confusion(s.test.sc, s.test.lb, threshold);
      if (raw.rec >= CAMERA_BEST_MIN_RECALL) bestPrecision = Math.max(bestPrecision, raw.prec);
    }
    for (const threshold of thresholds) {
      const validation = DS.confusion(s.val.sc, s.val.lb, threshold);
      const testResult = DS.confusion(s.test.sc, s.test.lb, threshold);
      const expected = testResult.rec < CAMERA_OUTCOME_MIN_RECALL ? 2 : testResult.prec >= bestPrecision * CAMERA_BEST_PRECISION_SHARE ? 0 : 1;
      const predictionParams = {
        ...params,
        threshold,
        validationScores: s.val.sc, validationLabels: s.val.lb,
        testScores: s.test.sc, testLabels: s.test.lb,
      };
      predictionParams.bestPrecision = seed === 201 && threshold === thresholds[0] ? undefined : bestPrecision;
      const prediction = cameraThresholdPrediction(predictionParams);
      assert.equal(prediction.answer, expected);
      assert.deepEqual(prediction.validation, validation);
      assert.deepEqual(prediction.test, testResult);
      assert.match(prediction.question, new RegExp(`threshold ${threshold.toFixed(3)}`));
      counts[expected]++;
    }
    assert.equal(bestCameraPrecision(s.test.sc, s.test.lb), bestPrecision);
  }
  assert.ok(counts.filter(Boolean).length >= 2);
  t.diagnostic(`Camera threshold grid (300 runs; meets both / low precision / recall below 78%): ${counts.join(' / ')}`);
});

test('camera bands meet both thresholds at the boundary and split recall at 78%', () => {
  const precisionCutoff = 0.8 * CAMERA_BEST_PRECISION_SHARE;
  assert.equal(classifyCameraThreshold({ rec: 0.78, prec: precisionCutoff }, 0.8), 0);
  assert.equal(classifyCameraThreshold({ rec: 0.78, prec: precisionCutoff - 0.001 }, 0.8), 1);
  assert.equal(classifyCameraThreshold({ rec: 0.779, prec: 0.8 }, 0.8), 2);
});

test('Teach caps each widget at three calls within an attempt and reports cumulative calls', async () => {
  const teach = new Teach();
  const prediction = { answer: 0, options: ['right', 'wrong'], explanation: 'A reason.' };
  let shown = 0;
  for (let i = 0; i < 4; i++) await teach.ask('descent', prediction, async () => { shown++; return 0; });
  for (let i = 0; i < 2; i++) await teach.ask('threshold', prediction, async () => { shown++; return 1; });
  assert.equal(shown, 5);
  assert.equal(teach.line(), 'You called 3 of 5 outcomes.');

  const single = new Teach();
  await single.ask('descent', prediction, async () => 0);
  assert.equal(single.line(), 'You called 1 of 1 outcome.');
});
