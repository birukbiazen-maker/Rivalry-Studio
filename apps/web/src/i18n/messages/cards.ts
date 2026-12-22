export const post = {
  playVideo: [(title: string) => `Play video: ${title}`, (title: string) => `ቪዲዮ አጫውት፦ ${title}`],
  reactionNotSaved: ['Reaction not saved', 'ምላሹ አልተቀመጠም'],
  reactions: ['Reactions', 'ምላሾች'],
  linkCopiedBody: ['Paste it in your group chat.', 'በቡድን ውይይትዎ ውስጥ ይለጥፉት።'],
  couldNotShare: ['Could not share', 'ማጋራት አልተቻለም'],
  deleted: ['Post deleted', 'ልጥፉ ጠፍቷል'],
  couldNotDelete: ['Could not delete', 'ማጥፋት አልተቻለም'],
  options: ['Post options', 'የልጥፍ አማራጮች'],
  deletePost: ['Delete post', 'ልጥፍ አጥፋ'],
  open: ['Open post', 'ልጥፉን ክፈት'],
  fiction: ['Fan-made banter · fiction, not fact', 'በደጋፊ የተሰራ ቀልድ · ልብ ወለድ እንጂ እውነታ አይደለም'],
  comments: ['comments', 'አስተያየቶች'],
  reason: {
    trending: ['Trending', 'እየተወራ ያለ'],
    youFollow: [(name: string) => `You follow ${name}`, (name: string) => `${name}ን ይከተላሉ`],
    from: [(name: string) => `From ${name}`, (name: string) => `ከ${name}`],
    fansOfClub: ['From fans of your club', 'ከክለብዎ ደጋፊዎች'],
    aboutClub: ['About your club', 'ስለ ክለብዎ'],
    rivalry: ['Rivalry banter', 'የፉክክር ቀልድ'],
    matchday: ['Your matchday', 'የእርስዎ የጨዋታ ቀን'],
    derbyDay: ['Derby day', 'የደርቢ ቀን'],
  },
} as const;

export const fixture = {
  ht: ['HT', 'እረፍት'],
  ft: ['FT', 'አልቋል'],
  live: [(minute: string) => `LIVE ${minute}`, (minute: string) => `ቀጥታ ${minute}`],
  postponed: ['Postponed', 'ተራዝሟል'],
  source: [(label: string) => `Source: ${label}`, (label: string) => `ምንጭ፦ ${label}`],
  stale: ['may be out of date', 'ጊዜው ያለፈበት ሊሆን ይችላል'],
  cancelled: ['Cancelled', 'ተሰርዟል'],
} as const;

export const challenge = {
  opensIn: [(d: string) => `Opens in ${d}`, (d: string) => `በ${d} ውስጥ ይከፈታል`],
  entriesCloseIn: [(d: string) => `Entries close in ${d}`, (d: string) => `ተሳትፎ በ${d} ውስጥ ይዘጋል`],
  votingEndsIn: [(d: string) => `Voting ends in ${d}`, (d: string) => `ድምጽ መስጠት በ${d} ውስጥ ያበቃል`],
  settlesAfterWhistle: ['Settles after the final whistle', 'ከመጨረሻው ፊሽካ በኋላ ይወሰናል'],
  countingVotes: ['Counting votes', 'ድምጾች እየተቆጠሩ ነው'],
  finished: ['Finished', 'ተጠናቋል'],
  entries: [(n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`, (n: number) => `${n} ተሳትፎ`],
} as const;

export const comments = {
  notPosted: ['Comment not posted', 'አስተያየቱ አልተለጠፈም'],
  couldNotDelete: ['Could not delete', 'ማጥፋት አልተቻለም'],
  placeholder: ['Add to the banter (keep it about football)', 'በቀልዱ ላይ ይጨምሩ (ስለ እግር ኳስ ብቻ)'],
  write: ['Write a comment', 'አስተያየት ይጻፉ'],
  none: ['No comments yet. First one gets the bragging rights.', 'ገና አስተያየት የለም። የመጀመሪያው የጉራ መብት ያገኛል።'],
  repliesTo: [(name: string) => `Replies to ${name}`, (name: string) => `ለ${name} የተሰጡ ምላሾች`],
  reply: ['Reply', 'መልስ'],
  replyingTo: [(name: string) => `Replying to ${name}`, (name: string) => `ለ${name} እየመለሱ ነው`],
  comment: ['Comment', 'አስተያየት ስጥ'],
  title: ['Comments', 'አስተያየቶች'],
  join: ['Join Chewie AI', 'የጨዌ AI ማህበረሰብን ይቀላቀሉ'],
  toComment: ['to comment and react.', 'አስተያየት ለመስጠትና ምላሽ ለመስጠት።'],
} as const;

export const report = {
  sent: ['Thanks — report sent', 'እናመሰግናለን — ሪፖርቱ ተልኳል'],
  sentBody: ['Our moderators review every report. Repeated reports hide content until it’s checked.', 'አወያዮቻችን እያንዳንዱን ሪፖርት ይገመግማሉ። ተደጋጋሚ ሪፖርቶች ይዘቱ እስኪመረመር ድረስ ይደብቁታል።'],
  notSent: ['Report not sent', 'ሪፖርቱ አልተላከም'],
  title: ['Report this', 'ይህን ሪፖርት ያድርጉ'],
  description: ['Chewie AI is for banter about football — not hate, threats or harassment.', 'ጨዌ AI ስለ እግር ኳስ ለመቀለድ ነው — ለጥላቻ፣ ለዛቻ ወይም ለትንኮሳ አይደለም።'],
  reason: ['Reason', 'ምክንያት'],
  details: ['Anything we should know?', 'ማወቅ ያለብን ነገር አለ?'],
  detailsPlaceholder: ['Add context for the moderators', 'ለአወያዮቹ ማብራሪያ ያክሉ'],
  send: ['Send report', 'ሪፖርት ላክ'],
} as const;
