/** Amharic names and descriptions for the badge catalog (codes as in the API's BADGES). */
export const BADGE_AM: Record<string, { name: string; description: string }> = {
  loyal_fan: { name: 'ታማኝ ደጋፊ', description: 'ክለብ መርጠው ተቀናቃኞችዎን አሳውቀዋል።' },
  first_whistle: { name: 'የመጀመሪያው ፊሽካ', description: 'የመጀመሪያ ሥራዎን አትመዋል።' },
  director: { name: 'የዳይሬክተሩ ቁርጥ', description: 'የመጀመሪያ ቪዲዮዎን ሰርተዋል።' },
  derby_debut: { name: 'የደርቢ ጅማሮ', description: 'በመጀመሪያ የደርቢ ፍልሚያዎ ተሳትፈዋል።' },
  fair_play: { name: 'ጨዋ ጨዋታ', description: 'በአምስት ፍልሚያዎች ድምፅ ሰጥተዋል።' },
  bilingual_banter: { name: 'ባለሁለት ቋንቋ ቀልደኛ', description: 'በአማርኛም በእንግሊዝኛም አትመዋል።' },
  crowd_pleaser: { name: 'ሕዝብ አስደሳች', description: 'አንድ ልጥፍዎ 25 ምላሾችን አግኝቷል።' },
  community_builder: { name: 'ማህበረሰብ ገንቢ', description: 'የደጋፊዎች ማህበረሰብ መሥርተዋል።' },
  oracle: { name: 'ነቢዩ', description: 'ትክክለኛውን ውጤት ገምተዋል።' },
  derby_champion: { name: 'የደርቢ ሻምፒዮን', description: 'የደርቢ ፍልሚያ አሸንፈዋል።' },
};

export function badgeText(b: { code: string; name: string; description: string }, language: 'en' | 'am') {
  return language === 'am' && BADGE_AM[b.code] ? BADGE_AM[b.code]! : { name: b.name, description: b.description };
}
