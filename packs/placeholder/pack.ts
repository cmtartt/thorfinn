// A deliberately plain pack. It proves the core works with no community in it,
// and is the file to copy when starting a new site.
import type { SitePack } from '../schema.ts';
import plain from './themes/plain.ts'; // the theme this site uses

const pack: SitePack = {
  identity: {
    name: 'Example Community', shortName: 'Example',
    webOrigin: 'https://community.example.com', emailSender: 'hello@example.com',
  },
  look: plain.look,
  // Sourced by the site's owner, never generated. See packs/norse/art/README.md for where files go.
  art: { logo: null, tabIcon: null },
  words: {
    group: 'Group', groups: 'Groups', member: 'Member', members: 'Members',
    groupOwner: 'Owner', groupModerator: 'Moderator', circle: 'Circle', circles: 'Circles', circleOwner: 'Owner', circleModerator: 'Moderator', siteModerator: 'Site moderator', siteAdmin: 'Admin',
    post: 'Post', posts: 'Posts', comment: 'Comment', comments: 'Comments',
    friend: 'Friend', friends: 'Friends', follow: 'Follow', following: 'Following', followers: 'Followers',
    block: 'Block', mute: 'Mute', report: 'Report', feed: 'Home',
  },
  reactions: [{ id: 'like', label: 'Like', icon: 'thumb-up' }, { id: 'thanks', label: 'Thanks', emoji: '\u{1F64F}' }],
  toys: [],
  bots: [],
  flags: [],
  messages: {},
  content: {
    welcome: 'Welcome to the example community.',
    guidelines: ['Be kind.', 'Keep other members\u2019 details private.'],
    reportReasons: [
      { id: 'harassment', label: 'Harassment' }, { id: 'hate', label: 'Hate' },
      { id: 'spam', label: 'Spam' }, { id: 'other', label: 'Something else' },
    ],
    privacyNote: 'Placeholder privacy note. Replace before launch.',
    officialAccountHandle: 'example_team', appealContact: 'appeals@example.com',
    starterGroups: [{ name: 'Introductions', description: 'Say hello.' }],
  },
  settings: {
    minimumAge: 18, inviteOnly: true, inviteValidDays: 14,
    features: { groups: true, circles: true, comments: true },
    limits: { bio: 500, post: 5000, comment: 2000, message: 2000 },
  },
};
export default pack;
