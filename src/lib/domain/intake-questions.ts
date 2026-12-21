import type { AssistantAction } from "./assistant-actions";
import type { IntakeReport } from "./types";

export const intakeQuestionPrefix = (question: string) => `Sobre «${question}»:`;

/** Match the entire question, including any nested quotes. Undo reopens it. */
export function pendingIntake(report: IntakeReport | undefined, actions: readonly Pick<AssistantAction, "createdAt" | "request" | "status" | "undoneBy">[] = []) {
  if (!report?.questions.length) return report;
  const questions = report.questions.filter(question => {
    const prefix = intakeQuestionPrefix(question);
    return !actions.some(action => action.status === "verified" && !action.undoneBy
      && Date.parse(action.createdAt) >= Date.parse(report.at)
      && action.request?.startsWith(prefix) && action.request.slice(prefix.length).trim());
  });
  return { ...report, questions };
}
