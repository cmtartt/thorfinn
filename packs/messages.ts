// Every sentence the app can show, in neutral wording. Screens never contain text of their own.
// {group} inserts the site's word; {group~} inserts it in lowercase. A pack can replace any
// sentence through its "messages" section.
export const defaultMessages = {
  // Signing in and joining
  sign_in: 'Sign in', sign_out: 'Sign out', continue: 'Continue',
  test_sign_in_title: 'Test sign-in', test_sign_in_hint: 'Test build only: any name signs you in as that person.', test_sign_in_name: 'Test name',
  appearance: 'Appearance', theme: 'Theme', mode: 'Light or dark', text_size: 'Text size', appearance_note: 'Saved on this device only.', appearance_note_joining: 'You can change these any time in Settings.',
  size_small: 'Small', size_standard: 'Standard', size_large: 'Large', size_larger: 'Larger', size_largest: 'Largest',
  mode_auto: 'Match device', mode_light: 'Light', mode_dark: 'Dark',
  sign_in_unavailable: 'Sign-in isn\u2019t connected on this build yet.',
  guidelines_title: 'Community guidelines', privacy_title: 'Privacy',
  join_title: 'Join {site}', join_intro: 'You\u2019ll need an invite code from the team.',
  invite_code: 'Invite code', handle: 'Handle', handle_hint: '3 to 30 letters, numbers or underscores. It doesn\u2019t need to be your real name.',
  display_name: 'Display name', display_name_hint: 'What people see. A nickname is fine.',
  confirm_age: 'I am {age} or older', confirm_guidelines: 'I\u2019ll follow the community guidelines', join_action: 'Create account',
  // Moving around
  nav_search: 'Search', nav_you: 'You', nav_settings: 'Settings', back: 'Back', skip_to_content: 'Skip to content',
  // Posting and the feed
  compose_prompt: 'What\u2019s on your mind?', compose_link: 'Add a link', compose_link_label: 'Link', compose_remove_link: 'Remove link',
  audience_label: 'Who can see this', audience_everyone: 'All members', audience_friends: '{friends} only', audience_group: 'In {name}',
  compose_action: 'Publish', characters_left: '{n} left',
  feed_empty_title: 'It\u2019s quiet here', feed_empty: 'Follow some people and what they share will show up here.', feed_find_people: 'Find people',
  group_created: 'started a new {group~}', read_more: 'Read more', load_more: 'Load more', refresh: 'Refresh',
  copy_link: 'Copy link', link_copied: 'Link copied', link_copy_failed: 'Couldn\u2019t copy. Here\u2019s the link:',
  comment_prompt: 'Write a {comment~}', comment_action: '{comment}', no_comments: 'No {comments~} yet.', comment_count_one: '1 {comment~}', comment_count: '{n} {comments~}',
  more_actions: 'More actions', delete: 'Delete', cancel: 'Cancel', close: 'Close', save: 'Save', saved: 'Saved.',
  delete_post_title: 'Delete this {post~}?', delete_comment_title: 'Delete this {comment~}?', delete_body: 'It disappears for everyone now and is erased for good after 30 days.',
  // People
  search_label: 'Search for people, {groups~} and {circles~}', search_hint: 'Any part of a handle, display name or title.', search_none: 'Nothing found.', search_people: 'People', people_requests: 'Requests', people_requests_n: 'Requests ({n})',
  requests_empty: 'No requests waiting.', list_empty: 'Nobody here yet.', requested_you: 'Sent you a {friend~} request', request_waiting: 'Waiting for their answer',
  followers_private: 'Only you can see this list.', remove_follower: 'Remove',
  joined: 'Joined {date}', follows_you: 'Follows you', no_posts: 'Nothing here that you can see yet.',
  add_friend: 'Add {friend~}', cancel_request: 'Cancel request', accept: 'Accept', decline: 'Decline', unfriend: 'Unfriend',
  unfriend_title: 'Unfriend {name}?', unfriend_body: 'You\u2019ll both stop following each other. They won\u2019t be told.',
  unmute: 'Un{mute~}', muted_note: 'You\u2019ve muted this person, so they don\u2019t appear in your feed.',
  block_title: 'Block {name}?', block_body: 'You won\u2019t see each other anywhere. Any friendship ends, and they won\u2019t be told.', unblock: 'Unblock',
  not_found_title: 'Not available', not_found: 'This doesn\u2019t exist, or you can\u2019t see it.',
  // Groups and circles. {kind} is the site's word for whichever this is.
  yours: 'Yours', discover: 'Discover', new_kind: 'New {kind~}', none_yours: 'You haven\u2019t joined any {kinds~} yet.', none_discover: 'No others to show right now.',
  name: 'Name', description: 'Description', create: 'Create', invitations: 'Invitations', invited_by: 'Invited by {name}', invited_you: 'You\u2019ve been invited',
  join: 'Join', ask_to_join: 'Ask to join', ask_title: 'Ask to join {name}', ask_note: 'A note for the people who run it (optional)', ask_send: 'Send request',
  asked: 'You\u2019ve asked to join. The people who run it will decide.', leave: 'Leave', leave_title: 'Leave {name}?', leave_body: 'You\u2019ll lose access to what\u2019s shared inside. What you posted there stays unless you delete it.',
  join_mode: 'How people join', mode_invite: 'Invite only', mode_approval: 'Ask to join', mode_open: 'Open to everyone',
  mode_invite_hint: 'Hidden from everyone except members and people you invite.', mode_approval_hint: 'Listed by name and description. You decide who gets in.', mode_open_hint: 'Listed, and any member of the site can join.',
  members_only: 'Join to see posts and members.', tab_about: 'About', tab_manage: 'Manage', rules: 'Rules', no_rules: 'No rules of its own. The community guidelines still apply.', rules_note: 'These add to the community guidelines and never replace them.',
  welcome_message: 'Welcome message', welcome_hint: 'New members see this for their first week.', accent: 'Color', owner_title: 'Title for the person who leads', moderator_title: 'Title for moderators', title_hint: 'Leave empty for \u201c{default}\u201d. This only changes the name, not what they can do.',
  invite_people: 'Invite someone', invite: 'Invite', invited: 'Invited', withdraw: 'Withdraw', pending_invites: 'Waiting for an answer', join_requests: 'Asking to join', group_bans: 'Banned', lift_ban: 'Lift ban',
  make_moderator: 'Make moderator', make_member: 'Remove as moderator', make_owner: 'Hand over to them', make_owner_title: 'Hand over to {name}?', make_owner_body: 'They\u2019ll be in charge and you\u2019ll become a moderator. Only they can hand it back.',
  ban: 'Ban', ban_title: 'Ban {name}?', ban_body: 'They\u2019ll be removed and can\u2019t come back unless the ban is lifted. They\u2019ll see your reason.', ban_reason: 'Reason',
  delete_group: 'Delete {kind~}', delete_group_title: 'Delete {name}?', delete_group_body: 'It disappears for everyone, along with everything posted in it. This can\u2019t be undone.',
  // Pictures
  photo_change: 'Change picture', photo_add: 'Add a picture', photo_remove: 'Remove picture', photo_title: 'Your picture', photo_choose: 'Choose a picture', photo_use: 'Use this picture', photo_zoom: 'Zoom',
  photo_move: 'Drag to move the picture, or use the arrow keys.', photo_privacy: 'Your location and other hidden details are removed before it\u2019s uploaded.', photo_web_only: 'For now, pictures can only be changed on the website.',
  // Reporting
  report_title: 'Report to the moderators', report_reason: 'What\u2019s wrong?', report_note: 'Anything they should know? (optional)', report_action: 'Send report',
  report_done: 'Thank you. A moderator will look at it. The person won\u2019t be told who reported them.',
  // Settings
  edit_profile: 'Edit profile', bio: 'About you', blocked_people: 'Blocked people', muted_people: 'Muted people',
  delete_account: 'Delete account', delete_account_body: 'Your profile and everything you\u2019ve shared disappear right away and are erased within 30 days. This can\u2019t be undone.',
  delete_account_confirm: 'Type your handle to confirm',
  // Bans
  banned_title: 'Your account is banned', banned_reason: 'Reason given', banned_appeal: 'To appeal, write to {contact}.',
  // When something goes wrong
  try_again: 'Try again', error_generic: 'Something went wrong. Please try again.', error_offline: 'Can\u2019t reach the site. Check your connection and try again.',
  error_invalid_input: 'Something in the form isn\u2019t right. Check it and try again.', error_invalid_invite: 'That invite code isn\u2019t valid. It may have been used or expired.',
  error_handle_unavailable: 'That handle is taken. Try another.', error_too_many_requests: 'You\u2019re going a bit fast. Wait a while and try again.',
  error_group_banned: 'You\u2019ve been banned from here.', error_owner_must_transfer: 'You lead this one. Hand it over to someone else first, or delete it.', error_already_member: 'They\u2019re already a member.', error_already_banned: 'They\u2019re banned from here. Lift the ban first.',
  error_unreadable_picture: 'That file can\u2019t be used. Try a JPEG, PNG or WebP picture.', error_too_large: 'That file is too big.',
  error_last_admin: 'You\u2019re the only admin. Make someone else an admin first.', error_not_found: 'This doesn\u2019t exist, or you can\u2019t see it.',
} as const;
export type MessageKey = keyof typeof defaultMessages;
