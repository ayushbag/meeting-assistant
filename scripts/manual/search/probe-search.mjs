const baseUrl = process.env.API_BASE_URL ?? 'http://localhost:3000';
const email = process.env.SEARCH_EMAIL;
const password = process.env.SEARCH_PASSWORD;
const query = process.env.SEARCH_QUERY ?? 'what did we ship?';
const ownedMeetingId = process.env.OWNED_MEETING_ID ?? '';
const foreignMeetingId = process.env.FOREIGN_MEETING_ID ?? '';

if (!email || !password) {
    console.error('Set SEARCH_EMAIL and SEARCH_PASSWORD before running this probe.');
    process.exit(1);
}

const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
});

if (!loginResponse.ok) {
    console.error(`Login failed with status ${loginResponse.status}.`);
    process.exit(1);
}

const cookies =
    loginResponse.headers
        .getSetCookie?.()
        .map((cookie) => cookie.split(';')[0])
        .join('; ') ?? '';

if (!cookies) {
    console.error('Login response did not include a session cookie.');
    process.exit(1);
}

const meetingIds = [ownedMeetingId, foreignMeetingId].filter(Boolean);
const searchResponse = await fetch(`${baseUrl}/api/search`, {
    method: 'POST',
    headers: {
        'content-type': 'application/json',
        cookie: cookies,
    },
    body: JSON.stringify({
        query,
        ...(meetingIds.length > 0 ? { meetingIds } : {}),
    }),
});

const payload = await searchResponse.json();

if (!searchResponse.ok) {
    console.error(`Search failed with status ${searchResponse.status}.`);
    console.error(JSON.stringify(payload, null, 2));
    process.exit(1);
}

const leaked = foreignMeetingId
    ? (payload.results ?? []).filter((result) => result.meetingId === foreignMeetingId)
    : [];

if (leaked.length > 0) {
    console.error(`Foreign meeting leaked into search results: ${foreignMeetingId}`);
    process.exit(1);
}

console.log(JSON.stringify(payload, null, 2));
