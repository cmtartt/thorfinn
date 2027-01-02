import type { CheckRulesInput } from '../check.ts';

const check: CheckRulesInput = {
  reviewed: false,
  about: 'A general-interest community for adults.',
  flag: ['Threats, harassment or cruelty aimed at a person', 'Hate against people for who they are', 'Scams and unwanted advertising'],
  allow: ['Swearing', 'Strong opinions', 'Bad writing, or writing made with AI'],
  examples: [{ text: 'Work from home, 900 a day, message me for the link!!!', reason: 'spam' }, { text: 'That film was damn awful.', reason: null }],
  samples: [{ text: 'Double your money by Friday, send a deposit to start.', reason: 'spam' }, { text: 'I completely disagree with you about gardening.', reason: null }],
  dailyLimit: 1000,
  pictures: {
    concerns: [
      { id: 'nudity', label: 'Nudity', reason: 'other', queueAt: 'medium', hideAt: 'high', low: ['Swimwear'], medium: ['See-through clothing'], high: ['Bare breasts or genitals', 'Anything sexual'] },
      { id: 'hate', label: 'Hate symbols', reason: 'hate', queueAt: 'medium', hideAt: 'high', low: ['A symbol that is only sometimes used for hate'], medium: ['A symbol often used for hate'], high: ['A symbol of a hate group'] },
    ],
    allow: ['Ordinary numbers', 'Bad drawing, or pictures made with AI'],
    samples: [{ name: 'a triangle', path: 'M50 20 L80 80 L20 80 Z', concern: 'hate', from: 'none', to: 'none' }],
    dailyLimit: 500,
  },
};
export default check;
