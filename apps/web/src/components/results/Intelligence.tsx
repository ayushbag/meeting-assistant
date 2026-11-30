import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@repo/ui';

import type { MeetingType } from '@/lib/meetings';
import type {
  ActionItem,
  Decision,
  DiscussionPoint,
  Evidence,
  ImportantMoment,
  IntelligenceFinding,
  IntelligencePayload,
  IntelligenceResult,
  Participant,
  Risk,
  SpecializedIntelligenceFields,
} from '@/lib/results';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
  return stringValue(record[key]) ?? undefined;
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function evidenceValue(value: unknown): Evidence | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const quote = stringValue(value.quote);

  if (!quote) {
    return undefined;
  }

  return {
    quote,
    ...(typeof value.sourceSegment === 'number' ? { sourceSegment: value.sourceSegment } : {}),
    ...(typeof value.verified === 'boolean' ? { verified: value.verified } : {}),
  };
}

function participantValue(value: unknown): Participant | null {
  if (!isRecord(value)) {
    return null;
  }

  const name = stringValue(value.name);
  return name ? { name, role: optionalString(value, 'role') } : null;
}

function momentValue(value: unknown): ImportantMoment | null {
  if (!isRecord(value)) {
    return null;
  }

  const summary = stringValue(value.summary);
  if (!summary) {
    return null;
  }

  return {
    summary,
    timestamp: optionalString(value, 'timestamp'),
    evidence: evidenceValue(value.evidence),
  };
}

function actionItemValue(value: unknown): ActionItem | null {
  if (!isRecord(value)) {
    return null;
  }

  const task = stringValue(value.task);
  if (!task) {
    return null;
  }

  const importanceValue = value.importance;
  const importance =
    importanceValue === 'low' || importanceValue === 'medium' || importanceValue === 'high'
      ? importanceValue
      : undefined;

  return {
    task,
    owner: optionalString(value, 'owner'),
    deadline: optionalString(value, 'deadline'),
    timestamp: optionalString(value, 'timestamp'),
    importance,
    evidence: evidenceValue(value.evidence),
  };
}

function decisionValue(value: unknown): Decision | null {
  if (!isRecord(value)) {
    return null;
  }

  const decision = stringValue(value.decision);
  return decision
    ? { decision, owner: optionalString(value, 'owner'), evidence: evidenceValue(value.evidence) }
    : null;
}

function discussionPointValue(value: unknown): DiscussionPoint | null {
  if (!isRecord(value)) {
    return null;
  }

  const topic = stringValue(value.topic);
  const summary = stringValue(value.summary);
  return topic && summary
    ? { topic, summary, evidence: evidenceValue(value.evidence) }
    : null;
}

function riskValue(value: unknown): Risk | null {
  if (!isRecord(value)) {
    return null;
  }

  const risk = stringValue(value.risk);
  return risk
    ? { risk, impact: optionalString(value, 'impact'), evidence: evidenceValue(value.evidence) }
    : null;
}

function findingValue(value: unknown): IntelligenceFinding | null {
  if (!isRecord(value)) {
    return null;
  }

  const label = stringValue(value.label);
  if (!label) {
    return null;
  }

  const severityValue = value.severity;
  const assessmentValue = value.assessment;

  return {
    label,
    detail: optionalString(value, 'detail') ?? undefined,
    evidence: evidenceValue(value.evidence),
    ...(severityValue === 'low' || severityValue === 'medium' || severityValue === 'high'
      ? { severity: severityValue }
      : {}),
    ...(assessmentValue === 'positive' ||
    assessmentValue === 'negative' ||
    assessmentValue === 'neutral'
      ? { assessment: assessmentValue }
      : {}),
    response: optionalString(value, 'response') ?? undefined,
    category: optionalString(value, 'category') ?? undefined,
  };
}

function stringList(value: unknown): string[] {
  return arrayValue(value)
    .map((item) => stringValue(item))
    .filter((item): item is string => item !== null);
}

type SpecializedSection = {
  key: keyof SpecializedIntelligenceFields;
  title: string;
  kind: 'strings' | 'findings';
};

const SPECIALIZED_SECTIONS: Partial<Record<MeetingType, SpecializedSection[]>> = {
  LECTURE: [
    { key: 'learningObjectives', title: 'Learning objectives', kind: 'strings' },
    { key: 'concepts', title: 'Concepts', kind: 'findings' },
  ],
  STANDUP: [
    { key: 'completedWork', title: 'Completed work', kind: 'findings' },
    { key: 'currentWork', title: 'Current work', kind: 'findings' },
    { key: 'blockers', title: 'Blockers', kind: 'findings' },
  ],
  REVIEW: [
    { key: 'reviewedItems', title: 'Reviewed items', kind: 'findings' },
    { key: 'findings', title: 'Review findings', kind: 'findings' },
  ],
  SALES: [
    { key: 'customerNeeds', title: 'Customer needs', kind: 'findings' },
    { key: 'objections', title: 'Objections', kind: 'findings' },
    { key: 'nextSteps', title: 'Next steps', kind: 'strings' },
  ],
  INTERVIEW: [
    { key: 'candidateSignals', title: 'Candidate signals', kind: 'findings' },
    { key: 'roleRequirements', title: 'Role requirements', kind: 'strings' },
    { key: 'questionsAsked', title: 'Questions asked', kind: 'strings' },
  ],
  BRAINSTORM: [
    { key: 'ideas', title: 'Ideas', kind: 'findings' },
    { key: 'evaluations', title: 'Evaluations', kind: 'findings' },
    { key: 'selectedIdeas', title: 'Selected ideas', kind: 'strings' },
  ],
};

type NormalizedSpecializedSection = SpecializedSection & {
  strings: string[];
  findings: IntelligenceFinding[];
};

function normalizeSpecializedIntelligence(
  payload: IntelligencePayload | null,
  type: MeetingType | null,
): NormalizedSpecializedSection[] {
  if (!type || !payload) {
    return [];
  }

  const record: Record<string, unknown> = payload;
  const sections = SPECIALIZED_SECTIONS[type] ?? [];

  return sections
    .map((section) => ({
      ...section,
      strings: section.kind === 'strings' ? stringList(record[section.key]) : [],
      findings:
        section.kind === 'findings'
          ? arrayValue(record[section.key])
              .map(findingValue)
              .filter((item): item is IntelligenceFinding => item !== null)
          : [],
    }))
    .filter((section) => section.strings.length > 0 || section.findings.length > 0);
}

type NormalizedIntelligence = {
  keyTopics: string[];
  participants: Participant[];
  importantMoments: ImportantMoment[];
  openQuestions: string[];
  outcomes: string[];
  actionItems: ActionItem[];
  decisions: Decision[];
  discussionPoints: DiscussionPoint[];
  risks: Risk[];
};

function normalizeIntelligence(payload: IntelligencePayload | null): NormalizedIntelligence {
  const record: Record<string, unknown> = isRecord(payload) ? payload : {};

  return {
    keyTopics: stringList(record.keyTopics),
    participants: arrayValue(record.participants)
      .map(participantValue)
      .filter((item): item is Participant => item !== null),
    importantMoments: arrayValue(record.importantMoments)
      .map(momentValue)
      .filter((item): item is ImportantMoment => item !== null),
    openQuestions: stringList(record.openQuestions),
    outcomes: stringList(record.outcomes),
    actionItems: arrayValue(record.actionItems)
      .map(actionItemValue)
      .filter((item): item is ActionItem => item !== null),
    decisions: arrayValue(record.decisions)
      .map(decisionValue)
      .filter((item): item is Decision => item !== null),
    discussionPoints: arrayValue(record.discussionPoints)
      .map(discussionPointValue)
      .filter((item): item is DiscussionPoint => item !== null),
    risks: arrayValue(record.risks)
      .map(riskValue)
      .filter((item): item is Risk => item !== null),
  };
}

function EvidenceQuote({ evidence }: { evidence?: Evidence }) {
  if (!evidence?.quote) {
    return null;
  }

  return (
    <p className="mt-2 rounded-md bg-muted/40 px-2 py-1 text-xs text-muted-foreground">
      <span className="font-medium">Evidence:</span> “{evidence.quote}”
      {evidence.sourceSegment !== undefined ? ` · segment ${evidence.sourceSegment}` : ''}
      {evidence.verified === true ? ' · verified' : ''}
    </p>
  );
}

function Section({
  id,
  title,
  children,
  empty,
}: {
  id?: string;
  title: string;
  children: React.ReactNode;
  empty?: boolean;
}) {
  return (
    <section id={id} className="scroll-mt-6 space-y-2 rounded-md border border-border p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {empty ? <p className="text-sm text-muted-foreground">None recorded.</p> : children}
    </section>
  );
}

type IntelligenceProps = {
  data?: IntelligenceResult;
  isLoading?: boolean;
  error?: string | null;
};

export function Intelligence({ data, isLoading = false, error }: IntelligenceProps) {
  const normalized = normalizeIntelligence(data?.payload ?? null);
  const specializedSections = normalizeSpecializedIntelligence(
    data?.payload ?? null,
    data?.type ?? null,
  );
  const hasBusinessFields =
    normalized.decisions.length > 0 ||
    normalized.discussionPoints.length > 0 ||
    normalized.risks.length > 0;

  return (
    <Card id="intelligence" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>Intelligence</CardTitle>
        <CardDescription>
          {data
            ? [
                data.type ?? 'UNCLASSIFIED',
                data.confidence !== null
                  ? `${Math.round(data.confidence * 100)}% confidence`
                  : null,
                data.status,
                data.promptVersion,
              ]
                .filter(Boolean)
                .join(' · ')
            : 'Structured findings with transcript evidence'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading intelligence...</p>
        ) : null}

        {error ? (
          <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            {error}
          </p>
        ) : null}

        {data?.status === 'FAILED' && data.error ? (
          <p className="whitespace-pre-line rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {data.error}
          </p>
        ) : null}

        {!isLoading && !error && data ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Section id="intelligence-key_topic" title="Key topics" empty={normalized.keyTopics.length === 0}>
              <ul className="ml-5 list-disc space-y-1 text-sm">
                {normalized.keyTopics.map((topic, index) => (
                  <li key={`${index}-${topic}`}>{topic}</li>
                ))}
              </ul>
            </Section>

            <Section title="Participants" empty={normalized.participants.length === 0}>
              <ul className="space-y-1 text-sm">
                {normalized.participants.map((participant, index) => (
                  <li key={`${index}-${participant.name}`}>
                    <span className="font-medium">{participant.name}</span>
                    {participant.role ? (
                      <span className="text-muted-foreground"> · {participant.role}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Section>

            <Section id="intelligence-outcome" title="Outcomes" empty={normalized.outcomes.length === 0}>
              <ul className="ml-5 list-disc space-y-1 text-sm">
                {normalized.outcomes.map((outcome, index) => (
                  <li key={`${index}-${outcome}`}>{outcome}</li>
                ))}
              </ul>
            </Section>

            <Section id="intelligence-open_question" title="Open questions" empty={normalized.openQuestions.length === 0}>
              <ul className="ml-5 list-disc space-y-1 text-sm">
                {normalized.openQuestions.map((question, index) => (
                  <li key={`${index}-${question}`}>{question}</li>
                ))}
              </ul>
            </Section>

            <Section id="intelligence-important_moment" title="Important moments" empty={normalized.importantMoments.length === 0}>
              <ul className="space-y-3 text-sm">
                {normalized.importantMoments.map((moment, index) => (
                  <li key={`${index}-${moment.summary}`}>
                    <p>
                      {moment.timestamp ? (
                        <span className="mr-2 font-mono text-xs text-muted-foreground">
                          {moment.timestamp}
                        </span>
                      ) : null}
                      {moment.summary}
                    </p>
                    <EvidenceQuote evidence={moment.evidence} />
                  </li>
                ))}
              </ul>
            </Section>

            <Section id="intelligence-action_item" title="Action items" empty={normalized.actionItems.length === 0}>
              <ul className="space-y-3 text-sm">
                {normalized.actionItems.map((item, index) => (
                  <li key={`${index}-${item.task}`}>
                    <p className="font-medium">{item.task}</p>
                    <p className="text-xs text-muted-foreground">
                      {[item.owner && `Owner: ${item.owner}`, item.deadline, item.timestamp, item.importance]
                        .filter(Boolean)
                        .join(' · ') || 'No metadata recorded'}
                    </p>
                    <EvidenceQuote evidence={item.evidence} />
                  </li>
                ))}
              </ul>
            </Section>

            {data.type === 'BUSINESS' || hasBusinessFields ? (
              <>
                <Section id="intelligence-decision" title="Decisions" empty={normalized.decisions.length === 0}>
                  <ul className="space-y-3 text-sm">
                    {normalized.decisions.map((decision, index) => (
                      <li key={`${index}-${decision.decision}`}>
                        <p>
                          {decision.decision}
                          {decision.owner ? (
                            <span className="text-muted-foreground"> · {decision.owner}</span>
                          ) : null}
                        </p>
                        <EvidenceQuote evidence={decision.evidence} />
                      </li>
                    ))}
                  </ul>
                </Section>

                <Section id="intelligence-risk" title="Risks" empty={normalized.risks.length === 0}>
                  <ul className="space-y-3 text-sm">
                    {normalized.risks.map((risk, index) => (
                      <li key={`${index}-${risk.risk}`}>
                        <p>{risk.risk}</p>
                        {risk.impact ? (
                          <p className="text-xs text-muted-foreground">Impact: {risk.impact}</p>
                        ) : null}
                        <EvidenceQuote evidence={risk.evidence} />
                      </li>
                    ))}
                  </ul>
                </Section>

                <Section
                  id="intelligence-discussion_point"
                  title="Discussion points"
                  empty={normalized.discussionPoints.length === 0}
                >
                  <ul className="space-y-3 text-sm">
                    {normalized.discussionPoints.map((point, index) => (
                      <li key={`${index}-${point.topic}`}>
                        <p className="font-medium">{point.topic}</p>
                        <p className="text-muted-foreground">{point.summary}</p>
                        <EvidenceQuote evidence={point.evidence} />
                      </li>
                    ))}
                  </ul>
                </Section>
              </>
            ) : null}

            {specializedSections.map((section) => (
              <Section
                key={section.key}
                id={`intelligence-${section.key}`}
                title={section.title}
                empty={section.strings.length === 0 && section.findings.length === 0}
              >
                {section.strings.length > 0 ? (
                  <ul className="ml-5 list-disc space-y-1 text-sm">
                    {section.strings.map((item, index) => (
                      <li key={`${index}-${item}`}>{item}</li>
                    ))}
                  </ul>
                ) : null}

                {section.findings.length > 0 ? (
                  <ul className="space-y-3 text-sm">
                    {section.findings.map((finding, index) => {
                      const metadata = [
                        finding.category ? `Category: ${finding.category}` : null,
                        finding.severity ? `Severity: ${finding.severity}` : null,
                        finding.assessment ? `Assessment: ${finding.assessment}` : null,
                        finding.response ? `Response: ${finding.response}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <li key={`${index}-${finding.label}`}>
                          <p className="font-medium">{finding.label}</p>
                          {finding.detail ? (
                            <p className="text-muted-foreground">{finding.detail}</p>
                          ) : null}
                          {metadata ? (
                            <p className="text-xs text-muted-foreground">{metadata}</p>
                          ) : null}
                          <EvidenceQuote evidence={finding.evidence} />
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </Section>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
