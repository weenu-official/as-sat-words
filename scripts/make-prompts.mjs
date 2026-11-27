// Writes ready-to-paste prompts (10 words each) for owner-run content generation in Claude chat or another AI.
// Usage: node scripts/make-prompts.mjs   -> docs/content-review/prompts/
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
const words = JSON.parse(readFileSync("content/words.json", "utf8")).words;
const done = new Set();
for (const f of ["content/drafts/challenge-001-010.json"]) if (existsSync(f)) JSON.parse(readFileSync(f, "utf8")).forEach(w => done.add(w.id));
const OUT = "docs/content-review/prompts";
mkdirSync(OUT, { recursive: true });
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const pad = n => String(n).padStart(2, "0");

const RULES = `RULES
- Everything must be ORIGINAL writing. Do not copy dictionary definitions or sentences from books or websites.
- "senses": a learner definition in plain English that a 10th grader understands, 4-15 words. Never use the word itself or any form of it in the definition. Usually ONE sense. Give a second sense only if both are common in SAT-level reading (max 2).
- "examples": exactly 10 per word, exactly 2 in each field: History, Science, Literature, Social science, Current affairs.
  - Each example is ONE sentence of 15-35 words, ending with a period (or ? or !).
  - The target word, or one inflected form of it (e.g. hypothesized, trajectories), appears EXACTLY ONCE. Put that exact form in "form".
  - Each sentence must give a strong context clue, so a student could guess the meaning from the sentence alone.
  - Vary subjects, sentence structures and settings. No two sentences should be alike.
  - "sense" is the 0-based index of the sense used (0 = first sense).
- Facts must be accurate. Prefer well-established general facts, or clearly fictional people and places. Do not write "a study found" or "researchers showed" about an unnamed study as if it were real; say "in a hypothetical experiment" or use widely known facts. Be careful and specific with medical or historical claims (no sweeping "most scholars", "thousands of" unless certain). No named living people, no brands, nothing graphic or politically partisan. American spelling.
- "roots": 1-3 entries tracing the word's REAL origin, e.g. {"part":"traicere (Latin)","meaning":"to throw across"} or {"part":"bene- (Latin)","meaning":"well"}. Name the actual Latin/Greek/Old English source word. Do NOT invent neat prefix + stem + suffix splits that teach a false word-building rule. If the word is an English compound, give the honest breakdown (e.g. "under-" + "score").
- Synonyms and antonyms belong to EACH sense: every sense gets "synonyms" (2-4 single lowercase words that fit THAT sense) and "antonyms" (0-3 single lowercase words that are TRUE opposites of that sense; use [] if none fit). A word that only follows or tests the idea is not an antonym (e.g. "verify" is not the opposite of "hypothesize").
- "context": one Digital SAT "Words in Context" style question:
  - "text": a 25-60 word passage with exactly one blank written as ______ (six underscores). The passage must NOT contain the target word.
  - One option is the target word (or the exact form that fits the blank).
  - "options": 4 single words. ALL FOUR must fit the blank grammatically (same part of speech and the same sentence pattern, e.g. all take "someone to do something"), so grammar alone never gives the answer away. The 3 wrong options must look tempting on a quick read but be clearly wrong once the whole passage is understood. Never use two wrong options that mean almost the same thing (e.g. "vague" and "ambiguous"), and avoid options that are plain opposites of the clue. Do not make the passage restate the answer word-for-word right after the blank.
  - "answer": the 0-based index of the correct option. Spread the answers across positions 0, 1, 2 and 3 within each batch.
  - "why": one sentence explaining the clue that points to the answer.`;

const SHAPE = `OUTPUT
Reply with ONLY valid JSON: no explanation, no markdown code fences. A list with one object per word, in this exact shape:
[{"id":"word","senses":[{"pos":"adj","def":"...","synonyms":["...","..."],"antonyms":["..."]}],"examples":[{"text":"...","form":"word","sense":0,"field":"History"}],"roots":[{"part":"...","meaning":"..."}],"context":{"text":"... ______ ...","options":["a","b","c","d"],"answer":2,"why":"..."}}]
"pos" is one of: adj, noun, verb, adv. "field" is one of: History, Science, Literature, Social science, Current affairs.

Before you answer, check every word: 10 examples, exactly 2 per field, 15-35 words each, the form appears exactly once, the definition does not use the word, every sense has its own synonyms and antonyms, the context passage does not contain the word, all 4 options fit the blank grammatically, and the answers are spread across positions 0-3.`;

const challenge = words.filter(w => w.set === "challenge" && !done.has(w.id)).sort((a, b) => a.order - b.order);
chunk(challenge, 10).forEach((b, i) => {
  const name = `challenge-${pad(i + 1)}`;
  writeFileSync(`${OUT}/${name}.txt`, `You are writing original vocabulary study content for "A's SAT Words", a Digital SAT vocabulary app for US high school students. Parents pay for it, so quality matters.

WORDS (word | part of speech)
${b.map(w => `${w.id} | ${w.pos.join(", ")}`).join("\n")}

${RULES}

${SHAPE}
`);
});

const basic = words.filter(w => w.set === "basic").sort((a, b) => a.order - b.order);
chunk(basic, 10).forEach((b, i) => {
  const name = `basic-extras-${pad(i + 1)}`;
  writeFileSync(`${OUT}/${name}.txt`, `You are adding word-study content to "A's SAT Words", a Digital SAT vocabulary app for US high school students. These words already have definitions and example sentences; do NOT write new definitions or examples.

WORDS (word | existing learner definition(s))
${b.map(w => `${w.id} | ${w.senses.map((s, k) => `${k + 1}. (${s.pos}) ${s.def}`).join("  ")}`).join("\n")}

RULES
- Everything must be ORIGINAL writing. Do not copy from dictionaries, books or websites.
- "roots": 1-3 entries tracing the word's REAL origin, e.g. {"part":"traicere (Latin)","meaning":"to throw across"} or {"part":"bene- (Latin)","meaning":"well"}. Name the actual Latin/Greek/Old English source word. Do NOT invent neat prefix + stem + suffix splits that teach a false word-building rule. If the word is an English compound, give the honest breakdown (e.g. "under-" + "score").
- Synonyms and antonyms belong to EACH existing definition, in the same order: every definition gets "synonyms" (2-4 single lowercase words that fit THAT sense) and "antonyms" (0-3 single lowercase words that are TRUE opposites of that sense; use [] if none fit). A word that only follows or tests the idea is not an antonym (e.g. "verify" is not the opposite of "hypothesize").
- "context": one Digital SAT "Words in Context" style question:
  - "text": a 25-60 word passage with exactly one blank written as ______ (six underscores). The passage must NOT contain the target word. Facts must be accurate (or use clearly fictional people and places; never an unnamed "study" presented as real).
  - One option is the target word (or the exact form that fits the blank).
  - "options": 4 single words. ALL FOUR must fit the blank grammatically (same part of speech and the same sentence pattern, e.g. all take "someone to do something"), so grammar alone never gives the answer away. The 3 wrong options must look tempting on a quick read but be clearly wrong once the whole passage is understood. Never use two wrong options that mean almost the same thing (e.g. "vague" and "ambiguous"), and avoid options that are plain opposites of the clue. Do not make the passage restate the answer word-for-word right after the blank.
  - "answer": the 0-based index of the correct option. Spread the answers across positions 0, 1, 2 and 3 within each batch.
  - "why": one sentence explaining the clue that points to the answer.

OUTPUT
Reply with ONLY valid JSON: no explanation, no markdown code fences. A list with one object per word:
[{"id":"word","senses":[{"synonyms":["...","..."],"antonyms":["..."]}],"roots":[{"part":"...","meaning":"..."}],"context":{"text":"... ______ ...","options":["a","b","c","d"],"answer":1,"why":"..."}}]
"senses" has one object per existing definition, in the same order (2 objects for a word with 2 definitions).
`);
});

writeFileSync(`${OUT}/REVIEW-prompt.txt`, `You are a strict reviewer for "A's SAT Words", a Digital SAT vocabulary app for US high school students. Below is JSON content written by another AI. Review it like a demanding high school English teacher and a careful fact-checker.

Check every word:
1. Definition: accurate, clear to a 10th grader, does not use the word itself.
2. Each example sentence: uses the word correctly in the sense it is tagged with; the sentence fits its field (History, Science, Literature, Social science, Current affairs); a student could guess the meaning from the sentence; reads like natural, published English; every factual claim is accurate (flag anything dubious, invented-as-real or anachronistic). Flag hypothetical experiments written as if they produced real results.
3. Roots: the real origin, not an invented split. Each sense's synonyms fit that sense; antonyms are true opposites of that sense.
4. Context question: exactly one clearly best answer; all 4 options fit the blank grammatically; the 3 wrong options are tempting but wrong, and no two of them mean nearly the same; the passage does not give the answer away; "why" is correct; answers are spread across A-D.

Reply ONLY with a table of problems (skip everything that is fine):
| word | item (e.g. example 3, context, synonyms) | problem | suggested fix |
If there are no problems at all, reply: NO PROBLEMS.

CONTENT
<paste the JSON here>
`);
console.log("challenge prompts:", Math.ceil(challenge.length / 10), "| basic extras prompts:", Math.ceil(basic.length / 10));
