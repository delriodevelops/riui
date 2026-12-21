/** Small inline provider marks so providers/models are recognizable at a glance. */

const normalize = (id: string) => id.trim().toLowerCase();

function Glyph({ id, size }: { id: string; size: number }) {
  const key = normalize(id);
  switch (key) {
    case "anthropic":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <g stroke="#D97757" strokeWidth="2" strokeLinecap="round">
            <path d="M10 2.2v5.4M10 12.4v5.4M2.2 10h5.4M12.4 10h5.4M4.5 4.5l3.8 3.8M11.7 11.7l3.8 3.8M15.5 4.5l-3.8 3.8M8.3 11.7l-3.8 3.8" />
          </g>
        </svg>
      );
    case "openai":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <path d="M10 2.2 16.8 6.1v7.8L10 17.8 3.2 13.9V6.1z" fill="none" stroke="#10A37F" strokeWidth="1.9" strokeLinejoin="round" />
          <circle cx="10" cy="10" r="2.3" fill="#10A37F" />
        </svg>
      );
    case "gemini":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <path d="M10 1.8c.8 4.8 2.6 6.6 7.4 7.4-4.8.8-6.6 2.6-7.4 7.4-.8-4.8-2.6-6.6-7.4-7.4 4.8-.8 6.6-2.6 7.4-7.4z" fill="#4E8DF5" />
          <circle cx="15.4" cy="14.6" r="2.1" fill="#F59E0B" />
        </svg>
      );
    case "openrouter":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <g fill="none" stroke="#334155" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 5h3.2l4 5h6.6M13.6 7.3 16.3 10l-2.7 2.7M2.5 15h3.2l3-3.8" />
          </g>
        </svg>
      );
    case "opencode":
    case "opencode-go": {
      const accent = key === "opencode-go" ? "#22C55E" : "#E5E7EB";
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2" y="3" width="16" height="14" rx="4" fill="#111827" />
          <path d="m6.2 7.2 3 2.8-3 2.8M10.8 12.8h3.4" fill="none" stroke={accent} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    }
    case "groq":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <path d="M11.8 1.8 4.2 11h4.6l-.9 7.2L16 8.8h-4.8z" fill="#F55036" />
        </svg>
      );
    case "mistral":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2" y="4" width="4" height="4" fill="#FFD800" />
          <rect x="6" y="6" width="4" height="4" fill="#FA520F" />
          <rect x="10" y="6" width="4" height="4" fill="#FF9A00" />
          <rect x="14" y="4" width="4" height="4" fill="#FFD800" />
          <rect x="4" y="10" width="4" height="4" fill="#FA520F" />
          <rect x="12" y="10" width="4" height="4" fill="#FA520F" />
          <rect x="8" y="13" width="4" height="3" fill="#B91C1C" />
        </svg>
      );
    case "deepseek":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <path d="M2.6 12.4c2.7 3.4 8 3.9 11.6 1.3 1.9-1.3 2.7-3.5 2.2-5.6-1.8.9-3.3.3-4.2-1.2-1.4 1.5-3.4 1.7-5.1.6-1.7-1.1-3.5-.4-4.3 1.4 1 .1 1.7.8 2 1.7z" fill="#4D6BFE" />
          <circle cx="12.8" cy="9.2" r="1.1" fill="#fff" />
          <circle cx="13.1" cy="9.2" r="0.55" fill="#1E3A8A" />
        </svg>
      );
    case "xai":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <path d="M4 4l12 12M16 4 4 16" fill="none" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case "together":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="7.4" cy="10" r="4.4" fill="#5B6CFF" fillOpacity="0.9" />
          <circle cx="12.6" cy="10" r="4.4" fill="#8B5CF6" fillOpacity="0.78" />
        </svg>
      );
    case "ollama":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <path d="M4.6 16.5V9.8a5.4 5.4 0 0 1 10.8 0v6.7z" fill="#111827" />
          <path d="M5.6 6.2 6.8 2l2 3.2M14.4 6.2 13.2 2l-2 3.2" fill="#111827" />
          <circle cx="8.2" cy="9.7" r="1.1" fill="#fff" />
          <circle cx="11.8" cy="9.7" r="1.1" fill="#fff" />
          <path d="M8.8 12.6h2.4" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case "lmstudio":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2.4" y="3.5" width="15.2" height="10" rx="2.5" fill="#7C3AED" />
          <path d="M6.5 16h7M10 13.5V16" stroke="#7C3AED" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M5.6 8.5h6.8M5.6 6.4h8.8" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" opacity="0.85" />
        </svg>
      );
    case "openai-compatible":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <g fill="none" stroke="#64748B" strokeWidth="1.8" strokeLinecap="round">
            <path d="M8.3 5.4 5.9 7.8a2.2 2.2 0 0 0 3.1 3.1l2.4-2.4M11.7 14.6l2.4-2.4a2.2 2.2 0 0 0-3.1-3.1l-2.4 2.4" />
          </g>
        </svg>
      );
    case "krea":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="8.2" fill="#111827" />
          <path d="M7.2 5.5v9M7.2 10.2l5.2-4.7M8.7 9.4l3.9 5.1" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "mock":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="7.6" fill="none" stroke="#94A3B8" strokeWidth="1.7" strokeDasharray="3 2.4" />
          <path d="M10 6.5v7M6.5 10h7" stroke="#94A3B8" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case "elevenlabs":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <rect x="2" y="2" width="16" height="16" rx="4" fill="#111827" />
          <rect x="6.2" y="5" width="2.1" height="10" rx="0.8" fill="#fff" />
          <rect x="9" y="7.2" width="2.1" height="5.6" rx="0.8" fill="#fff" />
          <rect x="11.8" y="5" width="2.1" height="10" rx="0.8" fill="#fff" />
        </svg>
      );
    default: {
      const letter = (key[0] ?? "?").toUpperCase();
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="8" fill="#E5E7EB" />
          <text x="10" y="13.4" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#475569" fontFamily="sans-serif">{letter}</text>
        </svg>
      );
    }
  }
}

export function ProviderIcon({ id, size = 16, className }: { id: string; size?: number; className?: string }) {
  return <span className={className ? `provider-icon ${className}` : "provider-icon"} style={{ width: size, height: size }}><Glyph id={id} size={size} /></span>;
}
