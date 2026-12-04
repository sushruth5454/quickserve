import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { outboundBrandEnabled } from "../_shared/outbound-brand.ts";
import { buildJobBrief, renderBrief } from "./brief.ts";
import {
  assistantBrandError,
  composeReply,
  estimateCard,
  MarketClock,
  type PriceStats,
  rankProviders,
  type SearchRow,
} from "./logic.ts";
import { functionDeclarations, POLICY_SECTIONS, renderPolicies, systemPrompt } from "./policies/index.ts";
import { INJECTION_REMINDER, injectionReminder } from "./policies/security.ts";
import { TRANSCRIBE_DECLARATION, transcriptionPrompt } from "./policies/transcription.ts";
import { POLICY_VERSION } from "./policies/version.ts";

const clock = new MarketClock(330, "IST");
const now = new Date("2026-11-14T04:00:00Z");
const context = { now, clock, categories: [{ slug: "ac", name: "QuickServe customer name" }], location: null, savedAddresses: [], history: [] };
const stats: PriceStats = {
  category_slug: "ac", category_name: "AC", visit_fee_count: 3, visit_fee_min: 100,
  visit_fee_median: 200, visit_fee_max: 300, total_count: 10, total_p25: 10000,
  total_median: 20000, total_p75: 30000,
};
const row: SearchRow = {
  provider_id: "p", provider_service_id: "ps", full_name: "Pro", skill_level: "skilled",
  visit_fee: 19900, rating_avg: 0, rating_count: 0, jobs_completed: 4, years_experience: 1,
  is_online: false, distance_km: null, score: 1,
};

Deno.test("policy brand changes only approved fixed rules and never context or tool declarations", () => {
  const declarations = JSON.stringify([functionDeclarations(["ac"]), TRANSCRIBE_DECLARATION]);
  const off = systemPrompt(context);
  const on = systemPrompt(context, true);
  assertMatch(on, new RegExp(`^# Oorva AI policies v${POLICY_VERSION.replaceAll(".", "\\.")}`));
  assert(on.endsWith(off.slice(off.indexOf("## CONTEXT"))));
  assertMatch(on, /QuickServe customer name/);
  const offRules = renderPolicies(POLICY_SECTIONS);
  const onRules = renderPolicies(POLICY_SECTIONS, true);
  assertEquals(onRules, offRules.replaceAll("QuickServe", "Oorva"));
  assertEquals(JSON.stringify([functionDeclarations(["ac"]), TRANSCRIBE_DECLARATION]), declarations);
  assertEquals(transcriptionPrompt(true), transcriptionPrompt().replace("# QuickServe", "# Oorva"));
  assertEquals(injectionReminder(), INJECTION_REMINDER);
  assertEquals(injectionReminder(true), INJECTION_REMINDER.replace("QuickServe", "Oorva"));
});

Deno.test("approved AI display copy preserves data and existing field limits", () => {
  assertEquals(assistantBrandError("disabled", true), "Oorva AI is switched off right now. You can still book from the service list. Your world, closer.");
  assertEquals(assistantBrandError("not_configured"), "QuickServe AI is not available right now.");
  assertEquals(assistantBrandError("unavailable", true), "Oorva AI is busy right now. Please try again in a minute, or book from the service list. Your world, closer.");
  assertEquals(rankProviders([row], [], now, clock)[0].reason, "4 jobs done on QuickServe");
  assertEquals(rankProviders([row], [], now, clock, null, 3, true)[0].reason, "4 jobs done on Oorva — Your world, closer.");
  assertEquals(rankProviders([{ ...row, jobs_completed: 0 }], [], now, clock, null, 3, true)[0].reason, "New on Oorva — Your world, closer.");
  assertEquals(estimateCard(stats, 3, 180, true).note, "Based on 10 AC jobs on Oorva in the last 180 days. The pro sends an itemised quote after inspecting. Your world, closer.");
  const reply = composeReply({
    respond: { reply_text: "My QuickServe appliance is leaking", show_estimate: true }, slug: "ac", categoryName: "AC",
    draft: null, searchRows: null, stats, history: [], now, clock, minPriceSamples: 3,
    priceLookbackDays: 180, isVoice: false, userText: "My QuickServe appliance is leaking", outboundBrand: true,
  });
  assertEquals(reply.reply_text, "My QuickServe appliance is leaking");
  assertEquals(reply.cards[0].note, estimateCard(stats, 3, 180, true).note);
});

Deno.test("long estimate changes only the fixed brand text under both flags", () => {
  const category = `QuickServe user's category ${"x".repeat(300)}`;
  const long = { ...stats, category_name: category };
  const prefix = `Based on 10 ${category} jobs on `;
  const suffix = " in the last 180 days. The pro sends an itemised quote after inspecting.";
  const expectedOff = `${prefix}QuickServe${suffix}`;
  const expectedOn = `${prefix}Oorva${suffix}`;
  assert(expectedOn.length > 300);
  for (const flags of [
    { oorva_brand: true, oorva_external_brand: false },
    { oorva_brand: false, oorva_external_brand: true },
    { oorva_brand: true },
    null,
  ]) {
    assertEquals(estimateCard(long, 3, 180, outboundBrandEnabled(flags)).note, expectedOff);
  }
  const note = estimateCard(long, 3, 180, outboundBrandEnabled({ oorva_brand: true, oorva_external_brand: true })).note;
  assertEquals(note, expectedOn);
  assert(note.includes(category));
  assert(!note.endsWith("Your world, closer."));
  assertEquals(note.slice(0, 300), expectedOff.slice(0, 300));
  const moderate = { ...stats, category_name: `QuickServe category ${"x".repeat(170)}` };
  const moderateNote = estimateCard(moderate, 3, 180, true).note;
  assert(moderateNote.length <= 300);
  assert(moderateNote.includes("jobs on Oorva"));
  assert(!moderateNote.endsWith("Your world, closer."));
});

Deno.test("photo branding changes only the generated detail and preserves the 600-character brief", () => {
  const args = { issue_summary: "AC not cooling", customer_reported: "My QuickServe AC is not cooling" };
  const context = { customerTexts: ["My QuickServe AC is not cooling"], lastUserText: "My QuickServe AC is not cooling", textsComplete: true, hasPhoto: true };
  const off = buildJobBrief(args, context);
  const on = buildJobBrief(args, context, true);
  assert("brief" in off && "brief" in on);
  assertEquals(on.brief.customer_reported, off.brief.customer_reported);
  assertEquals(on.brief.details, ["Customer shared a photo in the Oorva chat — Your world, closer."]);
  assertEquals(renderBrief(on.brief), renderBrief(off.brief).replace("Customer shared a photo in the QuickServe chat", on.brief.details[0]));
  assert(renderBrief(on.brief).length <= 600);
});

Deno.test("photo branding does not displace details from an otherwise fitting brief", () => {
  const args = {
    issue_summary: `AC not cooling ${"x".repeat(110)}`,
    customer_reported: `AC not cooling ${"x".repeat(255)}`,
    details: ["d".repeat(100)],
  };
  const ctx = { customerTexts: [], lastUserText: "", textsComplete: false, hasPhoto: true };
  const off = buildJobBrief(args, ctx);
  const on = buildJobBrief(args, ctx, true);
  assert("brief" in off && "brief" in on);
  assertMatch(renderBrief(off.brief), /Customer shared a photo in the QuickServe chat/);
  assertEquals(renderBrief(on.brief), renderBrief(off.brief));
  assertEquals(on.brief.details, off.brief.details);
});
