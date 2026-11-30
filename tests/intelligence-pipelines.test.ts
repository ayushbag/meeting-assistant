import { describe, expect, test } from 'vitest';

import type { MeetingClassification } from '../apps/worker/src/services/intelligence/classifier.js';
import { pipelineForType, routeMeeting } from '../apps/worker/src/services/intelligence/router.js';
import { businessPromptVersion } from '../apps/worker/src/services/intelligence/prompts/business/v1.js';
import { genericPromptVersion } from '../apps/worker/src/services/intelligence/prompts/generic/v1.js';
import { lecturePromptVersion } from '../apps/worker/src/services/intelligence/prompts/lecture/v1.js';
import { standupPromptVersion } from '../apps/worker/src/services/intelligence/prompts/standup/v1.js';
import { reviewPromptVersion } from '../apps/worker/src/services/intelligence/prompts/review/v1.js';
import { salesPromptVersion } from '../apps/worker/src/services/intelligence/prompts/sales/v1.js';
import { interviewPromptVersion } from '../apps/worker/src/services/intelligence/prompts/interview/v1.js';
import { brainstormPromptVersion } from '../apps/worker/src/services/intelligence/prompts/brainstorm/v1.js';
import { genericIntelligenceSchema } from '../apps/worker/src/services/intelligence/schemas/generic.js';
import { lectureIntelligenceSchema } from '../apps/worker/src/services/intelligence/schemas/lecture.js';
import { standupIntelligenceSchema } from '../apps/worker/src/services/intelligence/schemas/standup.js';
import { reviewIntelligenceSchema } from '../apps/worker/src/services/intelligence/schemas/review.js';
import { salesIntelligenceSchema } from '../apps/worker/src/services/intelligence/schemas/sales.js';
import { interviewIntelligenceSchema } from '../apps/worker/src/services/intelligence/schemas/interview.js';
import { brainstormIntelligenceSchema } from '../apps/worker/src/services/intelligence/schemas/brainstorm.js';

const classification = (
    meetingType: MeetingClassification['meetingType'],
    confidence: number,
): MeetingClassification => ({
    meetingType,
    confidence,
    goal: 'Fixture goal',
    language: 'en',
});

const tidy = (value: string) => value.trim();

describe('meeting-type intelligence pipelines', () => {
    test('routes high-confidence lecture meetings to the lecture pipeline', () => {
        const transcript = tidy(`
            Professor: Today we will learn photosynthesis. Plants convert light into chemical energy.
            Student: Is chlorophyll required?
            Professor: Yes, chlorophyll absorbs the light that drives the process.
        `);

        const pipeline = routeMeeting(classification('lecture', 0.9));
        const prompt = pipeline.prompt(transcript);

        expect(pipeline.meetingType).toBe('lecture');
        expect(pipeline.promptVersion).toBe(lecturePromptVersion);
        expect(pipeline.schema).toBe(lectureIntelligenceSchema);
        expect(prompt).toContain(transcript);
        expect(prompt).toContain('learningObjectives');
        expect(prompt).toContain('concepts');
    });

    test('falls back to generic when lecture confidence is low', () => {
        const pipeline = routeMeeting(classification('lecture', 0.4));

        expect(pipeline.meetingType).toBe('other');
        expect(pipeline.promptVersion).toBe(genericPromptVersion);
        expect(pipeline.schema).toBe(genericIntelligenceSchema);
    });

    test('validates a lecture fixture with type-specific fields', () => {
        const result = lectureIntelligenceSchema.parse({
            keyTopics: ['photosynthesis'],
            participants: [{ name: 'Professor' }, { name: 'Student' }],
            importantMoments: [],
            openQuestions: ['Is chlorophyll required?'],
            outcomes: ['Plants convert light into chemical energy.'],
            actionItems: [],
            learningObjectives: ['Explain how plants convert light into chemical energy.'],
            concepts: [
                {
                    label: 'Photosynthesis',
                    detail: 'Plants convert light into chemical energy.',
                    evidence: {
                        quote: 'Plants convert light into chemical energy.',
                    },
                },
            ],
        });

        expect(result.learningObjectives).toHaveLength(1);
        expect(result.concepts[0]?.evidence?.quote).toBe('Plants convert light into chemical energy.');
    });

    test('routes high-confidence standup meetings to the standup pipeline', () => {
        const transcript = tidy(`
            Speaker 1: Yesterday I finished the billing fix.
            Speaker 2: Today I am reviewing the deploy checklist.
            Speaker 1: Any blockers?
            Speaker 2: No blockers from my side.
        `);

        const pipeline = routeMeeting(classification('standup', 0.9));
        const prompt = pipeline.prompt(transcript);

        expect(pipeline.meetingType).toBe('standup');
        expect(pipeline.promptVersion).toBe(standupPromptVersion);
        expect(pipeline.schema).toBe(standupIntelligenceSchema);
        expect(prompt).toContain(transcript);
        expect(prompt).toContain('completedWork');
        expect(prompt).toContain('blockers');
    });

    test('validates a standup fixture with type-specific fields', () => {
        const result = standupIntelligenceSchema.parse({
            keyTopics: ['billing fix', 'deploy checklist'],
            participants: [{ name: 'Speaker 1' }, { name: 'Speaker 2' }],
            importantMoments: [],
            openQuestions: [],
            outcomes: ['No blockers were reported.'],
            actionItems: [],
            completedWork: [
                { label: 'Billing fix', evidence: { quote: 'Yesterday I finished the billing fix.' } },
            ],
            currentWork: [
                {
                    label: 'Deploy checklist review',
                    evidence: { quote: 'Today I am reviewing the deploy checklist.' },
                },
            ],
            blockers: [],
        });

        expect(result.completedWork).toHaveLength(1);
        expect(result.blockers).toEqual([]);
    });

    test('routes high-confidence review meetings to the review pipeline', () => {
        const transcript = tidy(`
            Reviewer: We are reviewing the upload component.
            Author: The retry branch is still hard to follow.
            Reviewer: Please split it out. This is a high priority issue.
        `);

        const pipeline = routeMeeting(classification('review', 0.9));
        const prompt = pipeline.prompt(transcript);

        expect(pipeline.meetingType).toBe('review');
        expect(pipeline.promptVersion).toBe(reviewPromptVersion);
        expect(pipeline.schema).toBe(reviewIntelligenceSchema);
        expect(prompt).toContain(transcript);
        expect(prompt).toContain('reviewedItems');
        expect(prompt).toContain('findings');
    });

    test('validates a review fixture with type-specific fields', () => {
        const result = reviewIntelligenceSchema.parse({
            keyTopics: ['upload component'],
            participants: [{ name: 'Reviewer' }, { name: 'Author' }],
            importantMoments: [],
            openQuestions: [],
            outcomes: ['Split out the retry branch.'],
            actionItems: [],
            reviewedItems: [
                { label: 'Upload component', evidence: { quote: 'We are reviewing the upload component.' } },
            ],
            findings: [
                {
                    label: 'Retry branch is hard to follow',
                    detail: 'Please split it out.',
                    severity: 'high',
                    evidence: { quote: 'The retry branch is still hard to follow.' },
                },
            ],
        });

        expect(result.reviewedItems).toHaveLength(1);
        expect(result.findings[0]?.severity).toBe('high');
    });

    test('routes high-confidence sales meetings to the sales pipeline', () => {
        const transcript = tidy(`
            Seller: What are you hoping to improve this quarter?
            Customer: We need faster onboarding for new analysts.
            Seller: Our guided setup can handle that.
            Customer: I am worried about migration time.
            Seller: We can run a pilot before the full migration.
        `);

        const pipeline = routeMeeting(classification('sales', 0.9));
        const prompt = pipeline.prompt(transcript);

        expect(pipeline.meetingType).toBe('sales');
        expect(pipeline.promptVersion).toBe(salesPromptVersion);
        expect(pipeline.schema).toBe(salesIntelligenceSchema);
        expect(prompt).toContain(transcript);
        expect(prompt).toContain('customerNeeds');
        expect(prompt).toContain('objections');
    });

    test('validates a sales fixture with type-specific fields', () => {
        const result = salesIntelligenceSchema.parse({
            keyTopics: ['onboarding', 'migration'],
            participants: [{ name: 'Seller' }, { name: 'Customer' }],
            importantMoments: [],
            openQuestions: [],
            outcomes: ['Run a pilot before full migration.'],
            actionItems: [],
            customerNeeds: [
                {
                    label: 'Faster onboarding',
                    evidence: { quote: 'We need faster onboarding for new analysts.' },
                },
            ],
            objections: [
                {
                    label: 'Migration time concern',
                    response: 'Run a pilot before the full migration.',
                    evidence: { quote: 'I am worried about migration time.' },
                },
            ],
            nextSteps: ['Run a pilot before the full migration.'],
        });

        expect(result.customerNeeds).toHaveLength(1);
        expect(result.objections[0]?.response).toBe('Run a pilot before the full migration.');
    });

    test('routes high-confidence interview meetings to the interview pipeline', () => {
        const transcript = tidy(`
            Interviewer: Tell me about a system you designed.
            Candidate: I designed a queue-based ingestion service for analytics events.
            Interviewer: How did you handle retries?
            Candidate: We used bounded retries with a dead-letter queue.
        `);

        const pipeline = routeMeeting(classification('interview', 0.9));
        const prompt = pipeline.prompt(transcript);

        expect(pipeline.meetingType).toBe('interview');
        expect(pipeline.promptVersion).toBe(interviewPromptVersion);
        expect(pipeline.schema).toBe(interviewIntelligenceSchema);
        expect(prompt).toContain(transcript);
        expect(prompt).toContain('candidateSignals');
        expect(prompt).toContain('roleRequirements');
    });

    test('validates an interview fixture with type-specific fields', () => {
        const result = interviewIntelligenceSchema.parse({
            keyTopics: ['system design', 'retries'],
            participants: [
                { name: 'Interviewer', role: 'Interviewer' },
                { name: 'Candidate', role: 'Candidate' },
            ],
            importantMoments: [],
            openQuestions: [],
            outcomes: ['The candidate described bounded retries with a dead-letter queue.'],
            actionItems: [],
            candidateSignals: [
                {
                    label: 'Queue-based ingestion design',
                    assessment: 'positive',
                    evidence: { quote: 'I designed a queue-based ingestion service for analytics events.' },
                },
            ],
            roleRequirements: ['Explain retry handling in a distributed system.'],
            questionsAsked: [
                'Tell me about a system you designed.',
                'How did you handle retries?',
            ],
        });

        expect(result.candidateSignals[0]?.assessment).toBe('positive');
        expect(result.questionsAsked).toHaveLength(2);
    });

    test('routes high-confidence brainstorm meetings to the brainstorm pipeline', () => {
        const transcript = tidy(`
            Facilitator: How can we reduce onboarding drop-off?
            Participant: What about a guided checklist?
            Participant: A short welcome video could help too.
            Facilitator: Let's try the guided checklist first.
        `);

        const pipeline = routeMeeting(classification('brainstorm', 0.9));
        const prompt = pipeline.prompt(transcript);

        expect(pipeline.meetingType).toBe('brainstorm');
        expect(pipeline.promptVersion).toBe(brainstormPromptVersion);
        expect(pipeline.schema).toBe(brainstormIntelligenceSchema);
        expect(prompt).toContain(transcript);
        expect(prompt).toContain('ideas');
        expect(prompt).toContain('selectedIdeas');
    });

    test('validates a brainstorm fixture with type-specific fields', () => {
        const result = brainstormIntelligenceSchema.parse({
            keyTopics: ['onboarding drop-off'],
            participants: [{ name: 'Facilitator' }, { name: 'Participant' }],
            importantMoments: [],
            openQuestions: [],
            outcomes: ['Try the guided checklist first.'],
            actionItems: [],
            ideas: [
                {
                    label: 'Guided checklist',
                    category: 'product',
                    evidence: { quote: 'What about a guided checklist?' },
                },
                {
                    label: 'Welcome video',
                    evidence: { quote: 'A short welcome video could help too.' },
                },
            ],
            evaluations: [
                {
                    label: 'Guided checklist',
                    assessment: 'positive',
                    evidence: { quote: "Let's try the guided checklist first." },
                },
            ],
            selectedIdeas: ['Guided checklist'],
        });

        expect(result.ideas[0]?.category).toBe('product');
        expect(result.selectedIdeas).toEqual(['Guided checklist']);
    });

    test('falls back to generic for every low-confidence specialized classification', () => {
        const types = [
            'business',
            'lecture',
            'standup',
            'review',
            'sales',
            'interview',
            'brainstorm',
        ] as const;

        for (const type of types) {
            const pipeline = routeMeeting(classification(type, 0.59));

            expect(pipeline.meetingType, type).toBe('other');
            expect(pipeline.promptVersion, type).toBe(genericPromptVersion);
            expect(pipeline.schema, type).toBe(genericIntelligenceSchema);
        }
    });

    test('uses the generic pipeline for an explicit other classification', () => {
        const pipeline = routeMeeting(classification('other', 0.95));

        expect(pipeline.meetingType).toBe('other');
        expect(pipeline.promptVersion).toBe(genericPromptVersion);
        expect(pipeline.schema).toBe(genericIntelligenceSchema);
    });

    test('maps stored meeting types back to their matching pipelines', () => {
        const expected = {
            business: businessPromptVersion,
            lecture: lecturePromptVersion,
            standup: standupPromptVersion,
            review: reviewPromptVersion,
            sales: salesPromptVersion,
            interview: interviewPromptVersion,
            brainstorm: brainstormPromptVersion,
            other: genericPromptVersion,
        } as const;

        for (const [type, promptVersion] of Object.entries(expected)) {
            expect(pipelineForType(type as keyof typeof expected).promptVersion).toBe(promptVersion);
        }
    });
});
