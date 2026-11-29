export type TranscriptTurn = {
  id: string;
  timestamp?: string;
  speaker?: string;
  text: string;
};

const TIMESTAMP_SOURCE = String.raw`\[\d{1,2}:\d{2}(?::\d{2})?\]`;
const SPEAKER_SOURCE = String.raw`(?:Speaker|SPEAKER|Host|Guest|Participant|Person)(?:[\s_-]*[A-Za-z0-9]+)?`;

const TURN_MARKER = new RegExp(
  String.raw`(?<=^|\n|[.!?]\s+)(?<timestampBefore>${TIMESTAMP_SOURCE}\s*)?(?<speaker>${SPEAKER_SOURCE})(?:\s*[:.-]\s*(?<timestampAfter>${TIMESTAMP_SOURCE}\s*)?|\s*(?<timestampBeforeColon>${TIMESTAMP_SOURCE})\s*[:.-]\s*)`,
  'gi',
);

const cleanText = (value: string): string =>
  value
    .replace(/[ \t]*\n[ \t]*/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

const normalizeSpeaker = (value: string): string => {
  const speaker = value.trim().replace(/_/g, ' ').replace(/\s+/g, ' ');
  const numbered = /^speaker\s+(\d+)$/i.exec(speaker);

  return numbered ? `Speaker ${Number.parseInt(numbered[1] ?? '0', 10)}` : speaker;
};

/**
 * Parses transcript text into speaker turns. Provider output is not consistent:
 * some transcripts put the timestamp first, others put the speaker first, and
 * some emit every turn on a single line.
 */
export function parseTranscript(content?: string | null): TranscriptTurn[] {
  const source = (content ?? '').replace(/\r\n?/g, '\n').trim();
  if (!source) return [];

  const matches = Array.from(source.matchAll(TURN_MARKER));
  if (matches.length === 0) {
    return source
      .split('\n')
      .map((line, index) => ({ id: `line-${index}`, text: cleanText(line) }))
      .filter((turn) => turn.text.length > 0);
  }

  const turns: TranscriptTurn[] = [];
  const firstMatchStart = matches[0]?.index ?? 0;
  const preamble = cleanText(source.slice(0, firstMatchStart));

  if (preamble) {
    turns.push({ id: 'preamble', text: preamble });
  }

  matches.forEach((match, index) => {
    const start = match.index ?? 0;
    const end = matches[index + 1]?.index ?? source.length;
    const text = cleanText(source.slice(start, end).slice(match[0].length));
    if (!text) return;

    const groups = match.groups ?? {};
    const timestamp =
      groups['timestampBefore']?.trim() ||
      groups['timestampAfter']?.trim() ||
      groups['timestampBeforeColon']?.trim() ||
      undefined;

    turns.push({
      id: `turn-${index}`,
      timestamp,
      speaker: normalizeSpeaker(groups['speaker'] ?? ''),
      text,
    });
  });

  return turns;
}
