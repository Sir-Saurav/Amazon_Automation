/**
 * Audience specificity (2026-11-15).
 *
 * Scripts used to say "this laptop is for students, workers, etc." — a line that sells nothing.
 * This module makes every "who it's for" line a specific person + a specific task + the listed
 * spec that makes the product fit ("a computer-science student compiling code and running a
 * couple of virtual machines — that's what the 16GB of RAM is for").
 *
 *  - buildPersonaAnchors(): spec-grounded persona suggestions from the scraped data (any device)
 *  - AUDIENCE_RULES: prompt block shared by the lean writer, shorts and buyer-map prompts
 *  - findVagueAudience(): code check that flags bare/generic audience lines in a script
 *  - dropVagueAudienceSentences(): last-resort salvage when a rewrite still comes back vague
 */

import { parseLaptopSpecs } from './laptopSpecs';
import { productKind } from './categoryPlaybook';
import { titleHead } from './productFilter';

// ─── Prompt rules ───────────────────────────────────────────────────────────

export const AUDIENCE_RULES = `WHO IT'S FOR: BE SPECIFIC
- Name 3 or 4 specific people. Each one is: a concrete person + the exact task or moment in their day + the listed spec (with its number) that makes this product fit that task.
  Good (shape only, the [brackets] are filled with THIS product's own data): "a commuter who needs the battery to last a full workday plus the train home, and the listing rates it at [battery hours]"
  Good: "a runner who sweats through every workout, so the [water rating] matters more than the bass"
  Good: "a home-office worker on video calls all day, which is where the [camera or mic feature] earns its place"
  Bad: "students, professionals, and gamers". Bad: "anyone who needs a laptop". Bad: "everyday users". Bad: "students and workers, etc."
- Never write a bare group word (students, professionals, workers, gamers, creators, families, travelers, commuters, beginners, enthusiasts, everyone, anyone) without the specific task and the spec right after it.
- Never end a list of people with "etc.", "and more" or "and so on".
- Only pick people whose task is backed by a spec in the product data. Describe the task; let the spec carry the claim. Do not promise performance the data does not state.
- Apply the same rule to "skip it if": a specific person and the listed spec (or missing listed spec) that rules this product out for them.`;

// ─── Persona anchors (grounded hints) ───────────────────────────────────────

const has = (re: RegExp, s: string) => re.test(s);
const first = (re: RegExp, s: string) => (s.match(re) || [])[1];

/**
 * Spec-grounded persona suggestions. Every hint quotes a spec found in the data, so the writer
 * has concrete, true anchors instead of inventing "students and professionals".
 */
export function buildPersonaAnchors(title: string, bullets: string[] = [], specs: string[] = []): string[] {
  const all = `${title} | ${bullets.join(' | ')} | ${specs.join(' | ')}`;
  const lower = all.toLowerCase();
  const out: string[] = [];
  const add = (s: string) => { if (!out.includes(s)) out.push(s); };

  const batteryHours = first(/\b(\d{1,3}(?:\.\d)?)\s*(?:\+\s*)?(?:hours?|hrs?|h(?=\s*(?:playtime|playback|battery|runtime)))\b(?:\s*of)?\s*(?:battery|playback|playtime|use|runtime|of battery)?/i, all);
  const weightLb = first(/\b(\d(?:\.\d{1,2})?)\s*(?:lbs?|pounds)\b/i, all);
  const ip = first(/\b(IP[X\d]\d)\b/i, all);

  // Product type from the shared classifier (head noun), so "Keyboard for Laptop, TV" gets keyboard
  // personas, never laptop or TV ones. Unclassified titles fall back to keywords in the title head only.
  const { typeId } = productKind(title);
  const head = titleHead(title);
  const is = (ids: string[], re: RegExp) => (typeId ? ids.includes(typeId) : re.test(head));
  const isLaptop = is(['laptop', 'chromebook'], /\b(laptop|notebook|chromebook|macbook|ultrabook)\b/i);
  if (isLaptop) {
    const ls = parseLaptopSpecs(title, [...bullets, ...specs]);
    const ram = ls.ramGB;
    const strongCpu = ls.cpuFamily && /intel_core_ultra|intel_core_i7|intel_core_i9|ryzen_7|ryzen_9|ryzen_ai|apple_m/.test(ls.cpuFamily);
    const dedicated = ls.gpuFamily && ls.gpuFamily !== 'integrated';
    if (dedicated && ls.gpuLabel) {
      add(`a PC gamer playing new releases at higher settings on the ${ls.gpuLabel}`);
      add(`a 3D or motion-graphics student rendering scenes on the ${ls.gpuLabel} instead of waiting on the CPU`);
    }
    if (ram && ram >= 32) add(`a video editor keeping a long 4K timeline, Photoshop and a browser full of references open at once (${ram}GB RAM)`);
    if (ram && ram >= 16 && strongCpu) add(`a computer-science student compiling code and running a couple of virtual machines (${ram}GB RAM, ${ls.cpuLabel})`);
    if (ram && ram >= 16 && !dedicated) add(`a spreadsheet-heavy analyst with 30 browser tabs, Excel and Teams open all day (${ram}GB RAM)`);
    if (ls.types.includes('chromebook')) add('a middle- or high-schooler whose school runs on Google Classroom and Docs (ChromeOS)');
    if ((ls.cpuFamily === 'intel_entry' || ls.cpuFamily === 'mediatek' || (ram !== undefined && ram <= 8)) && !dedicated) {
      add(`a high-schooler doing Google Docs, research and Zoom classes${ram ? ` (${ram}GB RAM is enough for that, not for heavy editing)` : ''}`);
      add(`a first-year computer-science student writing Python and Java assignments in VS Code${ram ? ` (${ram}GB RAM handles that)` : ''}`);
      add('a retiree who wants email, video calls with the grandkids and streaming on a bigger screen than a phone');
    }
    if (ls.types.includes('2in1') || /\btouch ?screen\b/i.test(all)) add('a note-taker who flips it into tablet mode to handwrite or sketch on the touchscreen');
    if (ls.screenInches && ls.screenInches >= 17) add(`an office worker who wants a ${ls.screenInches}-inch screen to see more spreadsheet columns side by side`);
    if (ls.screenInches && ls.screenInches <= 14 && weightLb && Number(weightLb) <= 3.5) add(`a consultant carrying it between client meetings all day (${ls.screenInches}-inch, ${weightLb} lb)`);
    if (batteryHours && Number(batteryHours) >= 8) add(`a commuter or frequent flyer who needs ${batteryHours} hours away from a plug`);
    if (ls.storageGB && ls.storageGB >= 1024) add(`a photographer who keeps a whole year of RAW files on the ${ls.storageGB >= 2048 ? `${ls.storageGB / 1024}TB` : '1TB'} drive`);
    if (ls.types.includes('business')) add('a small-business owner who wants a work machine for invoices, video calls and a docking-station desk setup');
    return out.slice(0, 6);
  }

  // Audio
  if (is(['earbuds', 'headphones', 'speaker', 'soundbar'], /\b(earbuds?|headphones?|headset|speaker|soundbar)\b/i)) {
    if (has(/\b(anc|active noise cancell?ing|noise cancell?ing)\b/i, all)) add('a commuter on a loud train or bus who wants the noise cancelling to mute the engine rumble');
    if (batteryHours) add(`a long-haul flyer who needs ${batteryHours} hours of listening without a recharge`);
    if (ip) add(`a runner or gym-goer who sweats through workouts (${ip.toUpperCase()} rated)`);
    if (has(/\b(mics?|microphones?|enc|calls?)\b/i, lower)) add('a remote worker taking calls from a noisy café or open office');
    if (has(/\b(low latency|gaming mode|game mode)\b/i, all)) add('a mobile gamer who needs sound in sync with the action (low-latency mode)');
    if (has(/\b(bookshelf|powered speakers|studio monitor)\b/i, all)) add('a desk-setup builder upgrading from laptop speakers for music while working');
    if (has(/\b(soundbar)\b/i, all)) add('a renter who wants clearer movie dialogue without running speaker wire around the room');
    if (has(/\b(kids?)\b/i, title)) add('a parent handing headphones to a child on a road trip, with volume limiting');
  }
  // Power
  if (is(['power'], /\b(power bank|portable charger|charger|power station|charging station)\b/i)) {
    const mah = first(/\b(\d{4,6})\s*mah\b/i, all);
    const watts = first(/\b(\d{2,4})\s*w\b/i, all);
    if (mah) add(`a festival-goer or weekend traveler who needs a ${mah}mAh backup for their phone`);
    if (watts && Number(watts) >= 60) add(`a student or consultant topping up a USB-C laptop between classes or meetings (${watts}W)`);
    if (has(/\bmagsafe|magnetic|qi2\b/i, all)) add('an iPhone user who wants the pack to snap on the back while they keep scrolling');
    if (has(/\b(\d+)\s*(?:ports?|devices)\b/i, all)) add('a family charging several phones and a tablet from one plug in a hotel room');
  }
  // Displays
  if (is(['monitor', 'portable_monitor', 'tv', 'projector'], /\b(monitor|tv|television|projector|display)\b/i)) {
    const hz = first(/\b(\d{2,3})\s*hz\b/i, all);
    if (hz && Number(hz) >= 120) add(`a competitive gamer who wants ${hz}Hz motion in fast shooters`);
    if (has(/\b(4k|uhd|2160p)\b/i, all)) add('a photo editor or movie fan who wants 4K detail on a large screen');
    if (has(/\b(usb-?c|thunderbolt)\b/i, all) && /monitor/i.test(title)) add('a laptop user who wants one USB-C cable for picture and charging at their desk');
    if (/projector/i.test(title)) add('a family planning backyard movie nights on a wall or sheet');
  }
  // Wearables
  if (is(['wearable'], /\b(smart ?watch|fitness tracker|smart ring|watch)\b/i)) {
    if (has(/\bgps\b/i, all)) add('a runner mapping routes and pace with built-in GPS, phone left at home');
    const days = first(/\b(\d{1,2})[- ]?days?\b/i, all);
    if (days) add(`someone who hates nightly charging, with a ${days}-day battery`);
    if (has(/\bsleep\b/i, all)) add('a shift worker tracking sleep quality night by night');
    if (has(/\b(heart rate|spo2|blood oxygen)\b/i, all)) add('a gym-goer watching heart-rate zones during cardio');
  }
  // Cameras
  if (is(['camera', 'webcam', 'drone', 'gimbal', 'microphone', 'security'], /\b(camera|webcam|dash ?cam|drone|gimbal|microphone|mic)\b/i)) {
    if (has(/\b4k\b/i, all)) add('a vlogger filming 4K clips for YouTube or TikTok');
    if (has(/\bwaterproof|ip6[78]\b/i, all)) add('a snorkeler or kayaker filming on the water');
    if (has(/\bnight vision\b/i, all)) add('a homeowner who wants clear night footage of the driveway');
    if (/dash ?cam/i.test(title)) add('a rideshare driver who wants a record of every trip');
    if (/webcam/i.test(title)) add('a remote worker who wants to look sharp on daily video calls');
  }
  // Home & kitchen
  if (is(['smart_home'], /\b(vacuum|robot vacuum|mop)\b/i) && /\b(vacuum|mop)\b/i.test(head)) {
    const pa = first(/\b(\d{3,5})\s*pa\b/i, all);
    if (pa) add(`a pet owner fighting dog or cat hair with ${pa}Pa of suction`);
    if (has(/\bself[- ]empty|auto[- ]empty\b/i, all)) add('a busy parent who wants weeks between emptying the bin');
  }
  if (!typeId && /\b(air fryer|coffee|espresso|blender|kettle|cooker|oven)\b/i.test(head)) {
    const qt = first(/\b(\d{1,2}(?:\.\d)?)\s*(?:qt|quarts?)\b/i, all);
    if (qt) add(`someone batch-cooking weeknight dinners in a ${qt}-quart basket`);
    add('a one-person apartment cook short on counter space and time in the morning');
  }
  if (is(['smart_home', 'security'], /\b(smart plug|bulb|light|lock|doorbell|thermostat|sensor)\b/i)) {
    if (has(/\b(alexa|google home|matter|homekit)\b/i, all)) add('a renter automating lights by voice without rewiring anything');
    if (has(/\bmotion\b/i, all)) add('a parent who wants the hallway lit automatically for night-time bathroom trips');
  }
  if (batteryHours && out.length < 3) add(`someone away from outlets for ${batteryHours} hours at a stretch`);
  if (ip && out.length < 4) add(`someone using it outdoors or near water (${ip.toUpperCase()} rated)`);
  return out.slice(0, 6);
}

export function personaAnchorBlock(title: string, bullets: string[] = [], specs: string[] = []): string {
  const anchors = buildPersonaAnchors(title, bullets, specs);
  if (!anchors.length) return '';
  return `PERSONA IDEAS GROUNDED IN THIS PRODUCT'S SPECS (pick the 3-4 that fit best, or write equally specific ones from the data):\n- ${anchors.join('\n- ')}`;
}

// ─── Vague-audience detector ────────────────────────────────────────────────

const GROUP_WORD = String.raw`(?:students?|college students?|professionals?|business professionals?|workers?|office workers?|remote workers?|gamers?|casual gamers?|creators?|content creators?|families|parents?|travell?ers?|commuters?|beginners?|enthusiasts?|tech enthusiasts?|tech lovers?|power users?|casual users?|everyday users?|regular users?|general users?|users|consumers|people|homeowners?|music lovers?|fitness enthusiasts?|seniors?|businesses|freelancers?|artists?|designers?|developers?|kids|teens?)`;
const GROUP_RE = new RegExp(String.raw`\b${GROUP_WORD}\b`, 'gi');
const ALL_COVER = /\b(everyone|everybody|anyone and everyone|all ages|any age|whoever|all kinds of (?:people|users)|people of all|every type of user|wide range of users|just about anyone|pretty much anyone)\b/i;
const LIST_TAIL = /\b(etc\.?|and more|and so on|and others|and the like|you name it)\s*[.!?]?\s*$/i;
const AUDIENCE_CTX = /\b(for|if you(?:'re| are)|whether you(?:'re| are)|ideal|made for|built for|suits?|fits?|aimed at|designed for|perfect for|great for|good for|recommend|buy it if|skip it if|who should|who it's for|anyone who)\b/i;
// A group word counts as specific when a task/qualifier follows it closely: "students compiling code",
// "a student who runs VMs", "gamers on a 240Hz monitor", or a number/spec.
const QUALIFIER_AFTER = /^(?:[\s,]+\w+){0,3}?[\s,]+(?:who|that|whose|doing|running|editing|cutting|compiling|coding|writing|taking|juggling|streaming|playing|recording|filming|mixing|designing|rendering|studying|commuting|flying|traveling|travelling|working|training|lifting|sweating|cooking|charging|carrying|using|needing|wanting|with\s+(?:a|an)\s+\w+|on\s+(?:a|an|the)\s+\w+|(?!(?:some|any|every|no)thing\b)\w{2,}ing\b)/i;

export interface VagueAudienceIssue {
  sentence: string;
  reason: string;
}

function splitSentences(text: string): string[] {
  return String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z"'“])/).map((s) => s.trim()).filter(Boolean);
}

/** Flag audience lines that name generic groups without a concrete task + spec. */
export function findVagueAudience(text: string): VagueAudienceIssue[] {
  const issues: VagueAudienceIssue[] = [];
  for (const sentence of splitSentences(text)) {
    if (ALL_COVER.test(sentence)) { issues.push({ sentence, reason: 'covers "everyone" instead of a specific person' }); continue; }
    const groups: Array<{ word: string; specific: boolean }> = [];
    GROUP_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = GROUP_RE.exec(sentence)) !== null) {
      const after = sentence.slice(m.index + m[0].length, m.index + m[0].length + 90);
      const hasDigitSoon = /^\D{0,50}\d/.test(after) && !/^\s*(?:,|and|or)\s/.test(after);
      groups.push({ word: m[0], specific: QUALIFIER_AFTER.test(after) || hasDigitSoon });
    }
    if (groups.length === 0) continue;
    const inAudienceContext = AUDIENCE_CTX.test(sentence);
    if (LIST_TAIL.test(sentence) && inAudienceContext) { issues.push({ sentence, reason: 'audience list ends with "etc." / "and more"' }); continue; }
    const bare = groups.filter((g) => !g.specific);
    if (!inAudienceContext) continue;
    if (bare.length >= 2) { issues.push({ sentence, reason: `lists generic groups (${bare.map((g) => g.word).join(', ')}) without tasks or specs` }); continue; }
    if (bare.length === 1 && groups.length === 1 && sentence.split(/\s+/).length <= 14 && !/\d/.test(sentence)) {
      issues.push({ sentence, reason: `names "${bare[0].word}" without a specific task or spec` });
    }
  }
  return issues;
}

/** Remove the flagged sentences (salvage when a rewrite still comes back vague). */
export function dropVagueAudienceSentences(text: string): string {
  const bad = new Set(findVagueAudience(text).map((i) => i.sentence));
  if (!bad.size) return text;
  return splitSentences(text).filter((s) => !bad.has(s)).join(' ');
}

/** True when a persona label (buyer map "who") is just a generic group ("students", "busy professionals"). */
export function isGenericPersonaLabel(who: string): boolean {
  const w = String(who || '').trim().toLowerCase().replace(/^(?:a|an|the)\s+/, '');
  if (!w) return true;
  if (ALL_COVER.test(w)) return true;
  const words = w.split(/\s+/);
  const stripped = w.replace(GROUP_RE, '').replace(/\b(busy|everyday|regular|casual|general|average|modern|young|tech[- ]savvy|savvy|serious|avid|on[- ]the[- ]go|home|office|and|or|&|,)\b/g, '').trim();
  return words.length <= 3 && stripped.length === 0;
}
