/** The fan's verdict on the script the AI wrote (components/script-rating.tsx). */
export const scriptRating = {
  title: ['How is this script?', 'ስክሪፕቱ እንዴት ነው?'],
  good: ['Good', 'ጥሩ ነው'],
  bad: ['Not good', 'ጥሩ አይደለም'],
  whatWrong: ['What was wrong? Choose any that fit.', 'ችግሩ ምን ነበር? የሚስማማውን ይምረጡ።'],
  reasons: {
    not_funny: ['Not funny', 'አያስቅም'],
    unnatural: ['People don’t talk like that', 'ሰው እንዲህ አያወራም'],
    off_idea: ['Not my idea', 'የእኔ ሃሳብ አይደለም'],
    wrong_facts: ['Wrong facts', 'የተሳሳተ መረጃ አለው'],
    too_long: ['Too long', 'በጣም ረጅም ነው'],
    hurtful: ['Hurtful', 'ሰው ይጎዳል'],
  },
  thanks: ['Thank you. Answers like yours decide which AI writes the scripts.', 'እናመሰግናለን። ስክሪፕቶቹን የትኛው AI እንደሚጽፍ የሚወስኑት እንደዚህ ያሉ መልሶች ናቸው።'],
  counted: ['We only count the answers. Your video stays yours.', 'መልሶቹን ብቻ እንቆጥራለን። ቪዲዮዎ የእርስዎ ብቻ እንደሆነ ይቆያል።'],
} as const;
