export const SPEECH_PROMPT_VERSION = 'speech-transcribe-v2';

export const TRANSCRIBE_PROMPT = `
You are a professional transcription service. Transcribe the provided audio verbatim.
- Preserve the original wording exactly. Do not summarize, paraphrase, or clean up speech.
- Emit one line per speaker turn in exactly this format: [MM:SS] Speaker 1: <verbatim words>
- Use "Speaker 1", "Speaker 2", etc. when speakers are distinguishable. Keep labels
  consistent for the same speaker throughout the recording.
- Do not use bullets, headings, markdown, or blank lines. Every line must start with
  a timestamp and speaker label.
- Mark unintelligible audio as [inaudible].
- ALWAYS transcribe in the Latin alphabet (romanized script). For Hindi and any other
  Indic languages, write the words in romanized Latin script exactly as they sound
  (e.g. "Namaste, aap kaise hain?"). NEVER use Devanagari or any other native script.
`.trim();

export const promptForRequest = (suffix?: string): string =>
    suffix ? `${TRANSCRIBE_PROMPT}\n${suffix}` : TRANSCRIBE_PROMPT;

export const formatPromptTimestamp = (seconds: number): string => {
    const total = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(total / 60);
    const remaining = total % 60;
    return `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
};
