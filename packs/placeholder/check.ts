import type { CheckRules } from '../check.ts';

const check: CheckRules = {
  reviewed: false,
  about: 'A general-interest community for adults.',
  flag: ['Threats, harassment or cruelty aimed at a person', 'Hate against people for who they are', 'Scams and unwanted advertising'],
  allow: ['Swearing', 'Strong opinions', 'Bad writing, or writing made with AI'],
  examples: [{ text: 'Work from home, 900 a day, message me for the link!!!', reason: 'spam' }, { text: 'That film was damn awful.', reason: null }],
  samples: [{ text: 'Double your money by Friday, send a deposit to start.', reason: 'spam' }, { text: 'I completely disagree with you about gardening.', reason: null }],
  dailyLimit: 1000,
};
export default check;
