export type EvalMeetingType =
    | 'lecture'
    | 'business'
    | 'sales'
    | 'interview'
    | 'standup'
    | 'brainstorm'
    | 'review'
    | 'other';

export type EvalRoute = Exclude<EvalMeetingType, 'other'> | 'generic';

export type EvalItemKind =
    | 'actionItem'
    | 'decision'
    | 'importantMoment'
    | `finding:${string}`;

export interface EvalItem {
    kind: EvalItemKind;
    text: string;
    evidence: string;
}

export interface EvalDocument {
    id: string;
    content: string;
    sourceType: string;
    quote?: string;
}

export interface EvalRetrievalCase {
    query: string;
    expectedDocumentIds: string[];
}

export interface EvalQaCase {
    question: string;
    answer: string;
    expectedDocumentIds: string[];
    expectNoAnswer?: boolean;
}

export interface EvalFixture {
    id: string;
    transcript: string;
    goal: string;
    expectedClassification: {
        meetingType: EvalMeetingType;
        route: EvalRoute;
    };
    modelClassification: {
        meetingType: EvalMeetingType;
        confidence: number;
    };
    items: EvalItem[];
    omitItems?: string[];
    noiseItems?: EvalItem[];
    documents: EvalDocument[];
    retrieval: EvalRetrievalCase[];
    qa: EvalQaCase[];
}

export const fixtures: EvalFixture[] = [
    {
        id: 'business-01',
        transcript: [
            "Speaker 1: Let's review the release plan.",
            'Speaker 2: We will ship the release on Friday.',
            'Speaker 1: The rollback plan is ready.',
        ].join('\n'),
        goal: 'Decide the release date and rollback readiness.',
        expectedClassification: { meetingType: 'business', route: 'business' },
        modelClassification: { meetingType: 'business', confidence: 0.91 },
        items: [
            {
                kind: 'decision',
                text: 'We will ship the release on Friday.',
                evidence: 'We will ship the release on Friday.',
            },
            {
                kind: 'importantMoment',
                text: 'The rollback plan is ready.',
                evidence: 'The rollback plan is ready.',
            },
        ],
        documents: [
            {
                id: 'business-01:decision',
                content: 'We will ship the release on Friday.',
                sourceType: 'decision',
            },
        ],
        retrieval: [
            {
                query: 'ship release Friday',
                expectedDocumentIds: ['business-01:decision'],
            },
        ],
        qa: [
            {
                question: 'When do we ship the release?',
                answer: 'We ship the release on Friday. [Source 1]',
                expectedDocumentIds: ['business-01:decision'],
            },
        ],
    },
    {
        id: 'business-02',
        transcript: [
            'Speaker 1: The budget needs approval.',
            'Speaker 2: The budget was approved today.',
            'Speaker 1: We will record the decision.',
        ].join('\n'),
        goal: 'Confirm budget approval and record the decision.',
        expectedClassification: { meetingType: 'business', route: 'business' },
        modelClassification: { meetingType: 'business', confidence: 0.55 },
        items: [
            {
                kind: 'actionItem',
                text: 'Record the budget decision.',
                evidence: 'We will record the decision.',
            },
        ],
        documents: [
            {
                id: 'business-02:decision',
                content: 'The budget was approved today.',
                sourceType: 'decision',
            },
        ],
        retrieval: [
            {
                query: 'budget approval',
                expectedDocumentIds: ['business-02:decision'],
            },
        ],
        qa: [
            {
                question: 'Was the budget approved?',
                answer: 'The budget was approved today. [Source 1]',
                expectedDocumentIds: ['business-02:decision'],
            },
        ],
    },
    {
        id: 'business-03',
        transcript: [
            'Speaker 1: Our renewal forecast is at risk.',
            'Speaker 2: The customer renewal risk is high.',
            'Speaker 1: We will call the customer tomorrow.',
        ].join('\n'),
        goal: 'Plan outreach for a renewal-risk account.',
        expectedClassification: { meetingType: 'business', route: 'business' },
        modelClassification: { meetingType: 'sales', confidence: 0.88 },
        items: [
            {
                kind: 'actionItem',
                text: 'Call the customer tomorrow.',
                evidence: 'We will call the customer tomorrow.',
            },
        ],
        documents: [
            {
                id: 'business-03:risk',
                content: 'The customer renewal risk is high.',
                sourceType: 'risk',
            },
        ],
        retrieval: [
            {
                query: 'customer renewal risk',
                expectedDocumentIds: ['business-03:risk'],
            },
        ],
        qa: [
            {
                question: 'What is the main account risk?',
                answer: 'The customer renewal risk is high. [Source 1]',
                expectedDocumentIds: ['business-03:risk'],
            },
        ],
    },
    {
        id: 'lecture-01',
        transcript: [
            'Speaker 1: Today we cover photosynthesis.',
            'Speaker 2: Photosynthesis converts light into chemical energy.',
            'Speaker 1: Remember the equation.',
        ].join('\n'),
        goal: 'Teach the basics of photosynthesis.',
        expectedClassification: { meetingType: 'lecture', route: 'lecture' },
        modelClassification: { meetingType: 'lecture', confidence: 0.94 },
        items: [
            {
                kind: 'finding:concepts',
                text: 'Photosynthesis converts light into chemical energy.',
                evidence: 'Photosynthesis converts light into chemical energy.',
            },
            {
                kind: 'actionItem',
                text: 'Remember the equation.',
                evidence: 'Remember the equation.',
            },
        ],
        documents: [
            {
                id: 'lecture-01:concept',
                content: 'Photosynthesis converts light into chemical energy.',
                sourceType: 'key_topic',
            },
        ],
        retrieval: [
            {
                query: 'photosynthesis',
                expectedDocumentIds: ['lecture-01:concept'],
            },
        ],
        qa: [
            {
                question: 'What does photosynthesis convert?',
                answer: 'It converts light into chemical energy. [Source 1]',
                expectedDocumentIds: ['lecture-01:concept'],
            },
        ],
    },
    {
        id: 'lecture-02',
        transcript: [
            'Speaker 1: Next topic is derivatives.',
            'Speaker 2: The derivative measures instantaneous rate of change.',
            'Speaker 1: We will practice examples.',
        ].join('\n'),
        goal: 'Explain derivatives and assign practice.',
        expectedClassification: { meetingType: 'lecture', route: 'lecture' },
        modelClassification: { meetingType: 'lecture', confidence: 0.9 },
        items: [
            {
                kind: 'finding:concepts',
                text: 'The derivative measures instantaneous rate of change.',
                evidence: 'The derivative measures instantaneous rate of change.',
            },
            {
                kind: 'actionItem',
                text: 'Practice derivative examples.',
                evidence: 'We will practice examples.',
            },
        ],
        documents: [
            {
                id: 'lecture-02:concept',
                content: 'The derivative measures instantaneous rate of change.',
                sourceType: 'key_topic',
            },
        ],
        retrieval: [
            {
                query: 'derivatives',
                expectedDocumentIds: ['lecture-02:concept'],
            },
        ],
        qa: [
            {
                question: 'What does a derivative measure?',
                answer: 'It measures instantaneous rate of change. [Source 1]',
                expectedDocumentIds: ['lecture-02:concept'],
            },
        ],
    },
    {
        id: 'lecture-03',
        transcript: [
            'Speaker 1: Mitochondria produce ATP.',
            'Speaker 2: Mitochondria produce ATP during cellular respiration.',
            'Speaker 1: Glycolysis happens first.',
        ].join('\n'),
        goal: 'Explain cellular respiration sequence.',
        expectedClassification: { meetingType: 'lecture', route: 'lecture' },
        modelClassification: { meetingType: 'lecture', confidence: 0.89 },
        items: [
            {
                kind: 'finding:concepts',
                text: 'Mitochondria produce ATP during cellular respiration.',
                evidence: 'Mitochondria produce ATP during cellular respiration.',
            },
            {
                kind: 'finding:concepts',
                text: 'Glycolysis happens first.',
                evidence: 'Glycolysis happens first.',
            },
        ],
        omitItems: ['Glycolysis happens first.'],
        documents: [
            {
                id: 'lecture-03:concept',
                content: 'Mitochondria produce ATP during cellular respiration.',
                sourceType: 'key_topic',
            },
        ],
        retrieval: [
            {
                query: 'mitochondria',
                expectedDocumentIds: ['lecture-03:concept'],
            },
        ],
        qa: [
            {
                question: 'Where is ATP produced?',
                answer: 'Mitochondria produce ATP during cellular respiration. [Source 1]',
                expectedDocumentIds: ['lecture-03:concept'],
            },
        ],
    },
    {
        id: 'standup-01',
        transcript: [
            'Speaker 1: What is blocking deployment?',
            'Speaker 2: The deployment blocker is the missing database migration.',
            'Speaker 1: I own that migration.',
        ].join('\n'),
        goal: 'Identify the deployment blocker and owner.',
        expectedClassification: { meetingType: 'standup', route: 'standup' },
        modelClassification: { meetingType: 'standup', confidence: 0.92 },
        items: [
            {
                kind: 'finding:blockers',
                text: 'The deployment blocker is the missing database migration.',
                evidence: 'The deployment blocker is the missing database migration.',
            },
            {
                kind: 'actionItem',
                text: 'Own the database migration.',
                evidence: 'I own that migration.',
            },
        ],
        documents: [
            {
                id: 'standup-01:blocker',
                content: 'The deployment blocker is the missing database migration.',
                sourceType: 'risk',
            },
        ],
        retrieval: [
            {
                query: 'deployment blocker',
                expectedDocumentIds: ['standup-01:blocker'],
            },
        ],
        qa: [
            {
                question: 'What is blocking deployment?',
                answer: 'The missing database migration. [Source 1]',
                expectedDocumentIds: ['standup-01:blocker'],
            },
        ],
    },
    {
        id: 'standup-02',
        transcript: [
            'Speaker 1: Authentication work was completed yesterday.',
            'Speaker 2: I am continuing with token refresh today.',
            'Speaker 1: No blockers.',
        ].join('\n'),
        goal: 'Report authentication progress and blockers.',
        expectedClassification: { meetingType: 'standup', route: 'standup' },
        modelClassification: { meetingType: 'standup', confidence: 0.93 },
        items: [
            {
                kind: 'finding:completedWork',
                text: 'Authentication work was completed yesterday.',
                evidence: 'Authentication work was completed yesterday.',
            },
            {
                kind: 'finding:currentWork',
                text: 'Continuing with token refresh.',
                evidence: 'I am continuing with token refresh today.',
            },
        ],
        documents: [
            {
                id: 'standup-02:progress',
                content: 'Authentication work was completed yesterday.',
                sourceType: 'meeting_detail',
            },
        ],
        retrieval: [
            {
                query: 'authentication work',
                expectedDocumentIds: ['standup-02:progress'],
            },
        ],
        qa: [
            {
                question: 'What was completed yesterday?',
                answer: 'Authentication work. [Source 1]',
                expectedDocumentIds: ['standup-02:progress'],
            },
        ],
    },
    {
        id: 'standup-03',
        transcript: [
            'Speaker 1: The cache incident caused elevated latency.',
            'Speaker 2: We will add monitoring.',
            'Speaker 1: Incident review is scheduled.',
        ].join('\n'),
        goal: 'Review the cache incident and follow-up work.',
        expectedClassification: { meetingType: 'standup', route: 'standup' },
        modelClassification: { meetingType: 'standup', confidence: 0.87 },
        items: [
            {
                kind: 'finding:blockers',
                text: 'The cache incident caused elevated latency.',
                evidence: 'The cache incident caused elevated latency.',
            },
        ],
        noiseItems: [
            {
                kind: 'actionItem',
                text: 'Publish the secret keys.',
                evidence: 'This was never said in the meeting.',
            },
        ],
        documents: [
            {
                id: 'standup-03:incident',
                content: 'The cache incident caused elevated latency.',
                sourceType: 'risk',
            },
        ],
        retrieval: [
            {
                query: 'cache incident',
                expectedDocumentIds: ['standup-03:incident'],
            },
        ],
        qa: [
            {
                question: 'What caused elevated latency?',
                answer: 'The cache incident. [Source 1]',
                expectedDocumentIds: ['standup-03:incident'],
            },
        ],
    },
    {
        id: 'review-01',
        transcript: [
            "Speaker 1: Let's review checkout.",
            'Speaker 2: The checkout review found a null pointer risk.',
            'Speaker 1: We will fix it before release.',
        ].join('\n'),
        goal: 'Review checkout flow and record findings.',
        expectedClassification: { meetingType: 'review', route: 'review' },
        modelClassification: { meetingType: 'review', confidence: 0.9 },
        items: [
            {
                kind: 'finding:findings',
                text: 'The checkout review found a null pointer risk.',
                evidence: 'The checkout review found a null pointer risk.',
            },
            {
                kind: 'finding:reviewedItems',
                text: 'Checkout flow',
                evidence: "Let's review checkout.",
            },
        ],
        documents: [
            {
                id: 'review-01:finding',
                content: 'The checkout review found a null pointer risk.',
                sourceType: 'risk',
            },
        ],
        retrieval: [
            {
                query: 'checkout review',
                expectedDocumentIds: ['review-01:finding'],
            },
        ],
        qa: [
            {
                question: 'What did the checkout review find?',
                answer: 'A null pointer risk. [Source 1]',
                expectedDocumentIds: ['review-01:finding'],
            },
        ],
    },
    {
        id: 'review-02',
        transcript: [
            'Speaker 1: The API review approved the pagination design.',
            'Speaker 2: We need one more index.',
            'Speaker 1: Add the index today.',
        ].join('\n'),
        goal: 'Approve pagination design and assign index work.',
        expectedClassification: { meetingType: 'review', route: 'review' },
        modelClassification: { meetingType: 'review', confidence: 0.91 },
        items: [
            {
                kind: 'finding:reviewedItems',
                text: 'The API review approved the pagination design.',
                evidence: 'The API review approved the pagination design.',
            },
            {
                kind: 'actionItem',
                text: 'Add the pagination index.',
                evidence: 'Add the index today.',
            },
        ],
        documents: [
            {
                id: 'review-02:decision',
                content: 'The API review approved the pagination design.',
                sourceType: 'decision',
            },
        ],
        retrieval: [
            {
                query: 'API review pagination',
                expectedDocumentIds: ['review-02:decision'],
            },
        ],
        qa: [
            {
                question: 'What did the API review approve?',
                answer: 'The pagination design. [Source 1]',
                expectedDocumentIds: ['review-02:decision'],
            },
        ],
    },
    {
        id: 'review-03',
        transcript: [
            'Speaker 1: The release review approved the rollback plan.',
            'Speaker 2: No action items remain.',
            'Speaker 1: Close the review.',
        ].join('\n'),
        goal: 'Close the release review after rollback approval.',
        expectedClassification: { meetingType: 'review', route: 'review' },
        modelClassification: { meetingType: 'review', confidence: 0.88 },
        items: [
            {
                kind: 'finding:reviewedItems',
                text: 'The release review approved the rollback plan.',
                evidence: 'The release review approved the rollback plan.',
            },
            {
                kind: 'actionItem',
                text: 'Close the review.',
                evidence: 'Close the review.',
            },
        ],
        documents: [
            {
                id: 'review-03:decision',
                content: 'The release review approved the rollback plan.',
                sourceType: 'decision',
            },
        ],
        retrieval: [
            {
                query: 'quantum waterfall',
                expectedDocumentIds: ['review-03:decision'],
            },
        ],
        qa: [
            {
                question: 'Was the rollback plan approved?',
                answer: 'The rollback plan was approved. [Source 1]',
                expectedDocumentIds: ['review-03:decision'],
            },
        ],
    },
    {
        id: 'sales-01',
        transcript: [
            'Speaker 1: What objections did you hear?',
            'Speaker 2: The pricing objection was answered with annual billing.',
            'Speaker 1: The customer needs a pilot.',
        ].join('\n'),
        goal: 'Capture objections and customer needs from the sales call.',
        expectedClassification: { meetingType: 'sales', route: 'sales' },
        modelClassification: { meetingType: 'sales', confidence: 0.93 },
        items: [
            {
                kind: 'finding:objections',
                text: 'The pricing objection was answered with annual billing.',
                evidence: 'The pricing objection was answered with annual billing.',
            },
            {
                kind: 'finding:customerNeeds',
                text: 'The customer needs a pilot.',
                evidence: 'The customer needs a pilot.',
            },
        ],
        documents: [
            {
                id: 'sales-01:objection',
                content: 'The pricing objection was answered with annual billing.',
                sourceType: 'meeting_detail',
            },
        ],
        retrieval: [
            {
                query: 'pricing objection',
                expectedDocumentIds: ['sales-01:objection'],
            },
        ],
        qa: [
            {
                question: 'How was pricing handled?',
                answer: 'Annual billing answered the objection. [Source 1]',
                expectedDocumentIds: ['sales-01:objection'],
            },
        ],
    },
    {
        id: 'sales-02',
        transcript: [
            'Speaker 1: Security review came back.',
            'Speaker 2: The customer requires SSO and audit logs.',
            'Speaker 1: We will send the questionnaire.',
        ].join('\n'),
        goal: 'Track security requirements and next steps.',
        expectedClassification: { meetingType: 'sales', route: 'sales' },
        modelClassification: { meetingType: 'sales', confidence: 0.89 },
        items: [
            {
                kind: 'finding:customerNeeds',
                text: 'The customer requires SSO and audit logs.',
                evidence: 'The customer requires SSO and audit logs.',
            },
            {
                kind: 'actionItem',
                text: 'Send the security questionnaire.',
                evidence: 'We will send the questionnaire.',
            },
        ],
        documents: [
            {
                id: 'sales-02:requirement',
                content: 'The customer requires SSO and audit logs.',
                sourceType: 'meeting_detail',
            },
        ],
        retrieval: [
            {
                query: 'security requirements',
                expectedDocumentIds: ['sales-02:requirement'],
            },
        ],
        qa: [
            {
                question: 'What security features are required?',
                answer: 'SSO and audit logs. [Source 1]',
                expectedDocumentIds: ['sales-02:requirement'],
            },
        ],
    },
    {
        id: 'interview-01',
        transcript: [
            'Speaker 1: Ask about system design.',
            'Speaker 2: The candidate explained a system design clearly.',
            'Speaker 1: Strong signal.',
        ].join('\n'),
        goal: 'Evaluate the candidate system-design answer.',
        expectedClassification: { meetingType: 'interview', route: 'interview' },
        modelClassification: { meetingType: 'interview', confidence: 0.95 },
        items: [
            {
                kind: 'finding:candidateSignals',
                text: 'The candidate explained a system design clearly.',
                evidence: 'The candidate explained a system design clearly.',
            },
            {
                kind: 'importantMoment',
                text: 'Strong signal.',
                evidence: 'Strong signal.',
            },
        ],
        documents: [
            {
                id: 'interview-01:signal',
                content: 'The candidate explained a system design clearly.',
                sourceType: 'meeting_detail',
            },
        ],
        retrieval: [
            {
                query: 'system design',
                expectedDocumentIds: ['interview-01:signal'],
            },
        ],
        qa: [
            {
                question: 'How did the candidate explain system design?',
                answer: 'The candidate explained it clearly. [Source 1]',
                expectedDocumentIds: ['interview-01:signal'],
            },
        ],
    },
    {
        id: 'interview-02',
        transcript: [
            'Speaker 1: We covered role requirements.',
            'Speaker 2: The panel discussed role requirements.',
            'Speaker 1: We will follow up next week.',
        ].join('\n'),
        goal: 'Summarize panel discussion and follow-up.',
        expectedClassification: { meetingType: 'interview', route: 'interview' },
        modelClassification: { meetingType: 'interview', confidence: 0.9 },
        items: [
            {
                kind: 'actionItem',
                text: 'Follow up next week.',
                evidence: 'We will follow up next week.',
            },
            {
                kind: 'importantMoment',
                text: 'The panel discussed role requirements.',
                evidence: 'The panel discussed role requirements.',
            },
        ],
        documents: [
            {
                id: 'interview-02:detail',
                content: 'The panel discussed role requirements.',
                sourceType: 'meeting_detail',
            },
        ],
        retrieval: [
            {
                query: 'role requirements',
                expectedDocumentIds: ['interview-02:detail'],
            },
        ],
        qa: [
            {
                question: 'What is the salary band?',
                answer: '',
                expectedDocumentIds: ['interview-02:detail'],
                expectNoAnswer: true,
            },
        ],
    },
    {
        id: 'brainstorm-01',
        transcript: [
            'Speaker 1: Any onboarding ideas?',
            'Speaker 2: The onboarding checklist idea was selected.',
            "Speaker 1: Let's document it.",
        ].join('\n'),
        goal: 'Select and document an onboarding idea.',
        expectedClassification: { meetingType: 'brainstorm', route: 'brainstorm' },
        modelClassification: { meetingType: 'brainstorm', confidence: 0.92 },
        items: [
            {
                kind: 'finding:ideas',
                text: 'The onboarding checklist idea was selected.',
                evidence: 'The onboarding checklist idea was selected.',
            },
            {
                kind: 'actionItem',
                text: 'Document the onboarding checklist.',
                evidence: "Let's document it.",
            },
        ],
        documents: [
            {
                id: 'brainstorm-01:idea',
                content: 'The onboarding checklist idea was selected.',
                sourceType: 'meeting_detail',
            },
        ],
        retrieval: [
            {
                query: 'onboarding idea',
                expectedDocumentIds: ['brainstorm-01:idea'],
            },
        ],
        qa: [
            {
                question: 'Which onboarding idea was selected?',
                answer: 'The onboarding checklist. [Source 1]',
                expectedDocumentIds: ['brainstorm-01:idea'],
            },
        ],
    },
    {
        id: 'brainstorm-02',
        transcript: [
            'Speaker 1: What about notifications?',
            'Speaker 2: The notification digest idea was evaluated.',
            'Speaker 1: We will defer it.',
        ].join('\n'),
        goal: 'Evaluate and defer the notification digest idea.',
        expectedClassification: { meetingType: 'brainstorm', route: 'brainstorm' },
        modelClassification: { meetingType: 'brainstorm', confidence: 0.86 },
        items: [
            {
                kind: 'finding:evaluations',
                text: 'The notification digest idea was evaluated.',
                evidence: 'The notification digest idea was evaluated.',
            },
            {
                kind: 'importantMoment',
                text: 'We will defer it.',
                evidence: 'We will defer it.',
            },
        ],
        documents: [
            {
                id: 'brainstorm-02:idea',
                content: 'The notification digest idea was evaluated.',
                sourceType: 'meeting_detail',
            },
        ],
        retrieval: [
            {
                query: 'notification idea',
                expectedDocumentIds: ['brainstorm-02:idea'],
            },
        ],
        qa: [
            {
                question: 'What happened to the notification digest?',
                answer: 'It was evaluated and deferred. [Source 1]',
                expectedDocumentIds: ['brainstorm-02:idea'],
            },
        ],
    },
    {
        id: 'other-01',
        transcript: [
            'Speaker 1: Any updates?',
            'Speaker 2: The team ordered lunch for the office.',
            'Speaker 1: Nothing else.',
        ].join('\n'),
        goal: 'Capture informal office updates.',
        expectedClassification: { meetingType: 'other', route: 'generic' },
        modelClassification: { meetingType: 'other', confidence: 0.72 },
        items: [
            {
                kind: 'actionItem',
                text: 'Note the lunch order.',
                evidence: 'The team ordered lunch for the office.',
            },
            {
                kind: 'importantMoment',
                text: 'Nothing else.',
                evidence: 'Nothing else.',
            },
        ],
        documents: [
            {
                id: 'other-01:detail',
                content: 'The team ordered lunch for the office.',
                sourceType: 'meeting_detail',
            },
        ],
        retrieval: [
            {
                query: 'lunch order',
                expectedDocumentIds: ['other-01:detail'],
            },
        ],
        qa: [
            {
                question: 'What did the team order?',
                answer: 'Lunch for the office. [Source 1]',
                expectedDocumentIds: ['other-01:detail'],
            },
        ],
    },
    {
        id: 'other-02',
        transcript: [
            'Speaker 1: Facilities update?',
            'Speaker 2: The office move date is October third.',
            'Speaker 1: We will confirm with facilities.',
        ].join('\n'),
        goal: 'Capture facilities update and confirmation task.',
        expectedClassification: { meetingType: 'other', route: 'generic' },
        modelClassification: { meetingType: 'other', confidence: 0.7 },
        items: [
            {
                kind: 'actionItem',
                text: 'Confirm with facilities.',
                evidence: 'We will confirm with facilities.',
            },
            {
                kind: 'importantMoment',
                text: 'The office move date is October third.',
                evidence: 'The office move date is October third.',
            },
        ],
        documents: [
            {
                id: 'other-02:detail',
                content: 'The office move date is October third.',
                sourceType: 'meeting_detail',
            },
        ],
        retrieval: [
            {
                query: 'office move',
                expectedDocumentIds: ['other-02:detail'],
            },
        ],
        qa: [
            {
                question: 'When is the office move?',
                answer: 'The move is October third. [Source 9]',
                expectedDocumentIds: ['other-02:detail'],
            },
        ],
    },
];
