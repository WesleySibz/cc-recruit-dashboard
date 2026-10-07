// Plain-language help shown by the ? buttons. One place to edit the wording.
export const HELP = {
  desk: { title: 'My desk', text: 'Your own space: calendar, daily verse and notebook.\nClick Arrange to move or resize them. Rest the mouse on a widget for 1.5 seconds, then drag it. On a phone use the arrow buttons.\nTap ⤢ to open a widget full size.' },
  pipeline: { title: 'Pipeline', text: 'How many candidates are at each step, from Applied to Hired.\nTap a step to see those people.' },
  sources: { title: 'Where candidates come from', text: 'Which channels CVs arrive from: walk-ins, email, Facebook and so on.\nTap a bar to see the exact number.' },
  hires: { title: 'Hires by source', text: 'Which channels actually produce people you hire. Spend your effort where hires come from, not just where most CVs come from.' },
  attention: { title: 'Needs attention', text: 'Things to fix to stay within the law (POPIA) and fair hiring: missing consent, old records to delete, or offers made before checks were done.\nTap one to open that person.' },
  waiting: { title: 'Waiting on you', text: 'Candidates who have not been updated for 5 days or more. A quick call or a decision keeps good people from going elsewhere.' },
  checklist: { title: 'Verification checklist', text: 'Seven checks that confirm a CV is true: ID, right to work, qualifications, past jobs, references, criminal and credit record (only for cash roles).\nMark each one when done. Notes show who confirmed what.' },
  autoreview: { title: 'Automatic first review', text: 'When a CV arrives, the dashboard reads it and gives a score out of 100 using simple rules: matric, experience, contact details and whether it matches the job.\nIt only helps you sort. You always make the decision.' },
  travel: { title: 'Location & travel', text: 'How the person gets to work and what it costs. Flags appear if the shift ends late for someone using taxis, or if travel costs a big part of the pay.\nUse it to talk things through, not to turn people away.' },
  payday: { title: 'Pay day', text: 'Everyone to pay this month and how much.\nReview: add bonuses, incentives, overtime or expense refunds, or a deduction the employee agreed to in writing.\nPay: copy the details into your banking app, pay, then tap “I’ve paid”.\nThe money is only sent from your own bank.' },
  monthly: { title: 'Monthly reports', text: 'A summary of each month, created by itself on the last day and emailed to you as an Excel file. It never contains ID or bank numbers.' },
  storage: { title: 'Storage', text: 'How full the dashboard’s space is. Past the archive point, move older CVs onto your laptop. Choose your OneDrive or Google Drive folder so they also go to free cloud storage.' },
  inbox: { title: 'CV inbox', text: 'Connects to your Gmail so CVs sent by email become candidates by themselves. The email then moves to Gmail’s Bin, where it stays for 30 days.\nIf something isn’t a CV, press “Not a CV” and the email goes back to your inbox.' },
  sourcesTable: { title: 'Which sources work', text: 'For each source: how many applied, how many were hired, and how quickly. A high hire rate means good candidates come from there.' },
  stores: { title: 'Store comparison', text: 'The same numbers side by side for each store, so you can see where hiring is slow or where people leave.' },
}

// Guided tour: shown once on the first visit, and again from Settings → Appearance.
export const TOUR = [
  { target: '.brand-search, .mobile-bar', title: 'Find anyone quickly', text: 'Search candidates by name, ID number or phone from any page.' },
  { target: '.getting-started', title: 'Getting started', text: 'A few one-time steps. Each takes a few minutes. Tick them off in any order.' },
  { target: '.desk-wrap', title: 'Your desk', text: 'Calendar, daily verse and notebook. Click Arrange to move or resize them.' },
  { target: '.bell', title: 'Reminders', text: 'Pay-day reminders, the monthly report and other alerts appear here. They can also come to your Gmail.' },
  { target: '.nav a[href="#/candidates"]', title: 'Candidates', text: 'Everyone who applied, including CVs that arrive by email. Each has a checklist to confirm their CV is true.' },
  { target: '.nav a[href="#/payday"]', title: 'Pay day', text: 'Review pay, add bonuses and pay everyone step by step.' },
  { target: '.help-tip', title: 'Need help?', text: 'Tap any ? to see what a section is for, in plain words.' },
  { target: '.verse-corner, .verse-pill', title: 'Verse of the day', text: 'A King James verse chosen for the day: holidays, pay day, Sundays and your birthday. Minimise it with —.' },
]
