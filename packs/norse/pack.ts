// The Norse site. All names, colors and wording here are DRAFTS for the owner
// to replace; nothing outside this folder needs to change when they do.
import type { SitePack } from '../schema.ts';
import peat from './themes/peat.ts'; // the theme this site uses

const pack: SitePack = {
  identity: {
    name: 'Project: Thorfinn Alpha', shortName: 'Thorfinn',
    webOrigin: 'https://thorfinn.everheartempire.com', emailSender: 'empress@everheartempire.com',
  },
  look: peat.look,
  // Sourced by the site's owner, never generated. See art/README.md for where files go.
  art: { logo: null, tabIcon: null },
  words: {
    group: 'Group', groups: 'Groups', circle: 'Kindred', circles: 'Kindreds', member: 'Member', members: 'Members',
    groupOwner: 'Owner', groupModerator: 'Moderator', circleOwner: 'Leader', circleModerator: 'Moderator',
    siteModerator: 'Site moderator', siteAdmin: 'Admin',
    post: 'Post', posts: 'Posts', comment: 'Comment', comments: 'Comments',
    friend: 'Friend', friends: 'Friends', follow: 'Follow', following: 'Following', followers: 'Followers',
    block: 'Block', mute: 'Mute', report: 'Report', feed: 'Home',
  },
  reactions: [
    { id: 'like', label: 'Like', icon: 'thumb-up' }, { id: 'cheers', label: 'Cheers', emoji: '\u{1F37B}' },
    { id: 'sad', label: 'Sad', emoji: '\u{1F622}' }, { id: 'angry', label: 'Angry', emoji: '\u{1F620}' },
  ],
  toys: [
    { id: 'havamal', label: 'H\u00e1vam\u00e1l citations', icon: 'format-quote' },
    { id: 'bindrune', label: 'Bindrune maker', icon: 'polyline', wide: true },
  ],
  bots: [{ handle: 'HavamalBot', script: 'havamal.ts', flag: 'havamal_bot' }],
  flags: [{ id: 'havamal_bot', label: 'HavamalBot', about: 'Posts one stanza of the H\u00e1vam\u00e1l a day. It also needs an account: create a bot called HavamalBot under Settings.' }],
  messages: {},
  content: {
    welcome: 'Welcome. This is an early test of a home for Norse pagans online.',
    guidelines: [
      'Everyone who comes in good faith is welcome, whatever their ancestry, race, gender or orientation.',
      {
        text: 'The Everheart Empire and Project Thorfinn are signatories to Declaration 127, version 3.0, a commitment to inclusive Heathenry.',
        link: { words: 'Declaration 127', url: 'https://thetroth.org/declaration-127/' },
      },
      'No folkism. Claiming that ancestry or race decides who may follow these gods, or running a kindred on that basis, gets content removed and people banned. So does any other racist or white supremacist content.',
      'Never reveal another member\u2019s identity or faith outside this site.',
      'Disagree about lore and practice without attacking the person.',
      'AI-made posts are allowed, and we don\u2019t judge their quality. What you post is on your reputation, and others are free to say what they think of it. Groups and kindreds may set stricter rules for their own space.',
      'Using AI is never an excuse. Harassment, impersonation, spam, faked images of real people and folkism break the rules however they were made.',
      'Don\'t be a jerk.',
      'All content here is subject to scanning by automated tools, think carefully before posting. All content is subject to moderation, certain content may be hidden due to filtering.',
    ],
    reportReasons: [
      { id: 'folkism', label: 'Folkism, racism or extremism' },
      { id: 'harassment', label: 'Harassment or threats' },
      { id: 'impersonation', label: 'Impersonation or faked images' },
      { id: 'privacy', label: 'Reveals someone\u2019s private details' },
      { id: 'graphic', label: 'Nudity, sexual content or gore' },
      { id: 'spam', label: 'Spam or scams' },
      { id: 'other', label: 'Something else' },
    ],
    privacyNote: 'This is Alpha software. Until further notice, consider all data stored here potentially leaky and do not store anything here that you would not like seeing in a debug data dump. Also posts, text and images are checked by automated moderation tools. Please post appropriately.',
    officialAccountHandle: 'norse_team', appealContact: 'empress@everheartempire.com',
    starterGroups: [
      { name: 'Introductions', description: 'New here? Say hello.' },
      { name: 'Bl\u00f3ts and gatherings', description: 'Plan and share rituals and meetups.' },
      { name: 'Lore and reading', description: 'Eddas, sagas and modern scholarship.' },
    ],
  },
  settings: {
    minimumAge: 18, inviteOnly: false, inviteValidDays: 14,
    features: { groups: true, circles: true, comments: true },
    limits: { bio: 500, post: 5000, comment: 2000, message: 2000 },
  },
};
export default pack;
