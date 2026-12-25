/** Making one video before signing up. */
export const guest = {
  signUp: ['Sign up free', 'በነጻ ይመዝገቡ'],
  withEmail: ['Sign up with email', 'በኢሜይል ይመዝገቡ'],
  haveAccount: ['I have an account', 'መለያ አለኝ'],
  notNow: ['Not now', 'አሁን አይደለም'],
  dialog: {
    download: ['Sign up to download your video', 'ቪዲዮዎን ለማውረድ ይመዝገቡ'],
    publish: ['Sign up to publish your video', 'ቪዲዮዎን ለማተም ይመዝገቡ'],
    share: ['Sign up to share your video', 'ቪዲዮዎን ለማጋራት ይመዝገቡ'],
    more: ['Sign up to keep creating', 'መፍጠርዎን ለመቀጠል ይመዝገቡ'],
    account: ['That comes with a free account', 'ይህ የሚገኘው በነጻ መለያ ነው'],
    full: ['Sign up to make your video', 'ቪዲዮዎን ለመሥራት ይመዝገቡ'],
  },
  kept: ['It’s free. Your video is kept, and moves to your account.', 'ነጻ ነው። ቪዲዮዎ ይቀመጣል፣ ወደ መለያዎም ይዛወራል።'],
  full: [
    'All of today’s videos without an account are taken. Signing up is free, and your idea stays saved in this browser.',
    'ያለ መለያ የሚሠሩት የዛሬ ቪዲዮዎች አልቀዋል። መመዝገብ ነጻ ነው፤ ሃሳብዎም በዚህ አሳሽ ውስጥ ተቀምጦ ይቆያል።',
  ],
  gets: {
    download: ['Download the MP4 and share it anywhere', 'MP4ውን ያውርዱና የትም ያጋሩ'],
    post: ['Post it and take on rival fans', 'ይለጥፉትና ከተቀናቃኝ ደጋፊዎች ጋር ይፎካከሩ'],
    credits: ['Free credits every month for more videos', 'ለተጨማሪ ቪዲዮዎች በየወሩ ነጻ ክሬዲት ያግኙ'],
  },
  // The wizard
  freeTitle: ['Your first video is free', 'የመጀመሪያ ቪዲዮዎ ነጻ ነው'],
  freeBody: [
    'You don’t need an account to make it or watch it. You sign up, free, only when you want to download or publish it.',
    'ለመሥራትም ሆነ ለማየት መለያ አያስፈልግዎትም። በነጻ የሚመዘገቡት ማውረድ ወይም ማተም ሲፈልጉ ብቻ ነው።',
  ],
  length: ['Your free video is up to 15 seconds. Longer ones come with a paid plan.', 'ነጻ ቪዲዮዎ እስከ 15 ሰከንድ ነው። ረዘም ያሉት ከሚከፈልባቸው ዕቅዶች ጋር ይመጣሉ።'],
  write: ['Write my script', 'ስክሪፕቴን ጻፍ'],
  accept: ['By making a video you accept our', 'ቪዲዮ ሲሠሩ የሚከተሉትን ይቀበላሉ፦'],
  stays: [
    (days: number) => `Keep this page open, or come back in this browser: your video stays here for ${days} days.`,
    (days: number) => `ይህን ገጽ ክፍት ያድርጉት፣ ወይም በዚሁ አሳሽ ይመለሱ፦ ቪዲዮዎ ለ${days} ቀናት እዚህ ይቆያል።`,
  ],
  haveOne: ['Your free video is here', 'ነጻ ቪዲዮዎ እዚህ አለ'],
  haveOneBody: [
    'You’ve started the one video you can make without an account. Open it, or sign up free to make more.',
    'ያለ መለያ መሥራት የሚችሉትን አንድ ቪዲዮ ጀምረዋል። ይክፈቱት፣ ወይም ተጨማሪ ለመሥራት በነጻ ይመዝገቡ።',
  ],
  open: ['Open my video', 'ቪዲዮዬን ክፈት'],
  // The editor
  credits: [
    (n: number) => `Your first video is free. You have ${n} credits to make and change it, and sign up free when you want to download or publish it.`,
    (n: number) => `የመጀመሪያ ቪዲዮዎ ነጻ ነው። ለመሥራትና ለማስተካከል ${n} ክሬዲት አለዎት፤ ማውረድ ወይም ማተም ሲፈልጉ በነጻ ይመዘገባሉ።`,
  ],
  extrasTitle: ['With a free account', 'በነጻ መለያ'],
  extrasBody: ['Star in your videos as your own cartoon fan, and invite a friend to play the rival.', 'በቪዲዮዎችዎ ውስጥ እንደ ራስዎ የካርቱን ደጋፊ ይተውኑ፣ ጓደኛዎም ተቀናቃኙን እንዲጫወቱ ይጋብዙ።'],
  // The finished video
  watch: ['Watch it as often as you like. To download, share or publish it, sign up free.', 'የፈለጉትን ያህል ጊዜ ይመልከቱት። ለማውረድ፣ ለማጋራት ወይም ለማተም በነጻ ይመዝገቡ።'],
  keepDays: [(days: number) => `We keep this video for ${days} days.`, (days: number) => `ይህን ቪዲዮ ለ${days} ቀናት እናቆየዋለን።`],
  // Sign-up and sign-in, on the way from a video
  saved: ['Your video is saved. Once you’re in, you can download and publish it.', 'ቪዲዮዎ ተቀምጧል። ከገቡ በኋላ ማውረድና ማተም ይችላሉ።'],
} as const;
