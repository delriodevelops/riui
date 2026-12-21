import { test } from "node:test";
import assert from "node:assert/strict";
import { agreementFor, calibrationReport, combineJudgements } from "@/lib/domain/visual-calibration";
import type { CalibrationObservation, VisualAuditJudge } from "@/lib/domain/types";

const judge = (model: string, checks: VisualAuditJudge["checks"], repair?: VisualAuditJudge["repair"]): VisualAuditJudge => ({
  provider: "fake", model, checks, repair,
});

test("three judges keep consensus, expose disagreement as unknown and only keep a consensus repair", () => {
  const a = judge("a", {
    identity: { status: "pass", evidence: "same face" },
    props: { status: "fail", evidence: "two suitcases" },
    light: { status: "pass", evidence: "warm left" },
  }, { fact: "props", target: "second suitcase", change: "remove it", protect: "cast" });
  const b = judge("b", {
    identity: { status: "pass", evidence: "same face" },
    props: { status: "fail", evidence: "duplicated suitcase" },
    light: { status: "fail", evidence: "night not afternoon" },
  }, { fact: "props", target: "suitcase", change: "remove duplicate", protect: "everything else" });
  const c = judge("c", {
    identity: { status: "pass", evidence: "face matches" },
    props: { status: "pass", evidence: "one suitcase" },
    light: { status: "pass", evidence: "late sun" },
  });
  const combined = combineJudgements([a, b, c]);
  assert.equal(combined.checks.identity?.status, "pass");
  assert.equal(combined.checks.props?.status, "fail");
  assert.equal(combined.checks.light?.status, "pass");
  assert.equal(combined.repair?.fact, "props");
  const agreement = agreementFor([a, b, c]);
  assert.equal(agreement.props?.consensus, "fail");
  assert.equal(agreement.props?.ratio, 0.67);

  const split = combineJudgements([
    judge("a", { props: { status: "fail", evidence: "two" } }, { fact: "props", target: "x", change: "y", protect: "z" }),
    judge("b", { props: { status: "pass", evidence: "one" } }),
  ]);
  assert.equal(split.checks.props?.status, "unknown");
  assert.deepEqual(split.disagreementFacts, ["props"]);
  assert.equal(split.repair, undefined);
});

test("calibration reports accuracy and Cohen kappa per model/fact and flags low support", () => {
  const entries: CalibrationObservation[] = [
    ["identity", "pass", "pass"], ["identity", "pass", "pass"], ["identity", "pass", "pass"],
    ["props", "fail", "pass"], ["props", "pass", "pass"],
  ].map(([fact, predicted, human], index) => ({
    id: "c" + index, generationId: "g1", model: "vision-a", fact: fact as CalibrationObservation["fact"],
    predicted: predicted as CalibrationObservation["predicted"], human: human as CalibrationObservation["human"],
    createdAt: "2026-12-19T00:00:00Z",
  }));
  const report = calibrationReport(entries);
  assert.equal(report.overall.n, 5);
  assert.equal(report.overall.accuracy, 0.8);
  assert.equal(report.overall.lowSupport, true);
  assert.equal(report.byModel["vision-a"].n, 5);
  assert.equal(report.byFact.identity.accuracy, 1);
  assert.equal(report.byFact.props.accuracy, 0.5);
  assert.ok(typeof report.overall.kappa === "number");
  assert.equal(calibrationReport([]).overall.accuracy, null);
});
