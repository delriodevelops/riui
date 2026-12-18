/**
 * Language model contract. The assistant speaks this shape; each adapter
 * translates it to its vendor's API. Tool calling is part of the contract so
 * the assistant can read and edit the project with any model.
 */

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema for the arguments. */
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Opaque provider state that must travel back with the call (Gemini's thoughtSignature). */
  signature?: string;
}

/** An image shown to the model with a user message (base64, no data: prefix). */
export interface ChatImage {
  mime: string;
  data: string;
}

export type ChatMessage =
  | { role: "user"; content: string; images?: ChatImage[] }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface ChatRequest {
  system: string;
  messages: ChatMessage[];
  tools: ToolSpec[];
  maxTokens?: number;
  /** Force the model to answer by calling this tool (structured output). */
  toolChoice?: string;
}

export interface ChatResponse {
  content: string;
  toolCalls: ToolCall[];
}

export interface LLMModelInfo {
  id: string;
  label?: string;
}

export interface LLMProvider {
  id: string;
  label: string;
  /** The model used when none is passed: the one chosen in Ajustes, else the preset's. */
  defaultModel: string;
  available(): boolean;
  chat(req: ChatRequest, model?: string): Promise<ChatResponse>;
  /** The provider's own model list. */
  listModels(): Promise<LLMModelInfo[]>;
}
