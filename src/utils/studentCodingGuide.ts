/**
 * Students & coding moment for computers and monitors (2026-11-28, rebalanced 2026-12-11).
 *
 * Student buyers want to know whether a laptop / PC / monitor works for school AND for coding.
 * That deserves ONE short, specific moment in the script (a student persona + the coding it
 * handles), not the theme of the video: on 2026-12-11 laptop scripts had turned into coding
 * lectures, so the guidance is now capped at about 3 sentences and code trims any excess.
 *
 * Tone rule from the channel owner: never "you can't code on this". Modest machines run VS Code,
 * Python and even PyCharm decently (the owner coded on a 4GB laptop).
 *
 * Product type comes from the shared classifier (`productKind`), so "Laptop Keyboard ..." or
 * "Charger for Laptop" never get laptop talk.
 */

import { parseLaptopSpecs, type LaptopSpecs } from './laptopSpecs';
import { productKind } from './categoryPlaybook';

export type ComputingKind = 'laptop' | 'desktop' | 'monitor';
export type CodingTier = 'starter' | 'capable' | 'advanced';

/** Which kind of computing product this is, or null (keyboards, chargers, stands, everything else). */
export function detectComputingKind(title: string, breadcrumb?: string | string[]): ComputingKind | null {
  const { typeId } = productKind(title, breadcrumb);
  if (typeId === 'laptop' || typeId === 'chromebook') return 'laptop';
  if (typeId === 'desktop') return 'desktop';
  if (typeId === 'monitor' || typeId === 'portable_monitor') return 'monitor';
  return null;
}

const STRONG_CPU = /intel_core_ultra|intel_core_i7|intel_core_i9|ryzen_7|ryzen_9|ryzen_ai|apple_m/;

export function codingTier(s: LaptopSpecs): CodingTier {
  const ram = s.ramGB;
  const dedicated = !!s.gpuFamily && s.gpuFamily !== 'integrated';
  if ((ram !== undefined && ram >= 32) || (dedicated && ram !== undefined && ram >= 16)) return 'advanced';
  if ((ram !== undefined && ram >= 16)
      || (s.cpuFamily === 'apple_m')
      || (ram !== undefined && ram >= 12 && !!s.cpuFamily && STRONG_CPU.test(s.cpuFamily))
      || (ram === undefined && !!s.cpuFamily && STRONG_CPU.test(s.cpuFamily))) return 'capable';
  return 'starter';
}

function tierHint(tier: CodingTier, s: LaptopSpecs): string {
  const rtx = !!s.gpuFamily && /^rtx/.test(s.gpuFamily);
  let hint: string;
  if (tier === 'starter') hint = 'learning to code: Python in VS Code, simple websites with HTML, CSS and JavaScript, Java or C++ class assignments. Example student: a first-year computer-science student or a high-schooler in an intro coding class.';
  else if (tier === 'capable') hint = 'full coding tools like PyCharm, IntelliJ or Visual Studio with a browser open, Jupyter notebooks, Android Studio. Example student: a computer-science or data-science student running assignments and projects.';
  else hint = `big projects, virtual machines and game engines like Unity${rtx ? `, plus training small AI models on the ${s.gpuLabel || 'RTX'} GPU` : ''}. Example student: an AI, game-design or engineering student with a capstone project.`;
  if (s.os === 'macos' || s.cpuFamily === 'apple_m') hint += ' On a Mac, Xcode for building iPhone apps.';
  if (s.os === 'chromeos') hint += ' On a Chromebook, keep it to browser coding tools like Replit or Google Colab.';
  return hint;
}

/**
 * Prompt block for the script writer. Empty string for products that are not computers or monitors.
 * Deliberately short: one student persona + one sentence of coding, never a coding section.
 */
export function studentCodingBlock(title: string, bullets: string[] = [], specs: string[] = [], breadcrumb?: string | string[]): string {
  const kind = detectComputingKind(title, breadcrumb);
  if (!kind) return '';
  const rules = `- Keep it to ONE short moment: 2 to 3 sentences about students and coding in the WHOLE script, inside [[Who It's For]] (one of the people is a student, named with their major or school level and what they do on it). Do not add a coding section, and do not mention coding anywhere else. Spend the rest of the script on the product's other features.
- Tone: encouraging and true. Coding runs fine on modest hardware, so never say or hint that it cannot be used for coding, and never put programmers in "skip it if".`;
  if (kind === 'monitor') {
    return `STUDENTS & CODING MOMENT (optional for a monitor, max 2 sentences):
- If it fits, one person in [[Who It's For]] is a student who codes or studies with the editor or lecture on one side and notes or docs on the other.
${rules}`;
  }
  const s = parseLaptopSpecs(title, [...bullets, ...specs]);
  return `STUDENTS & CODING MOMENT:
- What this machine handles for coding (general software knowledge, matched to its listed specs): ${tierHint(codingTier(s), s)}
${rules}`;
}

// ─── Code checks ─────────────────────────────────────────────────────────────

const CODING_WORD = /\b(coding|coders?|(?:write|writes|writing|your|run|runs|running|compile|compiles|compiling|test|debug)\s+(?:their\s+|your\s+)?code|code editor|source code|programm(?:ing|er|ers)|vs ?code|visual studio|pycharm|intellij|python|java(?:script)?|c\+\+|jupyter|developers?|software engineering|computer[- ]science|replit|colab|xcode|unity)\b/i;
const NEGATION = /\b(not|isn'?t|aren'?t|never|can'?t|cannot|won'?t|wouldn'?t|shouldn'?t|struggles?|too (?:weak|slow)|not (?:built|made|meant|designed|ideal|suited|suitable|great|good)|skip it if)\b/i;

// Negations that are actually praise: "not just for coding", "won't slow you down", "never lags".
const POSITIVE_NEGATION = /\b(not just|not only|(?:won'?t|don'?t|doesn'?t|never|no need to) (?:have to wait|need to wait|wait|slow|lag|hold|freeze|stutter|struggle|disappoint|regret|break a sweat|choke))/i;

function sentencesOf(text: string): string[] {
  return String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
}

/** Sentences that talk coding down ("not made for programming", "skip it if you're a developer"). */
export function findNegativeCodingLines(text: string): string[] {
  return sentencesOf(text).filter((s) => CODING_WORD.test(s) && NEGATION.test(s) && !POSITIVE_NEGATION.test(s));
}

export function mentionsCoding(text: string): boolean {
  return CODING_WORD.test(text);
}

export function codingSentenceCount(text: string): number {
  return sentencesOf(text).filter((s) => CODING_WORD.test(s)).length;
}

/**
 * Keep coding a short moment: drop negative coding lines everywhere, and keep at most `max`
 * coding sentences across the script (the first ones, normally in Who It's For).
 */
export function trimCodingSentences<T extends { section: string; text: string }>(sections: T[], max = 3): T[] {
  let kept = 0;
  return sections.map((s) => {
    if (/closing/i.test(s.section)) return s;
    const out = sentencesOf(s.text).filter((x) => {
      if (!CODING_WORD.test(x)) return true;
      if (NEGATION.test(x) && !POSITIVE_NEGATION.test(x)) return false;
      kept++;
      return kept <= max;
    });
    return { ...s, text: out.join(' ') };
  }).filter((s) => s.text.trim());
}
