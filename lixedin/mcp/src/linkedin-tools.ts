/**
 * LinkedIn tools for the operator's own account. The server holds the LinkedIn
 * token; this process only holds LINKEDIN_CONTROL_KEY, read from its env so the
 * model never sees it.
 */

import { linkedIn } from './lib/lixedin-client.js';

type Args = Record<string, unknown>;

interface LinkedInTool {
  name: string;
  description: string;
  properties: Record<string, unknown>;
  required: string[];
  run: (args: Args) => Promise<unknown>;
}

const id = { type: 'string', description: 'lixedin record id' };
const postFields = {
  commentary: { type: 'string', maxLength: 3000, description: 'Post text' },
  visibility: { type: 'string', enum: ['PUBLIC', 'CONNECTIONS'] },
  linkUrl: { type: 'string', description: 'https link to attach' },
  linkTitle: { type: 'string', maxLength: 200, description: 'Required with linkUrl' },
  linkDescription: { type: 'string' },
};
const commentText = { type: 'string', maxLength: 1250 };

const path = (base: string, args: Args, suffix = '') => `${base}/${encodeURIComponent(String(args.id))}${suffix}`;
const without = ({ id: _id, ...rest }: Args) => rest;

const DEFINITIONS: LinkedInTool[] = [
  {
    name: 'linkedin_connect',
    description: 'Get a link the account owner opens in a browser to sign in to LinkedIn. Valid for 10 minutes.',
    properties: {}, required: [],
    run: () => linkedIn('POST', '/auth-url'),
  },
  {
    name: 'linkedin_status',
    description: 'Show which LinkedIn account is connected and when the sign-in expires.',
    properties: {}, required: [],
    run: () => linkedIn('GET', '/status'),
  },
  {
    name: 'linkedin_disconnect',
    description: 'Forget the stored LinkedIn sign-in.',
    properties: {}, required: [],
    run: () => linkedIn('DELETE', '/connection'),
  },
  {
    name: 'linkedin_list_posts',
    description: 'List drafts and posts made through lixedin. LinkedIn does not let this app read posts made elsewhere.',
    properties: {}, required: [],
    run: () => linkedIn('GET', '/posts'),
  },
  {
    name: 'linkedin_draft_post',
    description: 'Save a draft in lixedin. Nothing is sent to LinkedIn.',
    properties: postFields, required: ['commentary'],
    run: args => linkedIn('POST', '/posts', args),
  },
  {
    name: 'linkedin_publish_post',
    description: 'PUBLISHES a draft to LinkedIn under the owner\'s name. Show the owner the text and get their approval first.',
    properties: { id }, required: ['id'],
    run: args => linkedIn('POST', path('/posts', args, '/publish')),
  },
  {
    name: 'linkedin_edit_post',
    description: 'Change a draft, or the text of a published post (changes it on LinkedIn). Get approval before editing a published post.',
    properties: { id, ...postFields }, required: ['id'],
    run: args => linkedIn('PUT', path('/posts', args), without(args)),
  },
  {
    name: 'linkedin_delete_post',
    description: 'Delete a draft, or remove a published post from LinkedIn. Cannot be undone; get approval first.',
    properties: { id }, required: ['id'],
    run: args => linkedIn('DELETE', path('/posts', args)),
  },
  {
    name: 'linkedin_list_comments',
    description: 'List comments made through lixedin. Other people\'s comments cannot be read.',
    properties: {}, required: [],
    run: () => linkedIn('GET', '/comments'),
  },
  {
    name: 'linkedin_comment',
    description: 'PUBLISHES a comment or reply under the owner\'s name. Show the owner the text and get their approval first.',
    properties: {
      target: { type: 'string', description: 'Post link or urn:li:share|ugcPost|activity:<id>' },
      text: commentText,
      parentCommentUrn: { type: 'string', description: 'urn:li:comment:(…) to reply to a comment' },
    },
    required: ['target', 'text'],
    run: args => linkedIn('POST', '/comments', args),
  },
  {
    name: 'linkedin_edit_comment',
    description: 'Change the text of a comment on LinkedIn. Get approval first.',
    properties: { id, text: commentText }, required: ['id', 'text'],
    run: args => linkedIn('PUT', path('/comments', args), without(args)),
  },
  {
    name: 'linkedin_delete_comment',
    description: 'Remove a comment from LinkedIn. Cannot be undone; get approval first.',
    properties: { id }, required: ['id'],
    run: args => linkedIn('DELETE', path('/comments', args)),
  },
];

export const LINKEDIN_TOOLS = DEFINITIONS.map(tool => ({
  name: tool.name,
  description: tool.description,
  inputSchema: { type: 'object', properties: tool.properties, required: tool.required },
}));

export function linkedInTool(name: string): LinkedInTool | undefined {
  return DEFINITIONS.find(tool => tool.name === name);
}
