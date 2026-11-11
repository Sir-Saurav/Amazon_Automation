export function cleanScript(script: string): string {
  if (!script || typeof script !== 'string') return '';

  let cleaned = script;

  // 1. Remove thinking blocks from reasoning models (DeepSeek, Gemma, etc.)
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '');
  cleaned = cleaned.replace(/<thought>[\s\S]*?<\/thought>/gi, '');

  // 2. Remove timestamps & bracket markers like [00:00], [Hook], [Scene 1], (0:01), (0:00 - 0:15), etc.
  cleaned = cleaned.replace(/\[\d{1,2}:\d{2}(?:\s*-\s*\d{1,2}:\d{2})?\]/g, ''); // [00:00] or [00:00 - 00:15]
  cleaned = cleaned.replace(/\(\d{1,2}:\d{2}(?:\s*-\s*\d{1,2}:\d{2})?\)/g, ''); // (00:00) or (00:00 - 00:15)
  cleaned = cleaned.replace(/\b\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\b/g, '');       // 00:00 - 00:05
  cleaned = cleaned.replace(/\[(?:hook|intro|outro|section|scene|music|cta|verdict|scenario|body|features|trade-off|pros|cons|wrap-up)[^\]]*\]/gi, '');

  // 3. Remove standalone stage directions (short action cues like *pause*, *laughs*, *gasps*, (music swells))
  cleaned = cleaned.replace(/\*(?:pause|gasps?|laughs?|chuckles?|cough|clears throat|music plays?|music swells?|sighs?|applause|enthusiastic|whispers?|excited)\*/gi, '');
  cleaned = cleaned.replace(/\((?:pause|gasps?|laughs?|chuckles?|cough|clears throat|music plays?|music swells?|sighs?|applause|enthusiastic|whispers?|excited|music fading?)\)/gi, '');

  // 4. Remove section header lines (e.g. "SECTION 1 — THE HOOK", "--- HOOK ---", "### THE VERDICT")
  cleaned = cleaned.replace(/^(?:#+\s*|SECTION\s*\d+[\s\S]{0,60}|[-—=]{3,}[\s\S]{0,60}[-—=]{3,}|[-—=]{3,})$/gim, '');
  cleaned = cleaned.replace(/^\*+\s*(?:hook|overview|who this is for|real-world performance|thermals|battery|limitations?|trade-offs?|verdict|call to action)[^*]*\*+/gim, '');

  // 5. Remove markdown symbols (*, #, _, ~, `, >, |, - at start of bullets) without deleting the text
  cleaned = cleaned.replace(/[\*#_~`>|]/g, ' ');
  cleaned = cleaned.replace(/^[ \t]*[-•*]\s+/gm, ''); // bullet points

  // 6. Remove quotes at the start and end of spoken paragraphs
  cleaned = cleaned.replace(/["“”«»]/g, ' ');

  // 7. Strip parentheses symbols but KEEP the text inside (e.g. "(2nd Gen)" -> "2nd Gen", "(up to 12 hours)" -> "up to 12 hours")
  cleaned = cleaned.replace(/[()\[\]{}]/g, ' ');

  // 8. Remove ONLY meta-filler lines where the AI talks to the user rather than speaking the script
  const metaFillerPatterns = [
    /^(?:here\s+is|here's|below\s+is|certainly|absolutely|sure)\s*[,:]?\s*(?:the|a|your)?\s*(?:full|complete|spoken|high-retention|youtube|review|viral)?\s*script/i,
    /^here\s+is\s+what\s+i('ve|\s+have)\s+written/i,
    /^i('ve|\s+have)\s+(?:written|generated|created)\s+(?:a|the)\s+script/i,
    /^(?:as\s+requested|as\s+an\s+ai|per\s+your\s+request)/i,
  ];

  let lines = cleaned.split('\n');
  while (lines.length > 0) {
    const firstLine = lines[0].trim().toLowerCase();
    if (firstLine === '') {
      lines.shift();
      continue;
    }
    const isMetaFiller = metaFillerPatterns.some(p => p.test(firstLine)) ||
                         (firstLine.length < 50 && firstLine.endsWith(':') && (firstLine.includes('script') || firstLine.includes('review')));
    if (isMetaFiller) {
      lines.shift();
    } else {
      break;
    }
  }

  // Remove trailing AI sign-off phrases
  if (lines.length > 0) {
    const lastLine = lines[lines.length - 1].trim().toLowerCase();
    if (lastLine.includes('hope this helps') ||
        lastLine.includes('let me know if you need') ||
        lastLine.includes('enjoy your video') ||
        lastLine.includes('good luck with your channel') ||
        lastLine.includes('feel free to ask')) {
      lines.pop();
    }
  }

  return lines.join(' ').replace(/\s+/g, ' ').trim();
}

const mistralText = `***(0:00 - 0:15) HOOK – NO FLUFF, JUST IMPACT***

*"Okay, let’s cut through the noise—because if you’ve ever dragged a cheap Bluetooth speaker to the backyard, only to have it sound like a kazoo in a wind tunnel, you know the game-changer when you find one that actually works. The Bose SoundLink Flex (2nd Gen) has been blowing up reviews, but is it actually worth the price tag, or are you just paying for the logo? Let’s find out."*

---

*(0:15 - 0:45) WHO THIS IS FOR – THE REAL-WORLD SCENARIO*

*"If you’re someone who lives for weekend camping trips, pool days, or just wants a speaker that can survive a sudden downpour without dying, this is built for you. Picture this: you're grilling in the backyard, your phone’s halfway across the lawn, and your speaker gets knocked off the table into the grass—or worse, the pool. With the SoundLink Flex, you don’t even flinch. It floats. It’s IP67 rated. And the sound? It fills the whole patio without distorting, even when you crank it."*`;

console.log('Original length:', mistralText.length);
const result = cleanScript(mistralText);
console.log('Cleaned length:', result.length);
console.log('Cleaned text:\n', result);
