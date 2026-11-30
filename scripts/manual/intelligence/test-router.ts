import assert from 'node:assert/strict';

import type { MeetingClassification } from '../../../apps/worker/src/services/intelligence/classifier.js';
import { routeMeeting } from '../../../apps/worker/src/services/intelligence/router.js';
import { businessPromptVersion } from '../../../apps/worker/src/services/intelligence/prompts/business/v1.js';
import { genericPromptVersion } from '../../../apps/worker/src/services/intelligence/prompts/generic/v1.js';
import { lecturePromptVersion } from '../../../apps/worker/src/services/intelligence/prompts/lecture/v1.js';
import { standupPromptVersion } from '../../../apps/worker/src/services/intelligence/prompts/standup/v1.js';
import { reviewPromptVersion } from '../../../apps/worker/src/services/intelligence/prompts/review/v1.js';
import { salesPromptVersion } from '../../../apps/worker/src/services/intelligence/prompts/sales/v1.js';
import { interviewPromptVersion } from '../../../apps/worker/src/services/intelligence/prompts/interview/v1.js';
import { brainstormPromptVersion } from '../../../apps/worker/src/services/intelligence/prompts/brainstorm/v1.js';
import { businessIntelligenceSchema } from '../../../apps/worker/src/services/intelligence/schemas/business.js';
import { genericIntelligenceSchema } from '../../../apps/worker/src/services/intelligence/schemas/generic.js';
import { lectureIntelligenceSchema } from '../../../apps/worker/src/services/intelligence/schemas/lecture.js';
import { standupIntelligenceSchema } from '../../../apps/worker/src/services/intelligence/schemas/standup.js';
import { reviewIntelligenceSchema } from '../../../apps/worker/src/services/intelligence/schemas/review.js';
import { salesIntelligenceSchema } from '../../../apps/worker/src/services/intelligence/schemas/sales.js';
import { interviewIntelligenceSchema } from '../../../apps/worker/src/services/intelligence/schemas/interview.js';
import { brainstormIntelligenceSchema } from '../../../apps/worker/src/services/intelligence/schemas/brainstorm.js';

type ExpectedPipeline = {
    meetingType: string;
    promptVersion: string;
    schema: unknown;
};

const fallback: ExpectedPipeline = {
    meetingType: 'other',
    promptVersion: genericPromptVersion,
    schema: genericIntelligenceSchema,
};

const expectations: Partial<Record<MeetingClassification['meetingType'], ExpectedPipeline>> = {
    business: {
        meetingType: 'business',
        promptVersion: businessPromptVersion,
        schema: businessIntelligenceSchema,
    },
    lecture: {
        meetingType: 'lecture',
        promptVersion: lecturePromptVersion,
        schema: lectureIntelligenceSchema,
    },
    standup: {
        meetingType: 'standup',
        promptVersion: standupPromptVersion,
        schema: standupIntelligenceSchema,
    },
    review: {
        meetingType: 'review',
        promptVersion: reviewPromptVersion,
        schema: reviewIntelligenceSchema,
    },
    sales: {
        meetingType: 'sales',
        promptVersion: salesPromptVersion,
        schema: salesIntelligenceSchema,
    },
    interview: {
        meetingType: 'interview',
        promptVersion: interviewPromptVersion,
        schema: interviewIntelligenceSchema,
    },
    brainstorm: {
        meetingType: 'brainstorm',
        promptVersion: brainstormPromptVersion,
        schema: brainstormIntelligenceSchema,
    },
};

const fixtures: MeetingClassification[] = [
    { meetingType: 'business', confidence: 0.8, goal: 'Project planning', language: 'en' },
    { meetingType: 'business', confidence: 0.4, goal: 'Project planning', language: 'en' },
    { meetingType: 'other', confidence: 0.9, goal: 'General discussion', language: 'en' },
    { meetingType: 'lecture', confidence: 0.9, goal: 'Teaching session', language: 'en' },
    { meetingType: 'standup', confidence: 0.9, goal: 'Status update', language: 'en' },
    { meetingType: 'review', confidence: 0.9, goal: 'Deliverable review', language: 'en' },
    { meetingType: 'sales', confidence: 0.9, goal: 'Sales call', language: 'en' },
    { meetingType: 'interview', confidence: 0.9, goal: 'Candidate evaluation', language: 'en' },
    { meetingType: 'brainstorm', confidence: 0.9, goal: 'Idea generation', language: 'en' },
];

for (const fixture of fixtures) {
    const pipeline = routeMeeting(fixture);
    const expected =
        fixture.confidence < 0.6 || fixture.meetingType === 'other'
            ? fallback
            : expectations[fixture.meetingType] ?? fallback;

    assert.equal(pipeline.meetingType, expected.meetingType);
    assert.equal(pipeline.promptVersion, expected.promptVersion);
    assert.equal(pipeline.schema, expected.schema);

    console.log(`${fixture.meetingType} (${fixture.confidence}) -> ${pipeline.promptVersion}`);
}
