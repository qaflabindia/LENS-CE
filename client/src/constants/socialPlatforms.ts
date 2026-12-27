/**
 * Social and professional network platforms accessible in India.
 * Excludes platforms banned under Section 69A of the IT Act
 * (TikTok, WeChat, BIGO LIVE, Helo, Likee, Kwai, Weibo, etc.)
 *
 * Used by OnlineProfileRecord dropdowns and profile link validation.
 */

export type PlatformCategory =
    | 'Professional Network'
    | 'Social Network'
    | 'Video Platform'
    | 'Developer & Tech'
    | 'Creative Portfolio'
    | 'Indian Platform'
    | 'Writing & Publishing'
    | 'Other';

export interface SocialPlatform {
    name: string;
    category: PlatformCategory;
    baseUrl?: string;
    hint?: string;
}

export const SOCIAL_PLATFORMS: SocialPlatform[] = [
    // ── Professional Networks ──────────────────────────────────────────────
    { name: 'LinkedIn',       category: 'Professional Network', baseUrl: 'https://linkedin.com/in/', hint: 'linkedin.com/in/username' },
    { name: 'Xing',           category: 'Professional Network', baseUrl: 'https://xing.com/profile/', hint: 'xing.com/profile/username' },
    { name: 'AngelList',      category: 'Professional Network', baseUrl: 'https://wellfound.com/u/', hint: 'wellfound.com/u/username' },
    { name: 'Upwork',         category: 'Professional Network', baseUrl: 'https://upwork.com/freelancers/', hint: 'upwork.com/freelancers/~uid' },
    { name: 'Toptal',         category: 'Professional Network', baseUrl: 'https://toptal.com/', hint: 'toptal.com/resume/username' },

    // ── Social Networks ────────────────────────────────────────────────────
    { name: 'Facebook',       category: 'Social Network',       baseUrl: 'https://facebook.com/', hint: 'facebook.com/username' },
    { name: 'Instagram',      category: 'Social Network',       baseUrl: 'https://instagram.com/', hint: 'instagram.com/username' },
    { name: 'X (Twitter)',    category: 'Social Network',       baseUrl: 'https://x.com/', hint: 'x.com/username' },
    { name: 'Threads',        category: 'Social Network',       baseUrl: 'https://threads.net/@', hint: 'threads.net/@username' },
    { name: 'Pinterest',      category: 'Social Network',       baseUrl: 'https://pinterest.com/', hint: 'pinterest.com/username' },
    { name: 'Reddit',         category: 'Social Network',       baseUrl: 'https://reddit.com/user/', hint: 'reddit.com/user/username' },
    { name: 'Mastodon',       category: 'Social Network',       hint: 'Full profile URL (instance varies)' },
    { name: 'Bluesky',        category: 'Social Network',       baseUrl: 'https://bsky.app/profile/', hint: 'bsky.app/profile/handle' },
    { name: 'Snapchat',       category: 'Social Network',       baseUrl: 'https://snapchat.com/add/', hint: 'snapchat.com/add/username' },

    // ── Video Platforms ────────────────────────────────────────────────────
    { name: 'YouTube',        category: 'Video Platform',       baseUrl: 'https://youtube.com/@', hint: 'youtube.com/@channelname' },
    { name: 'Vimeo',          category: 'Video Platform',       baseUrl: 'https://vimeo.com/', hint: 'vimeo.com/username' },
    { name: 'Twitch',         category: 'Video Platform',       baseUrl: 'https://twitch.tv/', hint: 'twitch.tv/username' },
    { name: 'Dailymotion',    category: 'Video Platform',       baseUrl: 'https://dailymotion.com/', hint: 'dailymotion.com/username' },
    { name: 'Rumble',         category: 'Video Platform',       baseUrl: 'https://rumble.com/c/', hint: 'rumble.com/c/channelname' },

    // ── Developer & Tech ──────────────────────────────────────────────────
    { name: 'GitHub',         category: 'Developer & Tech',     baseUrl: 'https://github.com/', hint: 'github.com/username' },
    { name: 'GitLab',         category: 'Developer & Tech',     baseUrl: 'https://gitlab.com/', hint: 'gitlab.com/username' },
    { name: 'Stack Overflow', category: 'Developer & Tech',     baseUrl: 'https://stackoverflow.com/users/', hint: 'stackoverflow.com/users/id/name' },
    { name: 'Kaggle',         category: 'Developer & Tech',     baseUrl: 'https://kaggle.com/', hint: 'kaggle.com/username' },
    { name: 'HackerNews',     category: 'Developer & Tech',     baseUrl: 'https://news.ycombinator.com/user?id=', hint: 'news.ycombinator.com/user?id=username' },
    { name: 'Dev.to',         category: 'Developer & Tech',     baseUrl: 'https://dev.to/', hint: 'dev.to/username' },
    { name: 'Hashnode',       category: 'Developer & Tech',     baseUrl: 'https://hashnode.com/@', hint: 'hashnode.com/@username' },
    { name: 'CodePen',        category: 'Developer & Tech',     baseUrl: 'https://codepen.io/', hint: 'codepen.io/username' },
    { name: 'Replit',         category: 'Developer & Tech',     baseUrl: 'https://replit.com/@', hint: 'replit.com/@username' },
    { name: 'LeetCode',       category: 'Developer & Tech',     baseUrl: 'https://leetcode.com/', hint: 'leetcode.com/username' },
    { name: 'HackerRank',     category: 'Developer & Tech',     baseUrl: 'https://hackerrank.com/profile/', hint: 'hackerrank.com/profile/username' },
    { name: 'Codeforces',     category: 'Developer & Tech',     baseUrl: 'https://codeforces.com/profile/', hint: 'codeforces.com/profile/username' },

    // ── Creative Portfolio ─────────────────────────────────────────────────
    { name: 'Behance',        category: 'Creative Portfolio',   baseUrl: 'https://behance.net/', hint: 'behance.net/username' },
    { name: 'Dribbble',       category: 'Creative Portfolio',   baseUrl: 'https://dribbble.com/', hint: 'dribbble.com/username' },
    { name: 'DeviantArt',     category: 'Creative Portfolio',   baseUrl: 'https://deviantart.com/', hint: 'deviantart.com/username' },
    { name: 'Flickr',         category: 'Creative Portfolio',   baseUrl: 'https://flickr.com/people/', hint: 'flickr.com/people/username' },
    { name: 'ArtStation',     category: 'Creative Portfolio',   baseUrl: 'https://artstation.com/', hint: 'artstation.com/username' },
    { name: 'Unsplash',       category: 'Creative Portfolio',   baseUrl: 'https://unsplash.com/@', hint: 'unsplash.com/@username' },

    // ── Indian Platforms ───────────────────────────────────────────────────
    { name: 'ShareChat',      category: 'Indian Platform',      baseUrl: 'https://sharechat.com/', hint: 'sharechat.com/profile/username' },
    { name: 'Chingari',       category: 'Indian Platform',      baseUrl: 'https://chingari.io/', hint: 'chingari.io/username' },
    { name: 'Moj',            category: 'Indian Platform',      hint: 'Moj profile URL' },
    { name: 'Josh',           category: 'Indian Platform',      hint: 'Josh profile URL' },
    { name: 'Roposo',         category: 'Indian Platform',      hint: 'Roposo profile URL' },
    { name: 'Koo',            category: 'Indian Platform',      baseUrl: 'https://kooapp.com/profile/', hint: 'kooapp.com/profile/username' },

    // ── Writing & Publishing ───────────────────────────────────────────────
    { name: 'Medium',         category: 'Writing & Publishing', baseUrl: 'https://medium.com/@', hint: 'medium.com/@username' },
    { name: 'Substack',       category: 'Writing & Publishing', hint: 'username.substack.com' },
    { name: 'Quora',          category: 'Writing & Publishing', baseUrl: 'https://quora.com/profile/', hint: 'quora.com/profile/Name' },
    { name: 'WordPress',      category: 'Writing & Publishing', hint: 'username.wordpress.com or custom domain' },
    { name: 'Ghost',          category: 'Writing & Publishing', hint: 'username.ghost.io or custom domain' },

    // ── Other ──────────────────────────────────────────────────────────────
    { name: 'Telegram',       category: 'Other',                baseUrl: 'https://t.me/', hint: 't.me/username (public channel/profile)' },
    { name: 'Discord',        category: 'Other',                hint: 'Server invite or public profile URL' },
    { name: 'Clubhouse',      category: 'Other',                baseUrl: 'https://clubhouse.com/@', hint: 'clubhouse.com/@username' },
    { name: 'Tumblr',         category: 'Other',                baseUrl: 'https://tumblr.com/', hint: 'username.tumblr.com' },
    { name: 'Linktree',       category: 'Other',                baseUrl: 'https://linktr.ee/', hint: 'linktr.ee/username' },
    { name: 'Carrd',          category: 'Other',                hint: 'username.carrd.co' },
    { name: 'Personal Website', category: 'Other',              hint: 'https://yourname.com' },
];

export const PLATFORM_CATEGORIES = Array.from(
    new Set(SOCIAL_PLATFORMS.map((p) => p.category)),
) as PlatformCategory[];

export const PLATFORMS_BY_CATEGORY = PLATFORM_CATEGORIES.reduce<
    Record<PlatformCategory, SocialPlatform[]>
>((acc, cat) => {
    acc[cat] = SOCIAL_PLATFORMS.filter((p) => p.category === cat);
    return acc;
}, {} as Record<PlatformCategory, SocialPlatform[]>);

export function findPlatform(name: string): SocialPlatform | undefined {
    return SOCIAL_PLATFORMS.find(
        (p) => p.name.toLowerCase() === name.toLowerCase(),
    );
}

export const PLATFORM_NAMES = SOCIAL_PLATFORMS.map((p) => p.name);
