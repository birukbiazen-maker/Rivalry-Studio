/** Friend replies: videos that answer each other, sending one to a friend, and whose turn it is. */
export const banter = {
  // On a post.
  answering: [(name: string, title: string) => (title ? `Answers ${name}: “${title}”` : `Answers ${name}`), (name: string, title: string) => (title ? `ለ${name} መልስ፦ “${title}”` : `ለ${name} መልስ`)],
  answers: [(n: number) => (n === 1 ? '1 answer' : `${n} answers`), (n: number) => (n === 1 ? '1 መልስ' : `${n} መልሶች`)],
  sentTo: [(name: string) => `Made for ${name}. Only the two of you see this.`, (name: string) => `ለ${name} የተሰራ። ይህን የምታዩት ሁለታችሁ ብቻ ናችሁ።`],
  madeForYou: [(name: string) => `${name} made this for you`, (name: string) => `${name} ይህን ለእርስዎ ሰርተዋል`],
  answeredYou: [(name: string) => `${name} answered you`, (name: string) => `${name} መልስ ሰጥተውዎታል`],
  yourTurnBody: ['Your turn! Answer with your own video or meme. Free to start.', 'አሁን ተራው የእርስዎ ነው! በራስዎ ቪዲዮ ወይም ሚም ይመልሱ። መጀመር ነጻ ነው።'],
  answer: ['Answer', 'መልስ ስጥ'],
  makeAnswer: ['Make your answer', 'መልስዎን ይሥሩ'],

  // The whole exchange.
  title: ['The back-and-forth', 'ምልልሱ'],
  cut: ['An earlier part was removed.', 'ቀዳሚው ክፍል ተወግዷል።'],
  playAll: ['Play it all', 'ሁሉንም አጫውት'],
  others: ['Other answers', 'ሌሎች መልሶች'],
  now: [(n: number, of: number, name: string) => `${n} of ${of} · ${name}`, (n: number, of: number, name: string) => `${n} ከ${of} · ${name}`],
  previous: ['Previous', 'ቀዳሚ'],
  next: ['Next', 'ቀጣይ'],
  pause: ['Pause', 'አቁም'],
  resume: ['Continue', 'ቀጥል'],
  cantPlay: ['This part can’t be played right now.', 'ይህን ክፍል አሁን ማጫወት አልተቻለም።'],
  end: ['Who won that one?', 'ማን አሸነፈ?'],
  endBody: ['Keep it going with a comeback of your own.', 'በራስዎ መልስ ምልልሱን ይቀጥሉ።'],
  again: ['Watch again', 'እንደገና ተመልከት'],

  // Home.
  yourTurn: ['Your turn', 'ተራው የእርስዎ ነው'],
  notNow: [(name: string) => `Not now: ${name}`, (name: string) => `አሁን አይደለም፦ ${name}`],
  notHidden: ['Couldn’t take it off the list', 'ከዝርዝሩ ማውጣት አልተቻለም'],

  // Posting.
  postAsAnswer: [(name: string, title: string) => (title ? `Post it as your answer to “${title}” by ${name}` : `Post it as your answer to ${name}`), (name: string, title: string) => (title ? `ለ${name} “${title}” እንደ መልስ ይለጠፍ` : `ለ${name} እንደ መልስ ይለጠፍ`)],
  postAsAnswerHint: ['We tell them, and the two play one after the other.', 'እናሳውቃቸዋለን፣ ሁለቱም ተከታትለው ይጫወታሉ።'],
  whoFor: ['Is it for a friend?', 'ለጓደኛ ነው?'],
  whoForHint: ['Someone who follows you. We tell them it’s their turn. Nobody else sees who it’s for.', 'ከተከታዮችዎ አንዱ። ተራው የእነሱ እንደሆነ እናሳውቃቸዋለን። ለማን እንደሆነ ሌላ ሰው አያይም።'],
  findFriend: ['Find a follower', 'ተከታይ ፈልግ'],
  chosen: [(name: string) => `For ${name}`, (name: string) => `ለ${name}`],
  clear: [(name: string) => `Not for ${name}`, (name: string) => `ለ${name} አይደለም`],
  noFollowers: ['Nobody follows you yet. Post it, then send your friend the link: they can answer from there.', 'ገና የሚከተልዎ የለም። ይለጥፉትና ማስፈንጠሪያውን ለጓደኛዎ ይላኩ፤ ከዚያ መመለስ ይችላሉ።'],
  noneFound: ['No follower by that name.', 'በዚህ ስም ተከታይ አልተገኘም።'],
  postedAnswer: [(name: string) => `It now plays right after ${name}’s.`, (name: string) => `አሁን ከ${name} ልጥፍ ቀጥሎ ይጫወታል።`],
  postedFor: [(name: string) => `It’s ${name}’s turn now.`, (name: string) => `አሁን ተራው የ${name} ነው።`],
} as const;
