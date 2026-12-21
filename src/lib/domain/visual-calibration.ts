/**
 * Multi-judge aggregation and calibration against human labels.
 * Agreement is not accuracy: only paired human labels measure calibration, and
 * small samples are explicitly flagged instead of presented as benchmarks.
 */
import { REVIEW_FACTS, type AuditAgreement, type CalibrationObservation, type ReviewFact, type ReviewStatus, type VisualAudit, type VisualAuditJudge } from "./types";

const STATUSES: ReviewStatus[] = ["pass", "fail", "unknown", "not-visible"];

export function agreementFor(judges: Pick<VisualAuditJudge, "checks">[]): Partial<Record<ReviewFact, AuditAgreement>> {
  const result: Partial<Record<ReviewFact, AuditAgreement>> = {};
  for (const fact of REVIEW_FACTS) {
    const statuses: Partial<Record<ReviewStatus, number>> = {};
    let total = 0;
    for (const judge of judges) {
      const status = judge.checks[fact]?.status;
      if (!status) continue;
      statuses[status] = (statuses[status] ?? 0) + 1;
      total++;
    }
    if (!total) continue;
    let best: ReviewStatus | undefined;
    let bestCount = 0;
    let tie = false;
    for (const status of STATUSES) {
      const count = statuses[status] ?? 0;
      if (count > bestCount) { best = status; bestCount = count; tie = false; }
      else if (count === bestCount && count > 0) tie = true;
    }
    const consensus = !tie && bestCount / total >= 0.5 ? best : undefined;
    result[fact] = { ratio: consensus ? Math.round((bestCount / total) * 100) / 100 : 0, consensus, statuses };
  }
  return result;
}

export function combineJudgements(judges: VisualAuditJudge[]): Pick<VisualAudit, "checks" | "repair" | "agreement" | "disagreementFacts"> {
  const agreement = agreementFor(judges);
  const checks: VisualAudit["checks"] = {};
  const disagreementFacts: ReviewFact[] = [];
  for (const fact of REVIEW_FACTS) {
    const entry = agreement[fact];
    if (!entry) continue;
    if (!entry.consensus) {
      disagreementFacts.push(fact);
      const detail = judges.flatMap((judge) => {
        const check = judge.checks[fact];
        return check ? [`${judge.model}: ${check.status} — ${check.evidence}`] : [];
      }).join(" | ");
      checks[fact] = { status: "unknown", evidence: `Desacuerdo entre jueces. ${detail}`.slice(0, 1200) };
      continue;
    }
    const matching = judges.find((judge) => judge.checks[fact]?.status === entry.consensus) ?? judges[0];
    checks[fact] = { status: entry.consensus, evidence: matching.checks[fact]?.evidence ?? "Sin evidencia." };
  }
  const repair = disagreementFacts.length === 0
    ? judges.find((judge) => judge.repair && checks[judge.repair.fact]?.status === "fail")?.repair
    : undefined;
  return { checks, repair, agreement, disagreementFacts };
}

export interface CalibrationGroup {
  n: number;
  accuracy: number | null;
  kappa: number | null;
  confusion: Record<string, Partial<Record<string, number>>>;
  lowSupport: boolean;
}

function group(observations: CalibrationObservation[]): CalibrationGroup {
  const n = observations.length;
  if (!n) return { n: 0, accuracy: null, kappa: null, confusion: {}, lowSupport: true };
  const confusion: Record<string, Partial<Record<string, number>>> = {};
  let correct = 0;
  const predictedCounts: Record<string, number> = {};
  const humanCounts: Record<string, number> = {};
  for (const entry of observations) {
    (confusion[entry.human] ??= {})[entry.predicted] = ((confusion[entry.human]?.[entry.predicted] ?? 0) + 1);
    if (entry.human === entry.predicted) correct++;
    predictedCounts[entry.predicted] = (predictedCounts[entry.predicted] ?? 0) + 1;
    humanCounts[entry.human] = (humanCounts[entry.human] ?? 0) + 1;
  }
  const po = correct / n;
  let pe = 0;
  for (const status of STATUSES) pe += ((predictedCounts[status] ?? 0) / n) * ((humanCounts[status] ?? 0) / n);
  const kappa = pe >= 1 ? (po >= 1 ? 1 : 0) : Math.round(((po - pe) / (1 - pe)) * 1000) / 1000;
  return { n, accuracy: Math.round(po * 1000) / 1000, kappa, confusion, lowSupport: n < 10 };
}

export function calibrationReport(observations: CalibrationObservation[]) {
  const byModel: Record<string, CalibrationGroup> = {};
  const byFact: Record<string, CalibrationGroup> = {};
  for (const model of new Set(observations.map((entry) => entry.model))) {
    byModel[model] = group(observations.filter((entry) => entry.model === model));
  }
  for (const fact of REVIEW_FACTS) {
    const subset = observations.filter((entry) => entry.fact === fact);
    if (subset.length) byFact[fact] = group(subset);
  }
  return {
    overall: group(observations),
    byModel,
    byFact,
    note: "Kappa mide acuerdo con etiquetas humanas; con menos de 10 pares por grupo es solo una señal exploratoria.",
  };
}
