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
}

export type ChatMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface ChatRequest {
  system: string;
  messages: ChatMessage[];
  tools: ToolSpec[];
  maxTokens?: number;
}

export interface ChatResponse {
  content: string;
  toolCalls: ToolCall[];
}

export interface LLMProvider {
  id: string;
  label: string;
  defaultModel: string;
  available(): boolean;
  chat(req: ChatRequest, model?: string): Promise<ChatResponse>;
}
