// The content of the demo data (`npm run db:seed:demo`, see demo-seed.ts): the people,
// teams, categories, knowledge base articles and ticket stories of "Brightwater Logistics",
// a made-up logistics company. Plain data only; demo-seed.ts turns it into database rows.
//
// Placeholders in ticket texts, filled in by demo-seed.ts:
//   {place}          a meeting room, floor or site, so repeated stories differ a little
//   {@team}          an @-mention of the ticket's team (the app's mention format)
//   {@desk} {@net} {@apps}   an @-mention of that team
//   {@colleague}     an @-mention of another member of the ticket's team
//   {article:key}    a link to the knowledge base article with that key
import type { Role, TicketPriority } from '@stubbi/shared';

export const COMPANY = 'Brightwater Logistics';

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export type DemoPerson = {
  /** A short name the stories and teams below use to point at this person. */
  key: string;
  email: string;
  fullName: string;
  role: Role;
  /** True: must choose a new password at the first login (like the normal seed's requester). */
  mustChangePassword?: boolean;
};

// The first three are exactly the accounts of the normal seed (prisma/seed.ts), so the
// README's table and the end-to-end tests work the same with the demo data.
export const PEOPLE: DemoPerson[] = [
  { key: 'ada', email: 'admin@stubbi.local', fullName: 'Ada Admin', role: 'ADMIN' },
  { key: 'sam', email: 'support@stubbi.local', fullName: 'Sam Support', role: 'SUPPORT' },
  {
    key: 'rita',
    email: 'requester@stubbi.local',
    fullName: 'Rita Requester',
    role: 'REQUESTER',
    mustChangePassword: true,
  },
  // A second requester who can log in straight away (no new password needed).
  { key: 'emil', email: 'employee@stubbi.local', fullName: 'Emil Employee', role: 'REQUESTER' },

  // The rest of the IT team.
  {
    key: 'clara',
    email: 'clara.weiss@brightwater.example',
    fullName: 'Clara Weiss',
    role: 'ADMIN',
  },
  { key: 'lena', email: 'lena.hofer@brightwater.example', fullName: 'Lena Hofer', role: 'SUPPORT' },
  {
    key: 'marco',
    email: 'marco.bianchi@brightwater.example',
    fullName: 'Marco Bianchi',
    role: 'SUPPORT',
  },
  {
    key: 'priya',
    email: 'priya.nair@brightwater.example',
    fullName: 'Priya Nair',
    role: 'SUPPORT',
  },
  {
    key: 'tom',
    email: 'tom.fischer@brightwater.example',
    fullName: 'Tom Fischer',
    role: 'SUPPORT',
  },
  {
    key: 'jonas',
    email: 'jonas.berg@brightwater.example',
    fullName: 'Jonas Berg',
    role: 'SUPPORT',
  },

  // Everyone else at Brightwater: dispatch, warehouse, finance, sales, HR.
  {
    key: 'anna',
    email: 'anna.keller@brightwater.example',
    fullName: 'Anna Keller',
    role: 'REQUESTER',
  },
  {
    key: 'ben',
    email: 'ben.okafor@brightwater.example',
    fullName: 'Ben Okafor',
    role: 'REQUESTER',
  },
  {
    key: 'carla',
    email: 'carla.mendes@brightwater.example',
    fullName: 'Carla Mendes',
    role: 'REQUESTER',
  },
  {
    key: 'david',
    email: 'david.novak@brightwater.example',
    fullName: 'David Novak',
    role: 'REQUESTER',
  },
  {
    key: 'elif',
    email: 'elif.yilmaz@brightwater.example',
    fullName: 'Elif Yilmaz',
    role: 'REQUESTER',
  },
  {
    key: 'frank',
    email: 'frank.weber@brightwater.example',
    fullName: 'Frank Weber',
    role: 'REQUESTER',
  },
  {
    key: 'greta',
    email: 'greta.lindqvist@brightwater.example',
    fullName: 'Greta Lindqvist',
    role: 'REQUESTER',
  },
  {
    key: 'hannah',
    email: 'hannah.schmid@brightwater.example',
    fullName: 'Hannah Schmid',
    role: 'REQUESTER',
  },
  {
    key: 'ivan',
    email: 'ivan.petrov@brightwater.example',
    fullName: 'Ivan Petrov',
    role: 'REQUESTER',
  },
  {
    key: 'julia',
    email: 'julia.costa@brightwater.example',
    fullName: 'Julia Costa',
    role: 'REQUESTER',
  },
  {
    key: 'kemal',
    email: 'kemal.aydin@brightwater.example',
    fullName: 'Kemal Aydin',
    role: 'REQUESTER',
  },
  {
    key: 'laura',
    email: 'laura.brenner@brightwater.example',
    fullName: 'Laura Brenner',
    role: 'REQUESTER',
  },
  {
    key: 'mats',
    email: 'mats.eriksson@brightwater.example',
    fullName: 'Mats Eriksson',
    role: 'REQUESTER',
  },
  { key: 'nora', email: 'nora.haas@brightwater.example', fullName: 'Nora Haas', role: 'REQUESTER' },
  {
    key: 'oliver',
    email: 'oliver.grant@brightwater.example',
    fullName: 'Oliver Grant',
    role: 'REQUESTER',
  },
];

// ---------------------------------------------------------------------------
// Teams and categories
// ---------------------------------------------------------------------------

export type DemoTeam = { key: 'desk' | 'net' | 'apps'; name: string; members: string[] };

export const TEAMS: DemoTeam[] = [
  { key: 'desk', name: 'Service Desk', members: ['sam', 'lena', 'tom', 'priya'] },
  { key: 'net', name: 'Network & Infrastructure', members: ['marco', 'jonas', 'sam'] },
  { key: 'apps', name: 'Business Applications', members: ['priya', 'clara', 'tom'] },
];

/** Each category's team gets its new tickets in its queue; null = no team (Unassigned). */
export const CATEGORIES: { name: string; team: DemoTeam['key'] | null }[] = [
  // The normal seed's five, with the same names.
  { name: 'Hardware', team: 'desk' },
  { name: 'Software', team: 'apps' },
  { name: 'Account & access', team: 'desk' },
  { name: 'Network', team: 'net' },
  { name: 'Other', team: null },
  // Three more for a logistics company.
  { name: 'Printing', team: 'desk' },
  { name: 'Email & calendar', team: 'apps' },
  { name: 'Security', team: null },
];

type SlaTimes = { responseMinutes: number; resolutionMinutes: number };

const HOURS = 60;
const DAYS = 24 * HOURS;

/**
 * Categories with their own SLA times (ADR-013); every other category uses the default
 * table. First response / resolution, in minutes.
 */
export const CATEGORY_SLA: Record<string, Record<TicketPriority, SlaTimes>> = {
  // Incidents are answered and handled fast.
  Security: {
    URGENT: { responseMinutes: 15, resolutionMinutes: 4 * HOURS },
    HIGH: { responseMinutes: 1 * HOURS, resolutionMinutes: 8 * HOURS },
    MEDIUM: { responseMinutes: 4 * HOURS, resolutionMinutes: 1 * DAYS },
    LOW: { responseMinutes: 8 * HOURS, resolutionMinutes: 3 * DAYS },
  },
  // Someone locked out can't work: a quick first answer.
  'Account & access': {
    URGENT: { responseMinutes: 30, resolutionMinutes: 8 * HOURS },
    HIGH: { responseMinutes: 1 * HOURS, resolutionMinutes: 1 * DAYS },
    MEDIUM: { responseMinutes: 2 * HOURS, resolutionMinutes: 3 * DAYS },
    LOW: { responseMinutes: 4 * HOURS, resolutionMinutes: 5 * DAYS },
  },
  // Spare parts take time: longer to resolve.
  Hardware: {
    URGENT: { responseMinutes: 1 * HOURS, resolutionMinutes: 1 * DAYS },
    HIGH: { responseMinutes: 4 * HOURS, resolutionMinutes: 3 * DAYS },
    MEDIUM: { responseMinutes: 8 * HOURS, resolutionMinutes: 5 * DAYS },
    LOW: { responseMinutes: 1 * DAYS, resolutionMinutes: 10 * DAYS },
  },
};

// ---------------------------------------------------------------------------
// Knowledge base
// ---------------------------------------------------------------------------

export type DemoArticle = {
  key: string;
  title: string;
  category: string;
  body: string;
  isPublished?: boolean;
  isInternal?: boolean;
  author: string;
};

export const ARTICLES: DemoArticle[] = [
  {
    key: 'vpn',
    title: 'Fix VPN disconnections when working from home',
    category: 'Network',
    author: 'marco',
    body: `If the VPN drops every few minutes, the cause is almost always the home network, not the VPN itself.

## Try these steps in order

1. Restart your router and wait two minutes.
2. In the VPN client, choose **Settings → Reset profile** and sign in again.
3. Connect with a cable instead of Wi-Fi, if you can.
4. If you use a mobile hotspot, switch it to the 5 GHz band.

## Still dropping?

Open a ticket in the category *Network* and add the log file. You find it here:

\`\`\`
C:\\ProgramData\\BrightVPN\\logs\\client.log
\`\`\`
`,
  },
  {
    key: 'printer-add',
    title: 'Add a network printer on Windows',
    category: 'Printing',
    author: 'lena',
    body: `Every floor has a printer named after its floor, e.g. **PRN-2F** on the 2nd floor.

1. Open *Settings → Bluetooth & devices → Printers & scanners*.
2. Click **Add device** and wait a moment.
3. If your printer does not appear, click *Add manually* and enter \`\\\\print01\\PRN-2F\`.

The driver installs by itself. Printing from home works only over the VPN.`,
  },
  {
    key: 'printer-jam',
    title: 'Clear a paper jam on the floor printers',
    category: 'Printing',
    author: 'tom',
    body: `The display shows where the paper is stuck (tray 1, tray 2 or the output).

- Open the side door **slowly** and pull the paper out in the direction of the arrows.
- Never use scissors or a letter opener: a torn piece stays inside and causes the next jam.
- Fan the paper stack before you put it back.

If the printer jams more than twice a day, please open a ticket: the rollers may need replacing.`,
  },
  {
    key: 'dock',
    title: 'Docking station: external monitors stay black',
    category: 'Hardware',
    author: 'sam',
    body: `1. Unplug the docking station from the power for 30 seconds (this resets it).
2. Connect the dock to the laptop **before** you open the lid.
3. Press <kbd>Win</kbd> + <kbd>P</kbd> and choose *Extend*.

If only one monitor works, check that both cables are plugged into the dock, not into the laptop.`,
  },
  {
    key: 'password',
    title: 'Reset your password and unlock your account',
    category: 'Account & access',
    author: 'lena',
    body: `After five wrong passwords your account is locked for 30 minutes.

- **Forgot it?** Use *Reset password* on the sign-in page; you need your registered phone.
- **Locked and in a hurry?** Call the Service Desk on extension **4400**; we unlock it while you wait.

Your new password needs at least 12 characters. Don't reuse one of your last five.`,
  },
  {
    key: 'mfa',
    title: 'Move the authenticator app to a new phone',
    category: 'Account & access',
    author: 'priya',
    body: `Do this **before** you reset or hand in the old phone.

1. Install the authenticator app on the new phone.
2. On your computer, open *My account → Security info* and choose **Add sign-in method**.
3. Scan the QR code with the new phone and confirm the test notification.
4. Remove the old phone from the list.

Old phone already gone? Open a ticket in *Account & access*; we will verify who you are by phone.`,
  },
  {
    key: 'phishing',
    title: 'How to recognise and report phishing emails',
    category: 'Security',
    author: 'marco',
    body: `Phishing emails try to get your password or make you open a harmful attachment.

## Warning signs

- Pressure: "your account will be closed today".
- The sender's address does not match the company it claims to be (e.g. \`dhl-support@mail-check.net\`).
- Links whose address (hover over them!) leads somewhere unexpected.
- Unexpected invoices, delivery notes or "voicemail" attachments.

## What to do

1. Don't click, don't reply.
2. Use **Report phishing** in Outlook.
3. If you already clicked or entered your password: open an **urgent** ticket in *Security* right away.`,
  },
  {
    key: 'shared-mailbox',
    title: 'Open a shared mailbox in Outlook',
    category: 'Email & calendar',
    author: 'priya',
    body: `Once you have access (ask your team lead to request it), the mailbox appears in Outlook by itself within an hour.

To send **from** the shared address, click *From* in a new email and choose the mailbox, e.g. \`dispatch@brightwater.example\`.`,
  },
  {
    key: 'calendar',
    title: 'Share your calendar with colleagues',
    category: 'Email & calendar',
    author: 'tom',
    body: `1. In Outlook, right-click your calendar and choose **Sharing permissions**.
2. Add the colleague and choose what they may see: *Can view when I'm busy*, *Can view titles and locations* or *Can view all details*.

Assistants who need to accept invitations for you need *Delegate* rights.`,
  },
  {
    key: 'onedrive',
    title: 'OneDrive sync problems: what to try first',
    category: 'Software',
    author: 'priya',
    body: `- **Stuck on "Processing changes"**: pause syncing for 2 minutes, then resume.
- **Red cross on a file**: the name contains a character OneDrive doesn't allow (\`" * : < > ? / \\ |\`), or the path is longer than 400 characters.
- **Nothing helps**: right-click the cloud icon → *Settings* → *Account* → **Unlink this PC**, then sign in again. Your files stay where they are.`,
  },
  {
    key: 'wifi',
    title: 'Wi-Fi in meeting rooms: staff and guest network',
    category: 'Network',
    author: 'jonas',
    body: `| Network | For | Password |
|---|---|---|
| BW-Staff | Company laptops and phones | Signs in by itself |
| BW-Guest | Visitors | Changes every Monday, shown on the reception screen |

Video calls work best on **BW-Staff**. If a room is slow, tell us the room name and the time; we can see the access point's load afterwards.`,
  },
  {
    key: 'onboarding',
    title: 'Onboarding checklist for new employees',
    category: 'Account & access',
    author: 'clara',
    isInternal: true,
    body: `Internal: what the Service Desk prepares before someone's first day.

- [ ] Account and mailbox (template from the department)
- [ ] Groups for shared folders, as listed in the request
- [ ] Laptop from stock, imaged and labelled with the asset number
- [ ] Phone and SIM (only field staff and team leads)
- [ ] FleetPlan user for dispatch and warehouse staff (ask Business Applications)

Hand over the laptop personally and set up the authenticator app together.`,
  },
  {
    key: 'scanners',
    title: 'Warehouse handheld scanners: restart the access points',
    category: 'Network',
    author: 'marco',
    isInternal: true,
    body: `Internal. When scanners in warehouse B lose their connection all at once:

1. Check the controller: \`https://wlc01.brightwater.example\` → *Access points* → filter "WH-B".
2. If an access point shows *Disconnected*, restart its switch port:

\`\`\`
ssh admin@sw-whb-01
interface gi1/0/14
shutdown
no shutdown
\`\`\`

3. The scanners reconnect within a minute. Tell the shift lead.`,
  },
  {
    key: 'software-requests',
    title: 'Software requests: what we install and how long it takes',
    category: 'Software',
    author: 'priya',
    isPublished: false,
    body: `Draft. Standard software (list below) is installed within one working day. Anything else needs approval from your team lead and a licence check, which takes up to a week.

- Microsoft 365 apps, Teams
- Adobe Acrobat Reader (Pro on request)
- Power BI Desktop
- Notepad++, 7-Zip`,
  },
  {
    key: 'fleetplan',
    title: 'FleetPlan TMS: known errors and workarounds',
    category: 'Software',
    author: 'clara',
    isPublished: false,
    isInternal: true,
    body: `Draft, internal.

| Error | Cause | Workaround |
|---|---|---|
| \`ERR-CONN-17 connection lost\` | Session timeout after 30 min idle | Log in again; nothing is lost |
| Delivery note won't save | Field *Pallets* empty | Enter 0 |
| Slow route planning | Nightly import still running (before 6:30) | Wait or plan after 6:30 |`,
  },
];

// ---------------------------------------------------------------------------
// Ticket stories
// ---------------------------------------------------------------------------

/**
 * One kind of problem. demo-seed.ts uses each story for a few tickets (with different
 * people, dates and endings) and takes the texts below for each step it plays through.
 */
export type DemoStory = {
  key: string;
  category: string;
  priority: TicketPriority;
  /** Different wordings, so the same problem doesn't look copied in the list. */
  titles: string[];
  description: string;
  /** Support's first public reply. */
  reply: string;
  /** Support's question when the ticket waits for the requester. */
  question: string;
  /** The requester's answer. */
  answer: string;
  /** An internal note for the team (may @-mention people and teams). */
  note?: string;
  /** The comment that comes with "Resolved". */
  solution: string;
};

export const STORIES: DemoStory[] = [
  // ---- Hardware ----
  {
    key: 'laptop-noboot',
    category: 'Hardware',
    priority: 'HIGH',
    titles: [
      'Laptop does not start after Windows update',
      'Laptop stuck on black screen since the update',
      'Notebook won\u2019t boot this morning',
    ],
    description:
      'My laptop installed updates last night. Now it shows the logo, then the screen goes black and nothing happens. I already held the power button for 10 seconds. I have a customer call at 2 pm.',
    reply:
      'Thanks for the details. Could you bring the laptop to the Service Desk on the ground floor? We will have a look straight away.',
    question: 'Does the laptop show anything when you press F12 right after switching it on?',
    answer: 'With F12 I get a blue menu with "Boot options". Should I choose something there?',
    note: 'Looks like the failed BitLocker update again. {@colleague} can you prepare a spare laptop just in case?',
    solution:
      'The update had stopped halfway. We rolled it back and installed it again; the laptop starts normally now. Your files were not affected.',
  },
  {
    key: 'dock',
    category: 'Hardware',
    priority: 'MEDIUM',
    titles: [
      'Second monitor not detected on docking station',
      'External screens stay black with the dock',
    ],
    description:
      'At my desk at {place} only the laptop screen works. Both external monitors say "no signal". It worked fine last week.',
    reply: 'Please try the steps in {article:dock} first; that fixes most of these cases.',
    question:
      'Which docking station model is it? The name is printed on the bottom (e.g. "USB-C Dock Gen 2").',
    answer: 'It says "Thunderbolt Dock Gen 2". Unplugging it from power did not help.',
    solution: 'The dock needed a firmware update. Installed it remotely; both monitors work again.',
  },
  {
    key: 'battery',
    category: 'Hardware',
    priority: 'LOW',
    titles: ['Laptop battery lasts only an hour', 'Battery drains very fast'],
    description:
      'My laptop battery goes from 100 % to 10 % in about an hour, even when I only write emails. The laptop is about three years old.',
    reply: 'Thanks. We will check the battery health report remotely this afternoon.',
    question:
      'Could you leave the laptop switched on and connected to the network until 4 pm, so we can run the battery report?',
    answer: 'Sure, it is on and connected.',
    solution:
      'The battery had only 48 % of its original capacity left. We replaced it; you can pick the laptop up at the Service Desk.',
  },
  {
    key: 'spill',
    category: 'Hardware',
    priority: 'HIGH',
    titles: ['Coffee spilled over laptop keyboard', 'Several keys stopped working after a spill'],
    description:
      'I knocked over my coffee and some of it went onto the keyboard. Now the keys E, R and T don\u2019t work. The laptop still runs.',
    reply:
      'Please shut it down and don\u2019t switch it on again. Bring it to the Service Desk; we will give you a replacement laptop for today.',
    question: 'Is all your work saved in OneDrive, or are there files only on the laptop?',
    answer: 'Everything should be in OneDrive, except maybe the Downloads folder.',
    note: 'Replacement from stock: asset BW-NB-0412. Old one goes to repair. {@colleague} please copy the Downloads folder first.',
    solution:
      'You have a replacement laptop with all your files. The damaged one is being repaired under warranty.',
  },
  {
    key: 'webcam',
    category: 'Hardware',
    priority: 'MEDIUM',
    titles: ['Webcam not working in Teams', 'Camera shows a black picture in meetings'],
    description:
      'In Teams meetings my camera only shows a black picture. The little light next to it is on.',
    reply:
      'Thanks. Could you check whether the privacy slider above the camera is open? It is easy to miss.',
    question: 'Does the camera work in the Windows "Camera" app?',
    answer: 'In the Camera app it works. Only Teams shows black.',
    solution:
      'Teams was set to use a virtual camera from an old plug-in. We removed the plug-in and chose the built-in camera.',
  },
  {
    key: 'monitor-request',
    category: 'Hardware',
    priority: 'LOW',
    titles: ['Request for a second monitor', 'Could I get an additional screen?'],
    description:
      'I compare route plans and spreadsheets all day. A second monitor would help a lot. My team lead agrees.',
    reply: 'We have monitors in stock. We will bring one to your desk.',
    question: 'Which day this week suits you for the set-up?',
    answer: 'Thursday morning would be perfect.',
    solution: 'The second monitor is installed and set up as an extended screen.',
  },
  // ---- Software ----
  {
    key: 'excel',
    category: 'Software',
    priority: 'MEDIUM',
    titles: [
      'Excel crashes when opening the monthly freight report',
      'Excel closes itself with large workbooks',
    ],
    description:
      'When I open the freight cost report (about 40 MB), Excel freezes for a minute and then closes. Smaller files work.',
    reply:
      'Thanks, we are looking into it. Do other colleagues have the same problem with this file?',
    question:
      'Could you send us the exact error from *File \u2192 Account \u2192 About Excel* (the version number)?',
    answer: 'Version 2408, build 17928.20156. Laura from Finance has the same problem.',
    note: 'Both on the 32-bit version. {@colleague} we should move Finance to 64-bit Office this month.',
    solution:
      'We installed the 64-bit version of Office, which can use more memory. The report opens in a few seconds now.',
  },
  {
    key: 'acrobat',
    category: 'Software',
    priority: 'LOW',
    titles: ['Adobe Acrobat licence expired', 'Need an Acrobat Pro licence to edit PDFs'],
    description:
      'Acrobat says my trial has expired. I need to edit and sign PDF contracts with carriers several times a week.',
    reply: 'Thanks. Licences need a short approval from your team lead; we have asked them.',
    question: 'Is a licence for you alone enough, or does someone else in your team need one too?',
    answer: 'Just me for now, thank you.',
    solution: 'The licence is assigned to your account. Please sign out of Acrobat and in again.',
  },
  {
    key: 'fleetplan',
    category: 'Software',
    priority: 'URGENT',
    titles: [
      'FleetPlan: "connection lost" when booking shipments',
      'FleetPlan error when saving delivery notes',
      'Cannot save tours in FleetPlan',
    ],
    description: `Since about 9:00 FleetPlan shows this when we save a booking:

\`\`\`
ERR-CONN-17 connection lost (session 4f1a)
\`\`\`

The whole dispatch team at {place} is affected. Trucks are waiting to be loaded.`,
    reply: 'We are on it. Please don\u2019t log out; we are checking the server right now.',
    question: 'Does it still happen if you log out of FleetPlan and in again?',
    answer: 'After logging in again it works for a few minutes, then the error comes back.',
    note: '{@apps} the FleetPlan app server has 100 % CPU. {@net} could you check the load balancer, please? Vendor ticket opened.',
    solution:
      'A stuck import job blocked the FleetPlan server. We stopped it and restarted the service; bookings save normally again.',
  },
  {
    key: 'install',
    category: 'Software',
    priority: 'LOW',
    titles: [
      'Please install Power BI Desktop',
      'Install request: Notepad++',
      'Need 7-Zip for customer files',
    ],
    description:
      'Could you please install this on my laptop? I need it for reports from the warehouse system.',
    reply: 'Sure. This is on our standard list, so it will be installed today.',
    question: 'Should we install it now, or is a restart this evening better for you?',
    answer: 'Now is fine, I can restart at lunch.',
    solution: 'Installed. You find it in the Start menu.',
  },
  {
    key: 'teams',
    category: 'Software',
    priority: 'MEDIUM',
    titles: ['Teams keeps signing me out', 'Teams asks me to log in several times a day'],
    description:
      'Since Monday Teams signs me out two or three times a day, and I miss calls from drivers.',
    reply: 'Thanks. We will clear the Teams cache on your laptop remotely.',
    question: 'Do you also use Teams on your phone, and does the phone get signed out as well?',
    answer: 'Only the laptop. The phone works fine.',
    solution:
      'An old saved password was causing it. We removed it from the Windows credential manager; Teams stays signed in now.',
  },
  {
    key: 'onedrive',
    category: 'Software',
    priority: 'MEDIUM',
    titles: [
      'OneDrive stuck on "processing changes"',
      'OneDrive doesn\u2019t sync my files any more',
    ],
    description: `OneDrive has been showing "Processing changes" for two days. What I tried:

- restarted the laptop
- paused and resumed syncing

New files from colleagues don't appear.`,
    reply:
      'Thanks for trying those already. Please also have a look at {article:onedrive}; if that doesn\u2019t help, we will take over.',
    question: 'Is there a red cross on any file in the OneDrive folder? If so, which one?',
    answer: 'Yes, one file: "Tour plan Q3: final?.xlsx".',
    solution:
      'The question mark and the colon in that file name were blocking the sync. We renamed it, and everything is synced again.',
  },
  // ---- Account & access ----
  {
    key: 'new-employee',
    category: 'Account & access',
    priority: 'MEDIUM',
    titles: [
      'Accounts for new colleague starting Monday',
      'Onboarding: new warehouse supervisor',
      'New dispatcher starts on the 1st',
    ],
    description: `A new colleague joins my team. Please prepare:

1. User account and mailbox
2. Access to the **Dispatch** shared folder
3. A FleetPlan user (role: dispatcher)
4. A laptop

Start date: next Monday, 8:00 at reception.`,
    reply:
      'Thanks for letting us know in time. We will prepare everything and hand over the laptop on the first morning.',
    question:
      'What is the new colleague\u2019s full name and job title, exactly as they should appear in the address book?',
    answer: 'Sofia Lehmann, Dispatcher Road Freight.',
    note: 'Following {article:onboarding}. {@apps} please create the FleetPlan user, role dispatcher.',
    solution:
      'Account, mailbox, folder access and FleetPlan user are ready; the laptop is labelled and waiting at the Service Desk. The welcome letter with the first password goes to the team lead.',
  },
  {
    key: 'locked',
    category: 'Account & access',
    priority: 'HIGH',
    titles: ['Account locked after password change', 'Locked out of my account'],
    description:
      'I changed my password this morning and now my account is locked. I can\u2019t log in to anything.',
    reply:
      'We unlocked your account. Your phone probably still tried the old password; see {article:password}.',
    question: 'Did you also update the password on your phone (mail app)?',
    answer: 'No, I didn\u2019t think of the phone. Done now.',
    solution:
      'Unlocked, and the old password was removed from the phone. No further lock-outs since.',
  },
  {
    key: 'share',
    category: 'Account & access',
    priority: 'MEDIUM',
    titles: ['Access to the Finance shared folder', 'Need write access to the Projects folder'],
    description:
      'I moved to the Finance team last week and need access to the Finance shared folder. My manager is Laura Brenner.',
    reply: 'Thanks. We need a short confirmation from the folder owner; we have asked them.',
    question: 'Do you need to change files there, or only read them?',
    answer: 'I need to edit the monthly reports, so read and write please.',
    solution:
      'You now have read and write access. Please sign out of Windows and in again so it shows up.',
  },
  {
    key: 'mfa',
    category: 'Account & access',
    priority: 'MEDIUM',
    titles: [
      'New phone \u2013 authenticator app needs to be moved',
      'Lost my phone with the authenticator app',
    ],
    description:
      'I got a new phone and wiped the old one. Now I can\u2019t confirm sign-ins any more.',
    reply:
      'No problem. Next time, {article:mfa} explains how to do it before the old phone is gone.',
    question: 'Could you call us on extension 4400 so we can confirm who you are?',
    answer: 'I just called and spoke to Lena.',
    note: 'Identity confirmed by phone call. Resetting the sign-in methods.',
    solution: 'We reset your sign-in methods and you added the app on the new phone. All set.',
  },
  {
    key: 'leaver',
    category: 'Account & access',
    priority: 'HIGH',
    titles: ['Remove access for colleague who left on Friday', 'Leaver: please disable account'],
    description:
      'Martin Vogel from warehouse B left the company on Friday. Please disable his account and forward his emails to me for 30 days.',
    reply: 'Thanks. We will disable the account today and set up the forwarding.',
    question: 'Should his laptop be collected from his desk, or did HR already take it?',
    answer: 'HR has it, it is in their office.',
    solution:
      'The account is disabled, emails are forwarded to you until the end of next month, and the laptop is back in stock.',
  },
  // ---- Network ----
  {
    key: 'vpn',
    category: 'Network',
    priority: 'HIGH',
    titles: [
      'VPN disconnects every few minutes',
      'VPN drops when working from home',
      'VPN connection keeps failing',
    ],
    description:
      'When I work from home the VPN disconnects every 5\u201310 minutes. I have to reconnect each time and lose my FleetPlan session.',
    reply:
      'Please try the steps in {article:vpn}. If it still drops, send us the log file mentioned there.',
    question:
      'Are you connected by Wi-Fi or with a cable, and which internet provider do you have?',
    answer: 'Wi-Fi, provider is Magenta. I attached the log in an email to the Service Desk.',
    note: 'Log shows MTU errors. {@colleague} can we push the smaller MTU profile to this laptop?',
    solution:
      'We pushed a VPN profile with a smaller packet size (MTU) to your laptop. The connection has been stable for two days.',
  },
  {
    key: 'wifi',
    category: 'Network',
    priority: 'MEDIUM',
    titles: [
      'Wi-Fi very slow in meeting room Harbour',
      'No usable Wi-Fi in {place}',
      'Video calls freeze in the training room',
    ],
    description:
      'In {place} the Wi-Fi is so slow that video calls keep freezing. Customers noticed it during a presentation today.',
    reply:
      'Thanks. We will check the access point in that room. Meanwhile {article:wifi} explains which network to use.',
    question:
      'At what time did it happen, roughly? Then we can check the access point\u2019s load at that moment.',
    answer: 'Between 10:00 and 11:30.',
    note: 'AP in that room on channel 6, overlapping with the neighbours. {@net} moving it to 5 GHz.',
    solution:
      'The access point was on a crowded channel. We moved it to the 5 GHz band; speed tests in the room are now fine.',
  },
  {
    key: 'scanners',
    category: 'Network',
    priority: 'URGENT',
    titles: ['Handheld scanners in warehouse B lose connection', 'Scanners offline in warehouse B'],
    description:
      'All handheld scanners in warehouse B dropped off the network at the start of the shift. We can\u2019t book incoming goods. 4 trucks waiting!',
    reply: 'We are on it, someone is checking the access points now.',
    question: 'Are the scanners in warehouse A working?',
    answer: 'Warehouse A is fine, only B.',
    note: 'Steps from {article:scanners}. {@colleague} AP WH-B-03 shows disconnected.',
    solution:
      'One access point in warehouse B had hung. We restarted it; all scanners are back online.',
  },
  {
    key: 'port',
    category: 'Network',
    priority: 'LOW',
    titles: ['Network socket at my desk not working', 'No network on the docking station cable'],
    description:
      'The network socket at my desk ({place}) seems dead: no connection with the cable, Wi-Fi works.',
    reply: 'Thanks. We will check the socket and the switch port.',
    question: 'What is the number on the socket label (e.g. 3.14-B)?',
    answer: 'It says 2.07-A.',
    solution: 'The socket was not patched to a switch. Patched it; the cable connection works now.',
  },
  {
    key: 'intranet',
    category: 'Network',
    priority: 'HIGH',
    titles: ['Intranet extremely slow since this morning', 'Internal pages take a minute to load'],
    description:
      'All internal pages (intranet, timesheets) take about a minute to load. Internet pages are fast.',
    reply: 'Thanks, we can see it too and are looking into it.',
    question: 'Are you in the office or working from home today?',
    answer: 'In the office, 1st floor.',
    note: 'DNS server dns02 not responding. {@net} failing over to dns01.',
    solution:
      'One of the two internal name servers had stopped. We restarted it; pages load normally again.',
  },
  // ---- Printing ----
  {
    key: 'printer-jam',
    category: 'Printing',
    priority: 'MEDIUM',
    titles: [
      'Printer on 2nd floor keeps jamming',
      'Paper jam in the copy room printer',
      'Printer PRN-1F jams every few pages',
    ],
    description:
      'The printer at {place} jams every few pages. I followed the instructions on the display but it keeps happening.',
    reply: 'Thanks. {article:printer-jam} has a few tips; meanwhile we will check the rollers.',
    question: 'Does it jam with all trays, or only with tray 2?',
    answer: 'Only tray 2, the one with the thicker paper.',
    solution:
      'The pick-up roller of tray 2 was worn. We replaced it and printed 200 test pages without a jam.',
  },
  {
    key: 'labels',
    category: 'Printing',
    priority: 'URGENT',
    titles: ['Label printer at loading dock prints blank labels', 'Shipping labels come out empty'],
    description:
      'The label printer at loading dock 3 only prints empty labels. We can\u2019t ship anything without labels.',
    reply: 'Coming over right now.',
    question: 'Did anyone change the label roll recently?',
    answer: 'Yes, the night shift put in a new roll.',
    solution:
      'The new roll was thermal-transfer labels without the ribbon. We changed it to direct-thermal labels; printing works again.',
  },
  {
    key: 'scan',
    category: 'Printing',
    priority: 'LOW',
    titles: ['Scan to email does not arrive', 'Scans from the copier never reach my inbox'],
    description:
      'When I scan to my email address at the copier, the scan never arrives. It used to work.',
    reply: 'Thanks. We will check the copier\u2019s mail settings.',
    question: 'Could you check your junk email folder, just in case?',
    answer: 'Nothing in junk either.',
    solution: 'The copier\u2019s mail password had expired. We updated it; scans arrive again.',
  },
  {
    key: 'printer-add',
    category: 'Printing',
    priority: 'LOW',
    titles: ['Cannot add the network printer on my laptop', 'Printer PRN-2F missing on my laptop'],
    description: 'I can\u2019t find the printer on my floor when I try to print.',
    reply: 'Please follow {article:printer-add}; it takes two minutes.',
    question: 'Are you connected to the office network or working from home?',
    answer: 'From home, over the VPN.',
    solution: 'Added the printer manually as described in the article. Test page printed.',
  },
  // ---- Email & calendar ----
  {
    key: 'mailbox-full',
    category: 'Email & calendar',
    priority: 'LOW',
    titles: ['Mailbox almost full warning', 'Outlook says my mailbox is full'],
    description:
      'Outlook warns that my mailbox is almost full. I have a lot of old emails with large attachments.',
    reply:
      'Thanks. We can turn on the online archive for you; old emails move there automatically.',
    question: 'Is it fine if emails older than two years move to the archive?',
    answer: 'Yes, that\u2019s fine.',
    solution:
      'The online archive is on. Emails older than two years move there over the next days; you find them under "Online Archive" in Outlook.',
  },
  {
    key: 'shared-mailbox',
    category: 'Email & calendar',
    priority: 'MEDIUM',
    titles: ['Need access to the dispatch@ shared mailbox', 'Access to the customs@ mailbox'],
    description:
      'I joined the dispatch team and need to read and answer emails in the shared mailbox.',
    reply: 'Thanks. Once access is granted, {article:shared-mailbox} explains how to use it.',
    question: 'Do you also need to send emails from the shared address?',
    answer: 'Yes, we always answer customers from the shared address.',
    solution:
      'You have full access and "send as" rights. The mailbox appears in Outlook within an hour.',
  },
  {
    key: 'calendar',
    category: 'Email & calendar',
    priority: 'LOW',
    titles: ['Colleagues can\u2019t see my calendar', 'Calendar sharing does not work'],
    description:
      'My team says they only see "busy" in my calendar, but they should see the titles of my appointments.',
    reply: '{article:calendar} shows how to change it; we can also do it for you.',
    question: 'Should everyone in the company see the titles, or only your team?',
    answer: 'Only my team, please.',
    solution: 'Your team now sees titles and locations; everyone else still only sees busy/free.',
  },
  {
    key: 'outlook',
    category: 'Email & calendar',
    priority: 'HIGH',
    titles: ['Outlook says "Disconnected"', 'No new emails since this morning'],
    description:
      'Outlook shows "Disconnected" in the status bar and no new emails arrive. Webmail works.',
    reply: 'Thanks. We will repair your Outlook profile remotely in a few minutes.',
    question: 'Could you close Outlook for 10 minutes while we repair the profile?',
    answer: 'Closed.',
    solution: 'The Outlook profile was damaged. We created a new one; emails arrive again.',
  },
  // ---- Security ----
  {
    key: 'phishing',
    category: 'Security',
    priority: 'HIGH',
    titles: [
      'Suspicious email asking to confirm my password',
      'Phishing? Email from "DHL support" with attachment',
      'Strange invoice email from a carrier',
    ],
    description:
      'I received an email that looks like it is from a carrier, asking me to "confirm my account" via a link. The sender address looks odd. I did **not** click anything.',
    reply:
      'Thank you for reporting it and for not clicking. We are checking who else received it. {article:phishing} shows the warning signs.',
    question: 'Could you forward the email as an attachment to security@brightwater.example?',
    answer: 'Forwarded.',
    note: 'Same campaign hit 14 mailboxes. {@net} blocking the sender domain at the mail gateway.',
    solution: 'It was phishing. We removed the email from all mailboxes and blocked the sender.',
  },
  {
    key: 'clicked',
    category: 'Security',
    priority: 'URGENT',
    titles: ['I clicked a link in a strange email', 'Entered my password on a fake login page'],
    description:
      'I clicked a link in an email about an unpaid invoice and entered my password before I realised the page looked wrong. What do I do now?',
    reply:
      'Thank you for telling us right away. We have reset your password and signed you out everywhere. Please don\u2019t use the laptop until we call you.',
    question: 'At what time did you enter the password, approximately?',
    answer: 'Around 10:15.',
    note: 'No sign-ins from unknown locations after 10:15. {@colleague} please run a full scan on the laptop.',
    solution:
      'No one used your account, and the laptop scan found nothing. You have a new password; all good.',
  },
  {
    key: 'lost-laptop',
    category: 'Security',
    priority: 'URGENT',
    titles: ['Laptop left on the train', 'Company laptop stolen from car'],
    description:
      'I left my company laptop on the train from Hamburg this morning. I reported it to the railway lost and found.',
    reply:
      'Thanks for reporting it quickly. We have locked the laptop remotely; the disk is encrypted, so the data is safe.',
    question: 'Did you have any files only on the laptop and not in OneDrive?',
    answer: 'No, everything was in OneDrive.',
    note: 'Device BW-NB-0377 locked and marked lost. {@desk} please prepare a replacement.',
    solution:
      'The old laptop is locked and removed from your account. Your replacement laptop is ready at the Service Desk.',
  },
  {
    key: 'usb',
    category: 'Security',
    priority: 'MEDIUM',
    titles: ['Found a USB stick in the car park', 'Unknown USB stick on my desk'],
    description:
      'I found a USB stick labelled "Salaries 2025" in the car park. I didn\u2019t plug it in. Where should I bring it?',
    reply:
      'Thank you for not plugging it in! Please bring it to the Service Desk; we will check it on an isolated computer.',
    question: 'Where exactly did you find it?',
    answer: 'Next to the entrance of car park P2.',
    solution:
      'We examined the stick on an isolated computer: it contained only old holiday photos, nothing harmful. It went to lost and found.',
  },
  // ---- Other ----
  {
    key: 'desk-move',
    category: 'Other',
    priority: 'LOW',
    titles: ['Moving desks to the 3rd floor next week', 'Team move: 6 desks to the new office'],
    description:
      'Our team moves to {place} next Wednesday. Can someone make sure the docking stations and phones work there?',
    reply: 'Thanks for the early notice. We will set up the desks the day before the move.',
    question: 'Which desk numbers will your team use?',
    answer: '3.20 to 3.25.',
    solution: 'All six desks are ready: docking stations tested, phones moved.',
  },
  {
    key: 'training',
    category: 'Other',
    priority: 'LOW',
    titles: [
      'Request: short Teams training for the sales team',
      'Training for the new FleetPlan screens',
    ],
    description:
      'Several colleagues in sales would like a short introduction to sharing files and recording meetings in Teams.',
    reply: 'Happy to. We can offer a 45-minute session.',
    question: 'Which dates would suit the team? Tuesday or Thursday afternoons work best for us.',
    answer: 'Thursday afternoon, please, about 8 people.',
    solution: 'The training took place on Thursday; the slides are in the Sales channel.',
  },
  {
    key: 'browser',
    category: 'Other',
    priority: 'LOW',
    titles: ['Which browser should we use?', 'Is Firefox allowed on company laptops?'],
    description:
      'A carrier\u2019s portal doesn\u2019t work in Edge. Am I allowed to install another browser?',
    reply: 'The supported browsers are Edge and Chrome. We can install Chrome for you.',
    question: 'Does the portal work in Chrome? You can try it on the computer at reception.',
    answer: 'Yes, it works in Chrome.',
    solution: 'Chrome is installed on your laptop.',
  },
];

/** Places for {place}, so repeated stories differ a little. */
export const PLACES = [
  'meeting room Harbour',
  'meeting room Lighthouse',
  'the training room',
  'the 2nd floor',
  'the 3rd floor',
  'warehouse A',
  'the Bremen depot',
  'dispatch office 1.12',
];

// ---------------------------------------------------------------------------
// Short texts for the steps every story shares
// ---------------------------------------------------------------------------

export const THANKS = [
  'Works perfectly now, thank you!',
  'Thanks a lot for the quick help.',
  'Confirmed, all good.',
  '',
  '',
];

export const REOPEN_TEXTS = [
  'Unfortunately it happened again this morning.',
  'Sorry, the problem is back.',
];

export const RATING_COMMENTS = [
  'Quick and friendly, thank you!',
  'Very helpful, explained everything.',
  'Took a while, but it works now.',
  'Problem came back once, but solved in the end.',
  'Great service as always.',
];

export const CANCEL_TEXTS = [
  'Not needed any more, my colleague showed me how. Thanks!',
  'Please cancel this, it resolved itself after a restart.',
];

export const INVALID_TEXTS = [
  'This is not an IT matter: please contact Facilities (extension 4100) about the room booking.',
  'We can\u2019t do anything about the carrier\u2019s own website; please contact their support directly.',
];

export const REQUESTER_FOLLOW_UPS = [
  'Thanks for the quick reply!',
  'Thank you. I’m in the office until 5 pm if you need the laptop.',
  'Just tried again – same result, unfortunately.',
  'Any news on this? It is slowing down the whole team.',
  'Some more detail: it started right after lunch.',
];

export const STAFF_FOLLOW_UPS = [
  'Quick update: we are still on it and will get back to you today.',
  'I tested a fix on a spare laptop, it looks promising.',
  'We have contacted the vendor and are waiting for their answer.',
  'Thanks for the extra details, that helps a lot.',
];
