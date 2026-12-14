/** How many pending questions the admin review queue shows at once, oldest first. */
export const PENDING_QUEUE_LIMIT = 200;

/** The most pending questions one review decides; the queue sends a larger selection in parts. */
export const MAX_REVIEW_BATCH = 100;

/** The longest question a person can write, in characters. */
export const MAX_QUESTION_TEXT_LENGTH = 500;

/**
 * The most tags a person's question can carry, and the longest tag, in characters. Tag names
 * are short single words (see PREDEFINED_TAGS); the count leaves room above normal use, since
 * admin and generated questions can carry more tags than a person would pick.
 */
export const MAX_QUESTION_TAGS = 20;
export const MAX_QUESTION_TAG_LENGTH = 50;

/** The most questions one feed request generates. The feed page asks for no more, and the public feed action holds every caller to it. */
export const MAX_FEED_GENERATION_COUNT = 5;

export const ERROR_CODES = {
  AI_LIMIT_REACHED: "AI_LIMIT_REACHED",
  AI_LAST_REQUEST_HELD: "AI_LAST_REQUEST_HELD",
  AI_BUDGET_PAUSED: "AI_BUDGET_PAUSED",
  AI_RATE_LIMITED: "AI_RATE_LIMITED",
  AI_PROMPT_TOO_LARGE: "AI_PROMPT_TOO_LARGE",
  AI_GENERATION_FAILED: "AI_GENERATION_FAILED",
  QUESTION_RATE_LIMITED: "QUESTION_RATE_LIMITED",
  QUESTION_CONTACT: "QUESTION_CONTACT",
  QUESTION_CONTENT: "QUESTION_CONTENT",
  QUESTION_DUPLICATE: "QUESTION_DUPLICATE",
  QUESTION_TEXT_REQUIRED: "QUESTION_TEXT_REQUIRED",
  QUESTION_TEXT_TOO_LONG: "QUESTION_TEXT_TOO_LONG",
  QUESTION_TAGS_TOO_MANY: "QUESTION_TAGS_TOO_MANY",
  QUESTION_TAG_TOO_LONG: "QUESTION_TAG_TOO_LONG",
  QUESTION_MERGED_AS_DUPLICATE: "QUESTION_MERGED_AS_DUPLICATE",
  QUESTION_HAS_MERGED_COPIES: "QUESTION_HAS_MERGED_COPIES",
  CHECKOUT_RATE_LIMITED: "CHECKOUT_RATE_LIMITED",
  CHECKOUT_UNAVAILABLE: "CHECKOUT_UNAVAILABLE",
} as const;

export const ERROR_MESSAGES = {
  AI_LIMIT_REACHED: "AI generation limit reached for this cycle.",
  AI_LAST_REQUEST_HELD: "Your last AI generation is kept until you reach the end of the feed.",
  AI_BUDGET_PAUSED: "New AI questions are paused for today. Check back tomorrow.",
  AI_RATE_LIMITED: "That's a lot of AI requests in a short time. Try again in a few minutes.",
  AI_DAILY_LIMITED: "You've used today's AI requests. More are available tomorrow.",
  AI_UNANSWERED_LIMITED: "Several of your AI requests are still running or got no answer today. Try again later.",
  AI_REMIX_TOO_LONG: "That question is too long to remix. Remix works on questions up to 1,000 characters.",
  AI_REMIX_RESULT_TOO_LONG: "That remix came out too long. Try remixing again.",
  AI_PROMPT_TOO_LARGE: "That request is too large to send to the AI.",
  AI_GENERATION_FAILED: "The AI sent back an answer we couldn't use. Please try again.",
  QUESTION_CREATE_LIMIT: "You can add 30 questions per hour. Please try again later.",
  QUESTION_SUBMIT_LIMIT: "You can submit 10 questions for review per hour. Please try again later.",
  QUESTION_CONTACT: "Remove contact details, personal numbers and links before submitting, or keep this question private.",
  QUESTION_CONTENT: "Please use respectful, family-friendly wording for public questions and tags, or keep this question private.",
  QUESTION_DUPLICATE: "You already have this question in My questions.",
  QUESTION_TEXT_REQUIRED: "Please enter a question.",
  QUESTION_TEXT_TOO_LONG: `Questions can be up to ${MAX_QUESTION_TEXT_LENGTH} characters.`,
  QUESTION_TAGS_TOO_MANY: `Questions can have up to ${MAX_QUESTION_TAGS} tags.`,
  QUESTION_TAG_TOO_LONG: `Tags can be up to ${MAX_QUESTION_TAG_LENGTH} characters.`,
  QUESTION_MERGED_AS_DUPLICATE: "This question was merged with a matching one in the library, so it can no longer be edited.",
  QUESTION_HAS_MERGED_COPIES: "Other questions were merged into this one, so ask an admin to change or remove it.",
  CHECKOUT_RATE_LIMITED: "Too many checkout attempts. Wait a few seconds and try again.",
  CHECKOUT_UNAVAILABLE: "Couldn't open checkout. Try again.",
} as const;
