import type { OccasionCopy } from "../lib/occasions.js";

/*
 * The occasion decks the app shipped with in v0.12.0.0, when they lived in the app's code.
 * internal/occasions.ts:seedOccasions copies them into the occasions table once; after that
 * the admin portal owns them and this file is only the seed.
 *
 * `filters` is the one style, tone or topic each deck used to show. The seed fills each new
 * deck with the best-liked public questions under it, as a starting point to curate.
 */
export type OccasionSeed = OccasionCopy & {
  filters: { style?: string; tone?: string; topic?: string };
};

export const OCCASION_SEEDS: readonly OccasionSeed[] = [
  {
    slug: "first-date",
    name: "First Date",
    shortName: "First date",
    tagline: "Skip the interview questions and find out who they actually are.",
    seoTitle: "First Date Conversation Starters | Break the Ice(berg)",
    seoDescription:
      "Playful, natural first date questions that skip the resume talk and spark real conversation.",
    heroHeading: "First date questions that don’t feel like a job interview.",
    heroCopy:
      "Trade “so, what do you do?” for playful, candid prompts that let both of you relax, laugh, and see how the other person thinks.",
    accentColor: "#E11D48",
    icon: "sparkles",
    filters: {
      tone: "playful",
    },
    tips: [
      "Keep it light early on: this deck stays Playful, so nobody feels put on the spot.",
      "Answer the question yourself too so it feels like a conversation, not a quiz.",
      "Use the Remix button if you want a slightly bolder or cozier spin on any prompt.",
    ],
  },
  {
    slug: "dinner-party",
    name: "Dinner Party",
    shortName: "Dinner party",
    tagline:
      "Warm, lively questions that pull the whole table into one conversation.",
    seoTitle: "Dinner Party Conversation Starters | Break the Ice(berg)",
    seoDescription:
      "Thoughtful and lively dinner party questions to keep the whole table talking, laughing, and sharing stories.",
    heroHeading: "Give the table somewhere better to go than small talk.",
    heroCopy:
      "Whether your guests already know each other or just met at the door, one good question turns a quiet table into the best part of the night.",
    accentColor: "#D97706",
    icon: "utensils",
    filters: {
      tone: "cozy",
    },
    tips: [
      "Wait until everyone has a drink or plate in front of them, then toss one card into the middle.",
      "Want a livelier round? Switch the tone to Bold once everyone has settled in.",
      "Like a few cards before guests arrive so you have 3–4 backups ready.",
    ],
  },
  {
    slug: "road-trip",
    name: "Road Trip",
    shortName: "Road trip",
    tagline:
      "Pass the miles with debates, hypotheticals, and stories you haven’t heard yet.",
    seoTitle: "Road Trip Questions for Friends & Couples | Break the Ice(berg)",
    seoDescription:
      "Fun, debate-worthy road trip questions, would-you-rathers, and stories to make long drives fly by.",
    heroHeading: "Make the next three hours of highway fly by.",
    heroCopy:
      "Built for the passenger seat: rapid hypotheticals, playful debates, and nostalgic rabbit holes that beat another quiet stretch of interstate.",
    accentColor: "#0E7490",
    icon: "car",
    filters: {
      topic: "travel",
    },
    tips: [
      "Hand the phone to the co-pilot and draw a new card every time the playlist ends.",
      "Would You Rather and Super-Power Caveats work best when everyone has to defend their pick.",
      "Switch to the Nostalgic tone or the Music topic once the sun goes down.",
    ],
  },
  {
    slug: "date-night",
    name: "Date Night",
    shortName: "Date night",
    tagline: "Go deeper than logistics and reconnect over what’s next.",
    seoTitle:
      "Date Night & Couples Conversation Starters | Break the Ice(berg)",
    seoDescription:
      "Thoughtful, warm date night questions for couples to reconnect, laugh, and talk about more than the weekly calendar.",
    heroHeading: "Talk about more than this week’s errands.",
    heroCopy:
      "Even when you know each other well, the right question opens up a new story, a shared memory, or a glimpse of the next chapter.",
    accentColor: "#9333EA",
    icon: "heart",
    filters: {
      tone: "deep-thoughtful",
    },
    tips: [
      "Put phones face down after drawing a card and give each question a few minutes to breathe.",
      "If a card lands heavy, switch the tone to Cozy for a round, then come back.",
      "Like the ones you want to revisit on an anniversary or weekend away.",
    ],
  },
  {
    slug: "family-dinner",
    name: "Family Dinner",
    shortName: "Family dinner",
    tagline: "All-ages prompts for weeknight tables, holidays, and reunions.",
    seoTitle:
      "Family Dinner & Holiday Conversation Starters | Break the Ice(berg)",
    seoDescription:
      "Wholesome, nostalgic conversation starters for family dinners, Thanksgiving tables, and multi-generational gatherings.",
    heroHeading: "Questions everyone at the table can actually answer.",
    heroCopy:
      "From weeknight dinners to holiday reunions—warm, nostalgic prompts that bridge generations without stepping on any landmines.",
    accentColor: "#059669",
    icon: "home",
    filters: {
      tone: "wholesome-uplifting",
    },
    tips: [
      "Let the youngest or quietest person at the table go first—or pick the card.",
      "Time-Capsule Snapshot cards are gold when grandparents and kids are at the same table.",
      "Keep a Lightning Round card handy for a quick, warm round before dessert.",
    ],
  },
  {
    slug: "game-night",
    name: "Game Night",
    shortName: "Game night",
    tagline: "Fast, funny prompts and playful debates to kick off the night.",
    seoTitle: "Game Night & Party Icebreaker Questions | Break the Ice(berg)",
    seoDescription:
      "Funny party icebreakers, rapid-fire either/or questions, and playful debates to warm up game night.",
    heroHeading: "Warm up the room before the board comes out.",
    heroCopy:
      "Fast, silly, and just a little chaotic—great for waiting on late arrivals, breaking teams in, or keeping laughs going between rounds.",
    accentColor: "#7C3AED",
    icon: "dice",
    filters: {
      tone: "fun-silly",
    },
    tips: [
      "Use an Either/Or card as a quick show-of-hands round to wake up a big group.",
      "Super-Power Caveats and If This But That spark instant friendly arguments.",
      "Once everyone’s loosened up, switch the tone to Bold or Edgy & Provocative.",
    ],
  },
  {
    slug: "group-chat",
    name: "Group Chat",
    shortName: "Group chat",
    tagline: "Drop one card into a quiet chat and watch everyone chime in.",
    seoTitle: "Questions to Revive a Group Chat | Break the Ice(berg)",
    seoDescription:
      "Witty, shareable questions and quick debates you can copy and drop into any group chat.",
    heroHeading: "Revive a quiet group chat in one message.",
    heroCopy:
      "Short, punchy prompts designed to get instant replies—copy any card and drop it straight into iMessage, WhatsApp, or Discord.",
    accentColor: "#2563EB",
    icon: "message-circle",
    filters: {
      tone: "witty",
    },
    tips: [
      "Pick an Either/Or card so people can reply in two seconds.",
      "Tap Share on any card to send it straight into the thread.",
      "Save a few in your Liked list for slow Tuesday afternoons.",
    ],
  },
  {
    slug: "new-friends",
    name: "Meeting New People",
    shortName: "New friends",
    tagline: "Easy, low-pressure openers for mixers, hangouts, and new faces.",
    seoTitle:
      "Icebreaker Questions for Meeting New People | Break the Ice(berg)",
    seoDescription:
      "Low-pressure, natural icebreaker questions for parties, meetups, and getting past small talk with new people.",
    heroHeading: "Get past small talk without making it weird.",
    heroCopy:
      "Low-stakes, genuinely interesting openers for housewarmings, friend-of-a-friend hangouts, and any room full of new faces.",
    accentColor: "#0F766E",
    icon: "users",
    filters: {
      tone: "candid",
    },
    tips: [
      "Start with something grounded and relatable—everyone has an answer for everyday habits.",
      "Avoid overly personal prompts until the group has warmed up.",
      "One-Word Whip-Around is an easy way to include a whole circle in under a minute.",
    ],
  },
] as const;
