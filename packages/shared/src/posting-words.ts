import type { VideoLanguage } from './languages';
import type { MashupMode } from './mashup';
import type { FormatKey } from './mashup-formats';

/** What a video is posted with when no AI writes: written fresh in each language, never translated word for word. */
export interface PostWords {
  /** Titles that say which joke this is, by direction and by comedy format. */
  titles: Record<MashupMode | FormatKey, string[]>;
  /** Titles that fit any funny football video. */
  any: string[];
  /** What the video is, in one sentence. Claims nothing about a match. */
  lines: string[];
  /** The question people answer in the comments. */
  asks: string[];
  /** Big words for a thumbnail. */
  headlines: Record<MashupMode, string[]>;
  tags: string[];
  /** Above the videos whose channels let others reuse them, as that licence asks. */
  credit: string;
}

export const POST_WORDS: Record<VideoLanguage, PostWords> = {
  en: {
    titles: {
      similar: ['They did it again. Of course they did', 'Same mistake, different day'],
      opposite: ['It was going so well', 'The plan vs what actually happened'],
      chaotic: ['I can’t explain any of this', 'Football, but nothing makes sense'],
      expectation: ['What we were promised vs what we got'],
      meanwhile: ['Meanwhile, at the football…'],
      commentary: ['An expert explains. Badly'],
      fan: ['The fan was so confident'],
      battle: ['Roast battle: nobody leaves with dignity'],
      comparison: ['Spot the difference'],
      rivalry: ['Us vs them. No further questions'],
      worst: ['From bad to worse: the countdown'],
      fails: ['It starts badly and gets worse'],
      unexpected: ['Everything was normal. Then this'],
    },
    any: ['We need to talk about this', 'Wait for the end', 'Being a football fan, explained', 'I have watched this ten times'],
    lines: ['Football, the way your group chat sees it.', 'Put together with love. Mostly.', 'No footballs were harmed. Feelings were.'],
    asks: ['Who does this remind you of? Tag them.', 'Which one was the worst? Say it below.', 'Send this to the friend who still believes.'],
    headlines: { similar: ['Again?!', 'Not again'], opposite: ['It was going so well', 'Then reality came'], chaotic: ['What is happening?!', 'Wait for it'] },
    tags: ['football', 'footballmemes', 'funnyfootball', 'footballfans'],
    credit: 'With clips from these videos (Creative Commons BY, edited):',
  },
  am: {
    titles: {
      similar: ['እንደገና ደገሙት። ምን ይጠበቃል?', 'ቀኑ ሌላ፣ ስህተቱ ያው'],
      opposite: ['ሁሉም ነገር ጥሩ ነበር፣ እስከዚህች ሰዓት', 'ዕቅዱና የሆነው'],
      chaotic: ['ይህን ማስረዳት አልችልም', 'እግር ኳስ ነው፣ ግን ምንም አይገባም'],
      expectation: ['ቃል የተገባልንና ያገኘነው'],
      meanwhile: ['በዚህ መሃል፣ ሜዳው ላይ…'],
      commentary: ['ባለሙያው ያብራራሉ። በግድ'],
      fan: ['ደጋፊው ግን በጣም እርግጠኛ ነበር'],
      battle: ['የቀልድ ፍልሚያ፦ ማንም በክብር አይወጣም'],
      comparison: ['ልዩነቱን ፈልጉ'],
      rivalry: ['እኛና እነሱ። ሌላ ጥያቄ የለም'],
      worst: ['ከመጥፎ ወደ ባሰው፦ ቆጠራው'],
      fails: ['በመጥፎ ይጀምራል፣ ከዚያ ይብሳል'],
      unexpected: ['ሁሉም ነገር ሰላም ነበር። ከዚያ ይህ መጣ'],
    },
    any: ['ስለዚህ ጉዳይ መነጋገር አለብን', 'እስከ መጨረሻው ተመልከቱ', 'የኳስ ደጋፊ መሆን እንዲህ ነው', 'አሥር ጊዜ አየሁት'],
    lines: ['እግር ኳስ፣ የጓደኞቻችሁ ግሩፕ እንደሚያየው።', 'በፍቅር የተሠራ። በአብዛኛው።', 'ኳሱ አልተጎዳም። ስሜታችን ግን ተጎድቷል።'],
    asks: ['ይህ ማንን ያስታውሳችኋል? ጥሩት።', 'የቱ ነው የባሰው? ከታች ጻፉ።', 'አሁንም ተስፋ ላልቆረጠው ጓደኛችሁ ላኩለት።'],
    headlines: { similar: ['እንደገና?!', 'አሁንም?!'], opposite: ['ጥሩ ነበር እኮ!', 'ከዚያ እውነታው መጣ'], chaotic: ['ምንድን ነው ይሄ?!', 'ቆይ ተመልከቱ'] },
    tags: ['እግርኳስ', 'ቀልድ', 'ethiopia', 'football'],
    credit: 'ከእነዚህ ቪዲዮዎች የተወሰዱ ቁራጮች አሉበት (Creative Commons BY፣ የተስተካከሉ)፦',
  },
  om: {
    titles: {
      similar: ['Ammas deebisan. Maaltu eegama ture?', 'Guyyaan biraa, dogoggorri isuma'],
      opposite: ['Hundi gaarii ture, hanga kanaatti', 'Karoora fi waan ta’e'],
      chaotic: ['Kana ibsuu hin danda’u', 'Kubbaa miillaati, garuu homtuu hin galu'],
      expectation: ['Waan nuuf waadaa galame fi waan arganne'],
      meanwhile: ['Yeroo sanatti, dirree irratti…'],
      commentary: ['Ogeessi ni ibsa. Haala gadhee'],
      fan: ['Deeggaraan garuu baay’ee ofitti amana ture'],
      battle: ['Lola qoosaa: kabajaan kan ba’u hin jiru'],
      comparison: ['Garaagarummaa barbaadi'],
      rivalry: ['Nuti fi isaan. Gaaffiin biraa hin jiru'],
      worst: ['Gadhee irraa gara isa caaluutti: lakkoofsa'],
      fails: ['Gadheen jalqaba, achiin booda itti caala'],
      unexpected: ['Hundi nagaa ture. Sana booda kun dhufe'],
    },
    any: ['Waa’ee kanaa dubbachuu qabna', 'Hanga dhumaatti ilaalaa', 'Deeggaraa kubbaa ta’uun akkana', 'Yeroo kudhan ilaale'],
    lines: ['Kubbaa miillaa, akka gareen hiriyoota keetii itti ilaalutti.', 'Jaalalaan kan hojjetame. Irra caalaatti.', 'Kubbaan hin miidhamne. Miirri keenya garuu miidhameera.'],
    asks: ['Kun eenyu si yaadachiisa? Isa waami.', 'Isa kamtu hunda caalaa hamaadha? Gaditti barreessi.', 'Hiriyaa ammallee abdii qabuuf ergi.'],
    headlines: { similar: ['Ammas?!', 'Irra deebiin?!'], opposite: ['Gaarii ture!', 'Dhugaan dhufe'], chaotic: ['Maali kun?!', 'Eegi, ilaali'] },
    tags: ['kubbaamiillaa', 'qoosaa', 'oromia', 'football'],
    credit: 'Kutaalee viidiyoowwan kanaa qaba (Creative Commons BY, kan gulaalaman):',
  },
  ar: {
    titles: {
      similar: ['فعلوها مرة أخرى. طبعًا', 'نفس الخطأ في يوم آخر'],
      opposite: ['كان كل شيء يسير على ما يرام', 'الخطة وما حدث فعلًا'],
      chaotic: ['لا أستطيع شرح هذا', 'كرة قدم، لكن لا شيء مفهوم'],
      expectation: ['ما وُعدنا به وما حصلنا عليه'],
      meanwhile: ['وفي هذه الأثناء، في الملعب…'],
      commentary: ['خبير يشرح. شرحًا سيئًا'],
      fan: ['المشجع كان واثقًا جدًا'],
      battle: ['معركة سخرية: لا أحد يخرج بكرامته'],
      comparison: ['ابحث عن الفرق'],
      rivalry: ['نحن وهم. انتهت الأسئلة'],
      worst: ['من سيئ إلى أسوأ: العد التنازلي'],
      fails: ['البداية سيئة، ثم يصبح أسوأ'],
      unexpected: ['كان كل شيء عاديًا. ثم حدث هذا'],
    },
    any: ['لازم نتكلم عن هذا', 'انتظر النهاية', 'هكذا تكون حياة المشجع', 'شاهدت هذا عشر مرات'],
    lines: ['كرة القدم كما يراها جروب الأصدقاء.', 'صُنع بحب. في الغالب.', 'لم تُصب أي كرة بأذى. المشاعر أُصيبت.'],
    asks: ['بمن يذكّرك هذا؟ أشر إليه.', 'أيها كان الأسوأ؟ اكتب في التعليقات.', 'أرسله إلى صديقك الذي ما زال يؤمن.'],
    headlines: { similar: ['مرة أخرى؟!', 'من جديد؟!'], opposite: ['كان كل شيء جيدًا', 'ثم جاء الواقع'], chaotic: ['ماذا يحدث؟!', 'انتظر قليلًا'] },
    tags: ['كرة_القدم', 'ضحك', 'مشجعين', 'football'],
    credit: 'يضم مقاطع من هذه الفيديوهات (Creative Commons BY، بعد التعديل):',
  },
  fr: {
    titles: {
      similar: ['Ils ont recommencé. Évidemment', 'Même erreur, autre jour'],
      opposite: ['Tout se passait si bien', 'Le plan et ce qui s’est vraiment passé'],
      chaotic: ['Je ne peux rien expliquer', 'Du foot, mais rien n’a de sens'],
      expectation: ['Ce qu’on nous a promis, ce qu’on a eu'],
      meanwhile: ['Pendant ce temps, sur le terrain…'],
      commentary: ['Un expert explique. Mal'],
      fan: ['Le supporter était tellement confiant'],
      battle: ['Clash : personne n’en sort digne'],
      comparison: ['Cherchez la différence'],
      rivalry: ['Nous contre eux. Pas d’autres questions'],
      worst: ['De mal en pis : le classement'],
      fails: ['Ça commence mal et ça empire'],
      unexpected: ['Tout était normal. Et puis ça'],
    },
    any: ['Il faut qu’on parle de ça', 'Attendez la fin', 'La vie de supporter, en résumé', 'Je l’ai regardé dix fois'],
    lines: ['Le foot, vu par ton groupe WhatsApp.', 'Monté avec amour. En grande partie.', 'Aucun ballon n’a été blessé. Nos sentiments, si.'],
    asks: ['Ça vous rappelle qui ? Identifiez-le.', 'Lequel était le pire ? Dites-le en commentaire.', 'Envoyez ça à celui qui y croit encore.'],
    headlines: { similar: ['Encore ?!', 'Pas encore !'], opposite: ['Tout allait si bien', 'Et puis la réalité'], chaotic: ['Mais c’est quoi ça ?!', 'Attendez la suite'] },
    tags: ['football', 'foot', 'humourfoot', 'supporters'],
    credit: 'Avec des extraits de ces vidéos (Creative Commons BY, modifiés) :',
  },
  es: {
    titles: {
      similar: ['Lo hicieron otra vez. Cómo no', 'El mismo error, otro día'],
      opposite: ['Todo iba tan bien', 'El plan y lo que pasó de verdad'],
      chaotic: ['No puedo explicar nada de esto', 'Es fútbol, pero nada tiene sentido'],
      expectation: ['Lo que nos prometieron y lo que recibimos'],
      meanwhile: ['Mientras tanto, en el campo…'],
      commentary: ['Un experto lo explica. Mal'],
      fan: ['El hincha estaba segurísimo'],
      battle: ['Duelo de burlas: nadie sale con dignidad'],
      comparison: ['Encuentra la diferencia'],
      rivalry: ['Nosotros contra ellos. Sin más preguntas'],
      worst: ['De mal en peor: la cuenta atrás'],
      fails: ['Empieza mal y va a peor'],
      unexpected: ['Todo era normal. Y luego esto'],
    },
    any: ['Tenemos que hablar de esto', 'Espera al final', 'Ser hincha, en resumen', 'Lo he visto diez veces'],
    lines: ['El fútbol, como lo ve tu grupo de amigos.', 'Hecho con cariño. En su mayoría.', 'Ningún balón resultó herido. Los sentimientos, sí.'],
    asks: ['¿A quién te recuerda? Etiquétalo.', '¿Cuál fue el peor? Dilo abajo.', 'Mándaselo al amigo que todavía cree.'],
    headlines: { similar: ['¿Otra vez?!', '¡No puede ser!'], opposite: ['Todo iba tan bien', 'Y llegó la realidad'], chaotic: ['¿Qué está pasando?', 'Espera y verás'] },
    tags: ['futbol', 'memesdefutbol', 'humor', 'hinchas'],
    credit: 'Con fragmentos de estos vídeos (Creative Commons BY, editados):',
  },
};
