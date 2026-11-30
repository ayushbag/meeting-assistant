import type { AIStage } from './job-names.js';

export interface MediaExtractionJob {
    recordingId: string;
    /** Unique per enqueue so a retained failed job never blocks a retry. */
    attemptId?: string;
    /** Correlates this job with the originating HTTP request or retry chain. */
    correlationId?: string;
    /** Original HTTP request ID, propagated from API logs into worker logs. */
    requestId?: string;
}

export interface AIProcessingJob {
    recordingId: string;
    /** Unique per enqueue so a retained failed job never blocks a retry. */
    attemptId?: string;
    /** Resume point. Omitted means start at transcription. */
    fromStage?: AIStage;
    /** Correlates this job with the originating HTTP request or retry chain. */
    correlationId?: string;
    /** Original HTTP request ID, propagated from API logs into worker logs. */
    requestId?: string;
}

export type MeetingTypeValue =
    | 'LECTURE'
    | 'BUSINESS'
    | 'SALES'
    | 'INTERVIEW'
    | 'STANDUP'
    | 'BRAINSTORM'
    | 'REVIEW'
    | 'OTHER';

export interface RetryProcessingJob {
    meetingId: string;
    /** Unique per enqueue so a retained failed job never blocks a retry. */
    attemptId?: string;
    /** Correlates this job with the originating HTTP request. */
    correlationId?: string;
    /** Original HTTP request ID, propagated from API logs into worker logs. */
    requestId?: string;
}

export interface RebuildMeetingTypeJob {
    meetingId: string;
    meetingType: MeetingTypeValue;
    /** Unique per enqueue so a retained failed job never blocks a retry. */
    attemptId?: string;
    /** Correlates this job with the originating HTTP request. */
    correlationId?: string;
    /** Original HTTP request ID, propagated from API logs into worker logs. */
    requestId?: string;
}

export type MaintenanceJob = RetryProcessingJob | RebuildMeetingTypeJob;
