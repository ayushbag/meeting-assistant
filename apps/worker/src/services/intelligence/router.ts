import type { MeetingType } from '@repo/db';
import { logger } from '@repo/logger';

import type { MeetingClassification } from './classifier.js';
import { businessPrompt, businessPromptVersion } from './prompts/business/v1.js';
import { genericPrompt, genericPromptVersion } from './prompts/generic/v1.js';
import { lecturePrompt, lecturePromptVersion } from './prompts/lecture/v1.js';
import { standupPrompt, standupPromptVersion } from './prompts/standup/v1.js';
import { reviewPrompt, reviewPromptVersion } from './prompts/review/v1.js';
import { salesPrompt, salesPromptVersion } from './prompts/sales/v1.js';
import { interviewPrompt, interviewPromptVersion } from './prompts/interview/v1.js';
import { brainstormPrompt, brainstormPromptVersion } from './prompts/brainstorm/v1.js';
import type { BusinessIntelligence } from './schemas/business.js';
import type { CommonIntelligence } from './schemas/common.js';
import type { LectureIntelligence } from './schemas/lecture.js';
import type { StandupIntelligence } from './schemas/standup.js';
import type { ReviewIntelligence } from './schemas/review.js';
import type { SalesIntelligence } from './schemas/sales.js';
import type { InterviewIntelligence } from './schemas/interview.js';
import type { BrainstormIntelligence } from './schemas/brainstorm.js';
import { businessIntelligenceSchema } from './schemas/business.js';
import { genericIntelligenceSchema } from './schemas/generic.js';
import { lectureIntelligenceSchema } from './schemas/lecture.js';
import { standupIntelligenceSchema } from './schemas/standup.js';
import { reviewIntelligenceSchema } from './schemas/review.js';
import { salesIntelligenceSchema } from './schemas/sales.js';
import { interviewIntelligenceSchema } from './schemas/interview.js';
import { brainstormIntelligenceSchema } from './schemas/brainstorm.js';

const SPECIALIZED_CONFIDENCE_THRESHOLD = 0.6;

export type ResolvedMeetingType = Lowercase<MeetingType>;

type ImplementedSpecializedType =
    | 'business'
    | 'lecture'
    | 'standup'
    | 'review'
    | 'sales'
    | 'interview'
    | 'brainstorm';

type SpecializedFields = Partial<{
    decisions: BusinessIntelligence['decisions'];
    discussionPoints: BusinessIntelligence['discussionPoints'];
    risks: BusinessIntelligence['risks'];
    learningObjectives: LectureIntelligence['learningObjectives'];
    concepts: LectureIntelligence['concepts'];
    completedWork: StandupIntelligence['completedWork'];
    currentWork: StandupIntelligence['currentWork'];
    blockers: StandupIntelligence['blockers'];
    reviewedItems: ReviewIntelligence['reviewedItems'];
    findings: ReviewIntelligence['findings'];
    customerNeeds: SalesIntelligence['customerNeeds'];
    objections: SalesIntelligence['objections'];
    nextSteps: SalesIntelligence['nextSteps'];
    candidateSignals: InterviewIntelligence['candidateSignals'];
    roleRequirements: InterviewIntelligence['roleRequirements'];
    questionsAsked: InterviewIntelligence['questionsAsked'];
    ideas: BrainstormIntelligence['ideas'];
    evaluations: BrainstormIntelligence['evaluations'];
    selectedIdeas: BrainstormIntelligence['selectedIdeas'];
}>;

export type IntelligenceResult = CommonIntelligence & SpecializedFields;

type IntelligenceSchema =
    | typeof genericIntelligenceSchema
    | typeof businessIntelligenceSchema
    | typeof lectureIntelligenceSchema
    | typeof standupIntelligenceSchema
    | typeof reviewIntelligenceSchema
    | typeof salesIntelligenceSchema
    | typeof interviewIntelligenceSchema
    | typeof brainstormIntelligenceSchema;

export type IntelligencePipeline = {
    meetingType: ResolvedMeetingType;

    schema: IntelligenceSchema;

    prompt: (transcript: string) => string;

    promptVersion: string;
};

const genericPipelineDefinition = (): IntelligencePipeline => ({
    meetingType: 'other',
    schema: genericIntelligenceSchema,
    prompt: genericPrompt,
    promptVersion: genericPromptVersion,
});

const specializedPipelines: Record<
    ImplementedSpecializedType,
    () => IntelligencePipeline
> = {
    business: () => ({
        meetingType: 'business',
        schema: businessIntelligenceSchema,
        prompt: businessPrompt,
        promptVersion: businessPromptVersion,
    }),
    lecture: () => ({
        meetingType: 'lecture',
        schema: lectureIntelligenceSchema,
        prompt: lecturePrompt,
        promptVersion: lecturePromptVersion,
    }),
    standup: () => ({
        meetingType: 'standup',
        schema: standupIntelligenceSchema,
        prompt: standupPrompt,
        promptVersion: standupPromptVersion,
    }),
    review: () => ({
        meetingType: 'review',
        schema: reviewIntelligenceSchema,
        prompt: reviewPrompt,
        promptVersion: reviewPromptVersion,
    }),
    sales: () => ({
        meetingType: 'sales',
        schema: salesIntelligenceSchema,
        prompt: salesPrompt,
        promptVersion: salesPromptVersion,
    }),
    interview: () => ({
        meetingType: 'interview',
        schema: interviewIntelligenceSchema,
        prompt: interviewPrompt,
        promptVersion: interviewPromptVersion,
    }),
    brainstorm: () => ({
        meetingType: 'brainstorm',
        schema: brainstormIntelligenceSchema,
        prompt: brainstormPrompt,
        promptVersion: brainstormPromptVersion,
    }),
};

const isImplementedSpecializedType = (
    meetingType: ResolvedMeetingType,
): meetingType is ImplementedSpecializedType =>
    meetingType in specializedPipelines;

const genericPipeline = (
    classification: MeetingClassification,
    reason: string,
): IntelligencePipeline => {
    logger.info(
        {
            classifiedAs: classification.meetingType,
            confidence: classification.confidence,
            reason,
        },
        'Falling back to generic intelligence pipeline',
    );

    return genericPipelineDefinition();
};

export const pipelineForType = (meetingType: ResolvedMeetingType): IntelligencePipeline => {
    if (meetingType === 'other' || !isImplementedSpecializedType(meetingType)) {
        return genericPipelineDefinition();
    }

    return specializedPipelines[meetingType]();
};

export const routeMeeting = (classification: MeetingClassification): IntelligencePipeline => {
    if (classification.meetingType === 'other') {
        return genericPipeline(classification, 'classified as other');
    }

    if (classification.confidence < SPECIALIZED_CONFIDENCE_THRESHOLD) {
        return genericPipeline(
            classification,
            `${classification.meetingType} confidence below threshold`,
        );
    }

    if (!isImplementedSpecializedType(classification.meetingType)) {
        return genericPipeline(
            classification,
            `no dedicated pipeline for ${classification.meetingType}`,
        );
    }

    return specializedPipelines[classification.meetingType]();
};
