import type { LegalTexts } from './index';

export const en: LegalTexts = {
  draft: 'Draft. Not reviewed by a lawyer yet, details in square brackets are missing.',
  missing: { name: 'add name', address: 'add postal address', email: 'add e-mail', region: 'add region', logDays: 'add number' },
  docs: {
    privacy: {
      title: 'Privacy policy',
      sections: [
        { title: 'In short', list: [
          'SprintLog stores your training and the body data you enter, so you have them on every device.',
          'No ads, no tracking, no selling of data.',
          'The AI coach is optional. Training and health data go to Anthropic (USA) only after you agree.',
          'You can delete your account and all data yourself at any time in the settings.',
        ] },
        { title: 'Who is responsible', text: ['{name}, {address}. E-mail: {email}'] },
        { title: 'What we store', list: [
          'Account: username, password (only as a hash, not readable), an e-mail address if you add one, recovery codes (as a hash).',
          'Training: workouts, sets, notes, plans, goals, routines, fitness tests, matches, your own exercises.',
          'Health, as far as you enter it: body weight, protein, sleep, energy, soreness, mood, pain, injuries, resting heart rate, heart rate variability, steps.',
          'Apple Health (iPhone app only, and only if you allow it): sleep, resting heart rate, heart rate variability, steps and workouts. The app writes nothing to Apple Health and never uses this data for advertising.',
          'Athlete profile and coach memory: position, year of birth, height, weight, goals, injuries, equipment and what the coach should remember.',
          'Technical data: time, function called, response time, app version and user number of each request. Our host also sees your IP address. To stop password guessing, the server counts requests per IP address; for this it is only kept in memory for a short time.',
        ] },
        { title: 'Why, and on what legal basis', list: [
          'Account and training: to provide the app (Art. 6(1)(b) GDPR).',
          'Health data: only with your explicit consent (Art. 9(2)(a) GDPR).',
          'AI coach: only with your separate explicit consent (Art. 9(2)(a) and Art. 49(1)(a) GDPR).',
          'Logs and error reports: to keep the app secure and stable (Art. 6(1)(f) GDPR).',
        ] },
        { title: 'AI coach (Anthropic)', text: [
          'When you ask the coach, have a plan or an analysis created, or have a plan translated, our server sends to Anthropic (Claude): your question, the latest chat messages, a summary of your training, your athlete profile, the coach memory and the training and health values needed for the answer. We do not send your username, e-mail or password. Do not write anything into the chat that does not belong there.',
          'According to Anthropic, this data is usually deleted within 30 days and is not used to train its models. Anthropic may process it in the USA, based on the EU standard contractual clauses.',
          'Without your consent everything else in the app works as usual. You can withdraw it in the settings under "Account", section "Privacy".',
        ] },
        { title: 'Who processes data for us', list: [
          'Render (app server), region: {region}.',
          'Supabase (database), region: {region}.',
          'GitHub (encrypted backup of the database).',
          'Sentry (error reports, stored in the EU): technical error, app version and user number, no training data.',
          'Brevo (sending e-mails): only if you add an e-mail address.',
          'Google (Gmail, our mailbox): only if you write to us, for example with "Report a problem". The mail contains app version, language, look, screen size and browser; you see all of it before sending and can delete it.',
          'Anthropic (AI coach): only with your consent.',
        ], text: ['Some of these providers are based in the USA or have parent companies there. Transfers rely on standard contractual clauses or the EU-US Data Privacy Framework.'] },
        { title: 'How long', list: [
          'Your data stays stored until you delete it or your account.',
          'Encrypted backups are deleted after 30 days. Until then, deleted data may still be contained in them.',
          'Logs of our host: {logDays} days.',
        ] },
        { title: 'On your device', text: [
          'So that the app works offline, it stores your training, settings and the coach chat on your device. Logging out deletes training and chat; workouts that have not been sent yet are kept until you log in again. There are only the cookies technically needed to stay logged in.',
        ] },
        { title: 'Your rights', list: [
          'Access and portability: export as CSV or JSON in the settings, anything else by e-mail.',
          'Correction and deletion: directly in the app.',
          'Withdraw consent: at any time, for the future. For the AI coach with a switch. Storing health data ends when you delete your account.',
          'Restriction and objection: by e-mail to {email}.',
          'Complaint to a data protection authority.',
        ] },
        { title: 'Age', text: ['SprintLog is for people aged 16 and over.'] },
      ],
    },
    imprint: {
      title: 'Legal notice',
      sections: [
        { title: 'Information according to § 5 DDG (Germany)', text: ['{name}', '{address}'] },
        { title: 'Contact', text: ['E-mail: {email}'] },
        { title: 'No medical advice', text: ['SprintLog is not a medical device. Advice from the app and the AI coach does not replace a doctor or physiotherapist. If you have pain or symptoms, get examined.'] },
      ],
    },
    delete: {
      title: 'Delete your account',
      sections: [
        { title: 'In the app', list: ['Open the settings.', 'Tap "Account".', 'Tap "Delete account & all data" at the very bottom.', 'Confirm with your password.'] },
        { title: 'Without the app', text: ['Log in on this website in your browser and do the same. If you can no longer get into your account, write to {email} and give your username.'] },
        { title: 'What is deleted', text: ['Account, workouts, health data, plans, profile, coach memory and consents: immediately and permanently. They disappear from encrypted backups after 30 days at the latest.'] },
      ],
    },
  },
};
