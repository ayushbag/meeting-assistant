import assert from 'node:assert/strict';

import type { MeetingClassification } from '../../../apps/worker/src/services/intelligence/classifier.js';
import { routeMeeting } from '../../../apps/worker/src/services/intelligence/router.js';
import { standupPromptVersion } from '../../../apps/worker/src/services/intelligence/prompts/standup/v1.js';
import { standupIntelligenceSchema } from '../../../apps/worker/src/services/intelligence/schemas/standup.js';

const transcript = `
Speaker 1: Quick standup. Yesterday I finished the billing fix.
Speaker 2: Today I am reviewing the deploy checklist.
Speaker 1: Any blockers?
Speaker 2: No blockers from my side.
`;

const classification: MeetingClassification = {
    meetingType: 'standup',
    confidence: 0.9,
    goal: 'Daily status update',
    language: 'en',
};

const pipeline = routeMeeting(classification);
const prompt = pipeline.prompt(transcript);

assert.equal(pipeline.meetingType, 'standup');
assert.equal(pipeline.promptVersion, standupPromptVersion);
assert.equal(pipeline.schema, standupIntelligenceSchema);
assert.ok(prompt.includes(transcript.trim()));
assert.ok(prompt.includes('completedWork'));
assert.ok(prompt.includes('currentWork'));
assert.ok(prompt.includes('blockers'));

console.log(pipeline.promptVersion);
