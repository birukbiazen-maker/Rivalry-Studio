export const nav = {
  main: ['Main', 'ዋና'],
  account: ['Account', 'መለያ'],
  home: ['Home', 'መነሻ'],
  explore: ['Explore', 'ያስሱ'],
  battles: ['Battles', 'ፍልሚያዎች'],
  communities: ['Communities', 'ማህበረሰቦች'],
  profile: ['Profile', 'መገለጫ'],
  creations: ['My creations', 'ሥራዎቼ'],
  notifications: ['Notifications', 'ማሳወቂያዎች'],
  billing: ['Plan & credits', 'ዕቅድና ክሬዲት'],
  settings: ['Settings', 'ቅንብሮች'],
  admin: ['Admin', 'አስተዳዳሪ'],
  create: ['Create', 'ፍጠር'],
} as const;

export const shell = {
  cantReach: ['We couldn’t reach Chewie AI.', 'ከጨዌ AI ጋር መገናኘት አልቻልንም።'],
  notificationsUnread: [(n: number) => `Notifications, ${n} unread`, (n: number) => `ማሳወቂያዎች፣ ${n} ያልተነበቡ`],
  creditsManage: [(n: number) => `${n} credits — manage plan`, (n: number) => `${n} ክሬዲት — ዕቅድ ያስተዳድሩ`],
  createTitle: ['What are we making?', 'ምን እንፍጠር?'],
  createDescription: ['Pick a format — you can switch any time.', 'ቅርጸት ይምረጡ — በማንኛውም ጊዜ መቀየር ይችላሉ።'],
  createBanterTitle: ['Banter & memes', 'ቀልዶችና ሚሞች'],
  createBanterBody: ['AI ideas for jokes, captions, comparisons and posters', 'ለቀልዶች፣ መግለጫዎች፣ ንጽጽሮችና ፖስተሮች የAI ሃሳቦች'],
  createMemeTitle: ['Meme editor', 'የሚም አርታዒ'],
  createMemeBody: ['Start from a template, add your own lines', 'ከአብነት ይጀምሩ፣ የራስዎን ጽሑፍ ያክሉ'],
  createVideoTitle: ['Short video', 'አጭር ቪዲዮ'],
  createVideoBody: ['Script, storyboard, voice and render — 15 to 60s', 'ስክሪፕት፣ ስቶሪቦርድ፣ ድምፅና ቪዲዮ — ከ15 እስከ 60 ሰከንድ'],
} as const;
