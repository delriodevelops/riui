/**
 * Provider contracts. A provider turns a fully compiled request into a job and
 * later into a downloadable result. It never composes prompts (that is
 * src/lib/prompting) and never touches the store.
 */

/** Any input file: image, audio or video. */
export interface InputImage {
  /** Local media id, for caching the uploaded URL. */
  mediaId: string;
  /** Absolute path on disk. */
  path: string;
  mime: string;
  /** Remote URL already known for this provider, if any. */
  remoteUrl?: string;
}

export interface ImageRequest {
  model: string;
  prompt: string;
  refs: InputImage[];
  aspect: string;
  seed?: number;
  /** Optional grayscale mask for localized edits, only sent to models with supportsMask. */
  mask?: InputImage;
}

export interface VideoRequest {
  model: string;
  prompt: string;
  startFrame?: InputImage;
  endFrame?: InputImage;
  refs: InputImage[];
  /** Reference audio (dialogue lines, voice clips), in @audio order. */
  refAudios: InputImage[];
  /** Reference video (voicesheet voice videos), in @video order. */
  refVideos: InputImage[];
  duration: number;
  aspect: string;
  resolution: string;
  draft: boolean;
  seed?: number;
  audio: boolean;
}

export type JobState =
  | { status: "queued" | "running"; progress?: number }
  | { status: "done"; url?: string; bytes?: Buffer; mime: string }
  | { status: "failed" | "cancelled"; error: string };

export interface SpeechRequest {
  model: string;
  text: string;
  voiceId?: string;
}

export interface SpeechResult {
  bytes: Buffer;
  mime: string;
}

/** Text-to-speech provider (character voices, dialogue lines). Synchronous. */
export interface ProviderBalance {
  unit: "usd" | "credits";
  remaining: number;
  limit?: number;
  resetsAt?: string;
  note?: string;
}

export interface VoiceProvider {
  id: string;
  label: string;
  available(): boolean;
  speak(req: SpeechRequest): Promise<SpeechResult>;
  /** What is left in the account, if the provider exposes it. Read-only and free. */
  balance?(): Promise<ProviderBalance>;
}

export interface SubmitResult {
  jobId: string;
  /** Remote URLs created while uploading inputs, to cache per media id. */
  uploaded: Record<string, string>;
}

export interface GenerationProvider {
  id: string;
  label: string;
  /** Whether it is configured (has its key) and can be used. */
  available(): boolean;
  submitImage(req: ImageRequest): Promise<SubmitResult>;
  submitVideo(req: VideoRequest): Promise<SubmitResult>;
  poll(jobId: string): Promise<JobState>;
  cancel?(jobId: string): Promise<void>;
  /** What is left in the account, if the provider exposes it. Read-only and free. */
  balance?(): Promise<ProviderBalance>;
}
