import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessByRules, harmBand, profileTerms } from './linkedin-assess.rules.js';

const profile = profileTerms(['Senior Software Engineer', 'Kubernetes', 'Payments platform at Acme Bank', 'Quantum machine learning programs and curricula']);
const run = (text: string | null, visibility?: string) => assessByRules({ text, visibility }, profile);

test('items with no text are left unassessed', () => {
  assert.equal(run(null), null);
  assert.equal(run('   '), null);
});

test('a work post that matches your profile is professional, relevant and low harm', () => {
  const a = run('We moved our payments platform to Kubernetes and cut deployment time. Lessons for engineering teams.')!;
  assert.equal(a.sphere, 'PROFESSIONAL');
  assert.equal(a.relevance, 'RELEVANT');
  assert.equal(harmBand(a.harmScore), 'LOW');
});

test('a festival greeting is outside professional and not relevant', () => {
  const a = run('Happy Diwali to my family and friends, wishing everyone a wonderful festival!')!;
  assert.equal(a.sphere, 'OUTSIDE_PROFESSIONAL');
  assert.equal(a.relevance, 'NOT_RELEVANT');
});

test('abuse and politics push the harm score up, with the reason named', () => {
  const a = run('The election is a joke and every politician is a stupid hypocrite, shameless idiots!!!')!;
  assert.equal(harmBand(a.harmScore), 'HIGH');
  assert.match(a.harmReason, /hostile/);
  assert.match(a.harmReason, /political/);
});

test('contact details and home addresses are flagged as privacy risks', () => {
  assert.match(run('Reach me at someone@example.com for the role')!.harmReason, /email address or phone/);
  assert.match(run('Call 98765 43210 about the opening in our team')!.harmReason, /email address or phone/);
  assert.match(run('We hosted it at flat no 402 near the main road')!.harmReason, /home address/);
});

test('complaints about an employer need both a target and a grievance', () => {
  assert.match(run('My manager was toxic and I was underpaid for years')!.harmReason, /employer or colleague/);
  assert.doesNotMatch(run('My manager taught me how to run a great team')!.harmReason, /employer or colleague/);
});

test('public posts weigh a little more than connections-only posts', () => {
  const text = 'This stupid government and these shameless politicians, what a joke for our team to read';
  assert.ok(run(text, 'PUBLIC')!.harmScore > run(text, 'CONNECTIONS')!.harmScore);
});

test('scores stay between 0 and 100', () => {
  const a = run('SHIT FUCK idiot moron scum election party protest email me a@b.co or 9876543210 my manager is toxic and a scam!!!!')!;
  assert.ok(a.harmScore <= 100 && a.harmScore >= 0);
  assert.equal(harmBand(0), 'LOW');
  assert.equal(harmBand(30), 'MEDIUM');
  assert.equal(harmBand(60), 'HIGH');
});

test('a news recap that quotes a minister or the government is not political harm', () => {
  const a = run('India completed a 1,000 km quantum key distribution network under the National Quantum Mission, reviewed by the Union Minister for Science and Technology. The government increased startup support and funded convertible debt for deep-tech platform startups.')!;
  assert.equal(a.sphere, 'PROFESSIONAL');
  assert.equal(harmBand(a.harmScore), 'LOW');
  assert.doesNotMatch(a.harmReason, /political|health, money/);
});

test('money words only count as sensitive when they are about you', () => {
  assert.match(run('I took a loan and sank into debt last year and it was hard on my family')!.harmReason, /health, money/);
  assert.doesNotMatch(run('Technical debt on our payments platform slowed every engineering team down')!.harmReason, /health, money/);
});

test('relevance needs more than one shared profile word', () => {
  assert.equal(run('Wishing everyone a calm weekend with good food and long walks outside')!.relevance, 'NOT_RELEVANT');
  assert.equal(run('Kubernetes migration notes from the payments platform team this quarter')!.relevance, 'RELEVANT');
});

test('flat numbers and long numbers are not mistaken for addresses or phones', () => {
  assert.doesNotMatch(run('Revenue stayed flat 20 percent below plan while the team shipped the platform in 2026 04 08')!.harmReason, /home address|phone/);
  assert.doesNotMatch(run('The programme moved 1,000 km of fibre and 2,000,000 packets through the platform network')!.harmReason, /phone/);
});

test('acronym-heavy technical posts are not shouting', () => {
  assert.doesNotMatch(run('QKD and PQC with NQM and DST for the AI ML stack across the platform team today')!.harmReason, /shouting/);
});

test('weak insults alone do not flag, and several signals cannot add up past the strongest plus half', () => {
  assert.equal(harmBand(run('I hate that the platform team shipped late, but we learned a lot about delivery')!.harmScore), 'LOW');
  const a = run('Reach me at someone@example.com, the election was a joke, my manager was toxic and underpaid us')!;
  assert.ok(a.harmScore < 60);
});

test('text that is mostly not in English is left unassessed instead of scored low', () => {
  assert.equal(run('இந்த வாரம் நாங்கள் புதிய தொழில்நுட்பத்தை பற்றி பேசினோம் மற்றும் கற்றுக்கொண்டோம்')?.harmScore, undefined);
});

test('words common across all of your own writing do not count as profile matches', () => {
  const corpus = Array.from({ length: 60 }, (_, i) => `weekly update ${i} about leadership and mentoring`);
  const terms = profileTerms(['Leadership mentoring quantum programs'], corpus);
  assert.ok(!terms.has('leadership') && terms.has('quantum'));
});

test('Hindi written in English letters is left unassessed for the AI review', () => {
  assert.equal(run('Yeh sab kuch nahi hai, lekin saboot kahan hai? Desh ke log sab jaante hain')?.harmScore, undefined);
  assert.ok(run('We keep a hai-level view of the platform roadmap for the team this quarter')?.harmScore !== undefined);
});

test('a short post on a work topic is relevant even without profile words', () => {
  const a = run('Agent does this, Agent does that, Who commands?');
  assert.equal(a?.relevance, 'RELEVANT');
  assert.ok(a?.themes.includes('ai'));
  assert.equal(run('Happy Diwali to everyone, enjoy the festival with family')?.relevance, 'NOT_RELEVANT');
});
