/**
 * Pure temporal continuity checks. ffmpeg supplies duration, scene cuts, audio
 * loudness and sampled frame statistics; this module decides the report without
 * calling a model. A check is deterministic evidence, never an aesthetic score.
 */
import type { ReviewStatus, Shot, TemporalAudit, TemporalFact } from "./types";

export interface TemporalEvidence {
  durationS: number;
  expectedDurationS: number;
  expectedCutsS: number[];
  detectedCutsS: number[];
  audioPresent: boolean;
  audioSilent: boolean;
  meanVolumeDb?: number | null;
  dialogueLines: number;
  sampleLumas: number[];
}

export function expectedCutTimes(shot: Pick<Shot, "cuts">): number[] {
  if (!shot.cuts?.length) return [];
  const times: number[] = [];
  let total = 0;
  for (const cut of shot.cuts) total += cut.duration;
  let at = 0;
  for (let i = 0; i < shot.cuts.length - 1; i++) {
    at += shot.cuts[i].duration;
    times.push(Math.round(at * 100) / 100);
  }
  return times.filter((time) => time > 0 && time < total);
}

const status = (value: ReviewStatus, evidence: string) => ({ status: value, evidence });

export function evaluateTemporal(input: TemporalEvidence): {
  checks: Partial<Record<TemporalFact, { status: ReviewStatus; evidence: string }>>;
  cutDriftS: number[];
} {
  const checks: TemporalAudit["checks"] = {};
  const durationTolerance = Math.max(0.6, input.expectedDurationS * 0.1);
  const durationDelta = Math.abs(input.durationS - input.expectedDurationS);
  checks.duration = durationDelta <= durationTolerance
    ? status("pass", `Duración ${input.durationS.toFixed(2)} s frente a ${input.expectedDurationS.toFixed(2)} s esperados.`)
    : status("fail", `Duración ${input.durationS.toFixed(2)} s frente a ${input.expectedDurationS.toFixed(2)} s esperados (±${durationTolerance.toFixed(1)} s).`);

  const tolerance = 0.35;
  const cutDriftS = input.expectedCutsS.map((expected) => {
    const nearest = input.detectedCutsS.reduce((best, detected) =>
      Math.abs(detected - expected) < Math.abs(best - expected) ? detected : best, Infinity);
    return Number.isFinite(nearest) ? Math.round((nearest - expected) * 100) / 100 : NaN;
  });
  const finiteDrift = cutDriftS.filter((value) => Number.isFinite(value));
  if (!input.expectedCutsS.length) {
    checks.cuts = input.detectedCutsS.length
      ? status("unknown", `Sin cortes declarados, pero se detectan ${input.detectedCutsS.length} cambio(s) de escena. Revisa si es un corte accidental.`)
      : status("pass", "Plano continuo sin cortes detectados.");
  } else {
    const missing = cutDriftS.filter((value) => !Number.isFinite(value) || Math.abs(value) > tolerance).length;
    checks.cuts = missing === 0
      ? status("pass", `Cortes esperados ${input.expectedCutsS.map((v) => v.toFixed(2)).join(", ")} s; detectados ${input.detectedCutsS.map((v) => v.toFixed(2)).join(", ") || "ninguno"}; desvío ${finiteDrift.map((v) => (v >= 0 ? "+" : "") + v.toFixed(2)).join(", ")} s.`)
      : status("fail", `${missing} de ${input.expectedCutsS.length} cortes declarados no aparecen dentro de ±${tolerance} s. Detectados: ${input.detectedCutsS.map((v) => v.toFixed(2)).join(", ") || "ninguno"}.`);
  }

  if (input.dialogueLines > 0) {
    checks.dialogue = input.audioPresent && !input.audioSilent
      ? status("pass", `Hay pista de audio con señal para ${input.dialogueLines} línea(s) declarada(s); la sincronía labial sigue requiriendo revisión humana.`)
      : status("fail", `El plano declara ${input.dialogueLines} línea(s) de diálogo pero el clip no tiene audio audible.`);
  } else {
    checks.dialogue = status("pass", "Sin diálogo declarado.");
  }

  if (!input.audioPresent) {
    checks.audio = input.dialogueLines > 0
      ? status("fail", "El clip no tiene pista de audio.")
      : status("pass", "El clip no tiene pista de audio y el plano es silencioso.");
  } else if (input.audioSilent) {
    checks.audio = input.dialogueLines > 0
      ? status("fail", "La pista de audio está en silencio.")
      : status("pass", "Pista de audio en silencio; coherente con un plano sin diálogo.");
  } else {
    checks.audio = input.dialogueLines > 0
      ? status("pass", `Audio audible (${input.meanVolumeDb?.toFixed(1) ?? "?"} dB de media).`)
      : status("unknown", `El plano no declara diálogo pero el clip tiene audio audible (${input.meanVolumeDb?.toFixed(1) ?? "?"} dB). Revisa si hay voz o música no pedidas.`);
  }

  if (input.sampleLumas.length >= 2) {
    const spread = Math.max(...input.sampleLumas) - Math.min(...input.sampleLumas);
    checks.motion = spread < 0.35
      ? status("unknown", "Las muestras inicial, media y final tienen luminancia casi idéntica. Puede ser un plano fijo o un clip congelado; compruébalo a ojo.")
      : status("pass", `Las muestras cambian de luminancia (Δ${spread.toFixed(1)}), señal de movimiento o cambio de luz.`);
  } else {
    checks.motion = status("unknown", "No hubo suficientes muestras para evaluar movimiento.");
  }
  return { checks, cutDriftS };
}

export interface FrameStats { luma: number; r: number; g: number; b: number }

const distance = (a: number, b: number) => Math.abs(a - b);

/** Compare the last frame of one clip with the first frame of the next. Warnings, not proof. */
export function evaluateTransition(previous: FrameStats, next: FrameStats) {
  const lumaDiff = distance(previous.luma, next.luma);
  const rgbDiff = (distance(previous.r, next.r) + distance(previous.g, next.g) + distance(previous.b, next.b)) / 3;
  const issues: string[] = [];
  if (lumaDiff > 45) issues.push(`Salto brusco de luminancia entre planos (${lumaDiff.toFixed(0)}). Revisa luz u hora.`);
  if (rgbDiff > 55) issues.push(`Cambio fuerte de color entre planos (${rgbDiff.toFixed(0)}). Revisa el etalonaje o la luz.`);
  if (lumaDiff <= 45 && rgbDiff <= 55) issues.push("Diferencia global moderada; la continuidad de espacio y personajes requiere revisión humana.");
  return { lumaDiff: Math.round(lumaDiff * 10) / 10, rgbDiff: Math.round(rgbDiff * 10) / 10, issues };
}
