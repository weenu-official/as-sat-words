// 44-day completion promise. Called by the app (signed-in user) after day 44 of the program.
// Rule: if all 350 words are not yet started AND the student studied on >= 35 of the first 44 days,
// add one free month (once). Deploy: supabase functions deploy guarantee
import { createClient } from "npm:@supabase/supabase-js@2";
import { judgePromise, PROMISE_DAYS, EXTRA_DAYS } from "../_shared/promise.mjs";

const URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const DAY = 86_400_000;
const WORDS = new Set<string>(["unimportant", "comparable", "recognizable", "infallible", "inspect", "elevate", "reciprocate", "tedious", "lucrative", "atypical", "generalization", "intrigue", "surpass", "distraction", "circulate", "disengage", "cultivate", "unintelligible", "conclusive", "conceive", "elaborate", "inaccessible", "vigorous", "communicative", "depict", "speculate", "accumulate", "consequential", "assert", "abstraction", "exemplify", "inference", "articulate", "confine", "contaminate", "indifference", "simplify", "turbulent", "influential", "deceive", "complication", "mitigate", "migrate", "classify", "intriguing", "antiquity", "contentious", "contradictory", "obtain", "contradiction", "grammatical", "estimation", "revolutionize", "dispense", "plausible", "utterance", "profound", "prominent", "persevere", "generalize", "innate", "spontaneous", "divergence", "deviation", "variance", "susceptible", "logical", "demonstrative", "validate", "simulate", "prevalent", "comprehension", "accelerate", "coherent", "resentment", "rationality", "contradict", "illustrate", "essence", "undermine", "similarity", "definite", "disturbance", "volition", "compensate", "accumulation", "substitution", "tolerate", "proponent", "approximate", "trivial", "dependence", "implicit", "mediate", "initiation", "buttress", "devotion", "thrive", "dictate", "affirm", "comparative", "approximation", "converge", "conceptualize", "confound", "ponder", "denote", "arbitrary", "conception", "competent", "incoherent", "indulgent", "irritable", "tolerable", "resolute", "unspeakable", "momentary", "irritate", "inseparable", "destitute", "instantaneous", "sympathize", "mischievous", "unsatisfactory", "proportionate", "instinctive", "apprehensive", "innumerable", "incomprehensible", "incessant", "desolate", "intolerable", "precede", "consequent", "grievous", "empirical", "agreeable", "complacent", "exaggerate", "strenuous", "humiliate", "objectionable", "impenetrable", "inconceivable", "superfluous", "absorption", "observant", "resultant", "eloquent", "suggestive", "objection", "competence", "scripture", "occurrence", "frivolous", "repulsive", "theorize", "virtuous", "diligent", "systematic", "corollary", "courteous", "indiscriminate", "superstitious", "conscientious", "hospitable", "infectious", "philosophical", "monotonous", "perilous", "aristocratic", "meditate", "unmistakable", "harmonious", "venerable", "manipulate", "expectant", "prodigious", "numerical", "improbable", "emphatic", "inexplicable", "tumultuous", "attentive", "considerate", "illuminate", "reassure", "inquisitive", "tyrannical", "inanimate", "palpable", "dissolve", "uneventful", "habitable", "unscrupulous", "circumstantial", "treacherous", "annihilate", "submissive", "sensible", "corroborate", "vindictive", "reconstruct", "preclude", "advisable", "deficient", "friction", "luminous", "differentiate", "indignant", "benevolent", "indispensable", "involuntary", "figurative", "preposterous", "reiterate", "audacious", "scandalous", "prevalence", "concede", "advantageous", "metaphysical", "illustrious", "uncontrollable", "ingenious", "unavoidable", "conspicuous", "affectionate", "languish", "intervene", "withstand", "subjective", "alienate", "connotation", "impulsive", "poignant", "prophetic", "meditative", "indescribable", "rebellious", "practicable", "justification", "observable", "momentous", "delirious", "temperate", "malignant", "stagnant", "proverbial", "pronounce", "triumphant", "originate", "tenacious", "designation", "intensify", "conceivable", "unsuitable", "impartial", "argumentative", "explanatory", "philanthropic", "ferocious", "frustrate", "incredulous", "whimsical", "erroneous", "consummate", "obscure", "allowable", "precarious", "imaginable", "proposition", "correspondence", "extravagant", "aggravate", "conceal", "sumptuous", "exorbitant", "inflexible", "ludicrous", "indefinite", "spacious", "capricious", "obliterate", "industrious", "persuasive", "contemplate", "morality", "dispose", "persist", "retaliate", "wondrous", "nonsensical", "justifiable", "disperse", "complimentary", "negligent", "pernicious", "insatiable", "diversify", "insurmountable", "methodical", "liberate", "likewise", "exemplary", "flagrant", "inexcusable", "laborious", "expressive", "intelligible", "unfathomable", "miraculous", "unattainable", "unprofitable", "irrelevant", "distinguishable", "attainable", "pleasurable", "periodical", "persecute", "indifferent", "indestructible", "projection", "differentiation", "assimilate", "fracture", "vigilant", "boisterous", "predominant", "appreciative", "fantastical", "insidious", "facilitate", "oppressive", "preparatory", "populous", "enviable", "conform", "conditional", "infrequent", "apologetic", "liable", "instability", "insolent", "authoritative", "instructive", "oblivious", "prudential", "symbolic", "reinstate"]);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const userClient = createClient(URL, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "not signed in" }, 401);

  const { data: ent } = await admin.from("entitlements").select("*").eq("user_id", user.id).maybeSingle();
  if (!ent?.program_start) return json({ status: null });
  if (ent.guarantee_status) return json({ status: ent.guarantee_status });
  const start = new Date(ent.program_start), end = new Date(start.getTime() + PROMISE_DAYS * DAY);
  if (Date.now() < end.getTime()) return json({ status: "pending" });

  // Phase 1: decide from learning events; users who have not been migrated yet fall back to the old progress row.
  const events: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from("learning_events").select("kind,word,correct,local_day,at,data")
      .eq("user_id", user.id).order("at").range(from, from + 999);
    if (error) return json({ error: "could not read progress" }, 500);
    events.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const { data: prog } = events.length ? { data: null } : await admin.from("progress").select("state").eq("user_id", user.id).maybeSingle();
  // "started" now means answered at least once; seeing a card or "I know this" alone does not count
  const r = judgePromise({ events, legacy: prog?.state ?? null, programStart: ent.program_start, words: [...WORDS] });
  const status = r.status;
  let expires_at = ent.expires_at;
  if (status === "extended") expires_at = new Date(Math.max(Date.now(), new Date(ent.expires_at).getTime()) + EXTRA_DAYS * DAY).toISOString();
  const studyDays = r.studyDays, learned = r.started;

  await admin.from("entitlements").update({ guarantee_status: status, expires_at, updated_at: new Date().toISOString() }).eq("user_id", user.id);
  return json({ status, studyDays, learned });
});
